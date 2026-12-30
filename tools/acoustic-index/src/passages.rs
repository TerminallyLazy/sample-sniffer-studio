//! Each bank indexes a different subset of a frame's 32 acoustic features.
//! Use sparse, time-consistent votes to nominate alignments. Only comparison
//! of complete feature sequences can return an interval.
const BITS: u32 = 15;
const SLOTS: usize = 1 << BITS;
const SHIFTS: &[u32] = &[0, 11, 22];
const NARROW: u32 = 32;
const FAST: u32 = 0x00ff_3330;
const DETAIL_SHIFTS: &[u32] = &[0, 8, 16, 24, NARROW];
const MASK: u32 = (SLOTS - 1) as u32;
const MIN: usize = 8;
const REACH: usize = 68;
const STEP: usize = 1;

#[derive(Default)]
pub struct Index {
    refs: Vec<Vec<u32>>,
    tables: Vec<Table>,
    detail: bool,
}

#[derive(Default)]
struct Table {
    starts: Vec<u32>,
    positions: Vec<u32>,
}

fn slot(word: u32, shift: u32) -> usize {
    // Pack the seven narrow two-bit classifiers selected by short_detail.
    if shift == NARROW {
        return (((word >> 10) & 0x3fc0)
            | ((word >> 8) & 0x30)
            | ((word >> 6) & 0xc)
            | ((word >> 4) & 0x3)) as usize;
    }
    (word.rotate_right(shift) & MASK) as usize
}

impl Table {
    fn new(items: &[Vec<u32>], shift: u32) -> Self {
        let mut starts = vec![0u32; SLOTS + 1];
        for row in items {
            for &word in row {
                starts[slot(word, shift) + 1] += 1;
            }
        }
        for i in 1..=SLOTS {
            starts[i] += starts[i - 1];
        }
        let mut cursor = starts.clone();
        let mut positions = vec![0u32; starts[SLOTS] as usize];
        for (id, row) in items.iter().enumerate() {
            for (i, &word) in row.iter().enumerate() {
                let n = &mut cursor[slot(word, shift)];
                positions[*n as usize] = ((id as u32) << 16) | i as u32;
                *n += 1;
            }
        }
        // Suppress uninformative bands within each reference. A global
        // frequency cutoff would change a track's anchors as unrelated
        // records enter or leave the catalog. Every position in a bucket
        // was inserted in recording order, so compact its runs in place.
        let mut write = 0;
        for key in 0..SLOTS {
            let mut i = starts[key] as usize;
            let end = starts[key + 1] as usize;
            starts[key] = write as u32;
            while i < end {
                let track = positions[i] >> 16;
                let first = i;
                i += 1;
                while i < end && positions[i] >> 16 == track {
                    i += 1;
                }
                let count = i - first;
                if count <= 12.max(items[track as usize].len() / 128) {
                    positions.copy_within(first..i, write);
                    write += count;
                }
            }
        }
        starts[SLOTS] = write as u32;
        positions.truncate(write);
        Self { starts, positions }
    }

    #[inline]
    fn bucket(&self, key: usize) -> &[u32] {
        let from = self.starts[key] as usize;
        let to = self.starts[key + 1] as usize;
        &self.positions[from..to]
    }
}

// Chromaprint algorithm 1 uses sixteen classifiers with different window
// widths, all starting on the same chroma frame. For a short cut, the
// narrow filters can be observing a different sound from the wide ones.
// Translate each two-bit channel by half of its width deficit to line up
// their centres. Discard the unsupported edge instead of synthesizing it.
// Classifier order and widths follow rusty-chromaprint preset_test2.
pub fn centred(words: &[u32]) -> Vec<u32> {
    const WIDTHS: [usize; 16] = [15, 15, 16, 12, 8, 5, 9, 4, 16, 2, 15, 10, 14, 4, 12, 14];
    words
        .windows(8)
        .map(|window| {
            let mut word = 0;
            for (i, width) in WIDTHS.iter().enumerate() {
                let shift = (17 - width) / 2;
                word |= window[shift] & (3 << (30 - 2 * i));
            }
            word
        })
        .collect()
}

impl Index {
    // A second phase has different sample boundaries. Test the exact
    // nominated interval, without searching for a more favourable offset.
    pub fn supports_short(&self, track: usize, start: usize, words: &[u32]) -> bool {
        let Some(row) = self.refs.get(track) else {
            return false;
        };
        if !self.detail || words.len() != 15 || start > row.len() || row.len() - start < 8 {
            return false;
        }
        let check = centred(words);
        let (mut error, mut narrow, mut control) = (0, 0, 0);
        for (i, word) in check.into_iter().enumerate() {
            let diff = word ^ row[start + i];
            error += diff.count_ones();
            narrow += (diff & FAST).count_ones();
            control += (word ^ row[start + (i + 4) % 8]).count_ones();
        }
        error <= 46 && narrow <= 16 && control >= error + 36
    }

    pub fn centred_copy(&self) -> Self {
        let mut short = Self {
            refs: self.refs.iter().map(|row| centred(row)).collect(),
            detail: true,
            ..Self::default()
        };
        short.build();
        short
    }
    fn shifts(&self) -> &'static [u32] {
        if self.detail {
            DETAIL_SHIFTS
        } else {
            SHIFTS
        }
    }

    pub fn add(&mut self, row: Vec<u32>) -> usize {
        if self.refs.len() >= 65535 || row.len() > 65535 || !self.tables.is_empty() {
            return 0;
        }
        self.refs.push(row);
        self.refs.len()
    }

    pub fn build(&mut self) {
        self.tables = self
            .shifts()
            .iter()
            .map(|&s| Table::new(&self.refs, s))
            .collect();
    }

    pub fn scan(&self, query: &[u32], output: &mut Vec<u32>) {
        if query.len() < MIN {
            return;
        }
        let (max_difference, separation) = if self.detail { (7, 2) } else { (6, 3) };
        let mut anchors = vec![Vec::<(i32, u32)>::new(); self.refs.len()];
        for (q, &word) in query.iter().enumerate() {
            if q > 0 && q + 1 < query.len() && query[q - 1] == word && query[q + 1] == word {
                continue;
            }
            for (bank, &shift) in self.tables.iter().zip(self.shifts().iter()) {
                for &pair in bank.bucket(slot(word, shift)) {
                    let track = (pair >> 16) as usize;
                    let t = pair & 65535;
                    let other = self.refs[track][t as usize];
                    if (word ^ other).count_ones() <= max_difference {
                        anchors[track].push((q as i32 - t as i32, q as u32));
                    }
                }
            }
        }

        for (track, hits) in anchors.iter_mut().enumerate() {
            if hits.len() < 2 {
                continue;
            }
            hits.sort_unstable();
            let row = &self.refs[track];
            let mut i = 0;
            while i < hits.len() {
                let (d, a) = hits[i];
                let mut b = a;
                i += 1;
                while i < hits.len() && hits[i].0 == d && hits[i].1 <= b + REACH as u32 {
                    b = hits[i].1;
                    i += 1;
                }
                // Distinct evidence from at least two points in time.
                if b < a + separation {
                    continue;
                }
                let q = (a as usize).saturating_sub(REACH).max(d.max(0) as usize);
                let r = (q as i32 - d) as usize;
                let n = (b as usize + REACH + 1 - q)
                    .min(query.len() - q)
                    .min(row.len() - r);
                if n < MIN {
                    continue;
                }
                verify(
                    &query[q..q + n],
                    &row[r..r + n],
                    self.detail,
                    |start, len, err, margin| {
                        output.extend_from_slice(&[
                            track as u32,
                            (q + start) as u32,
                            (r + start) as u32,
                            len as u32,
                            (err * 100.).round() as u32,
                            (margin * 100.).round() as u32,
                        ]);
                    },
                );
            }
        }
    }
}

// Short alignments need very close agreement. Longer candidates may carry
// more mixing noise. Distances are mean differing features per 32-bit frame,
// never probabilities or estimates of authorship.
const WINDOWS: [(usize, f32); 9] = [
    (MIN, 3.1),
    (11, 3.8),
    (16, 4.3),
    (23, 5.1),
    (32, 5.9),
    (48, 6.5),
    (64, 7.65),
    (96, 8.6),
    (144, 9.2),
];
// Over the course of a short cut, the widest classifiers also pick up
// sounds on either side. The seven classifiers with widths <= 10 give
// us an additional 14-bit check. Require two exact narrow observations,
// a close centre, and a sharp peak over both sets of features. Report
// the error and margin for all 32 features, as with a regular interval.
fn short_detail(x: &[u32], y: &[u32], error: u32) -> Option<f32> {
    let (mut errors, mut centre, mut exact) = (0, 0, 0);
    let (mut peak, mut short_peak) = (0, 0);
    let (mut shifted, mut alt) = (0, 0);
    let (mut cx, mut cy) = (0, 0);
    for i in 0..8 {
        let diff = x[i] ^ y[i];
        let e = (diff & FAST).count_ones();
        errors += e;
        if errors > 9 || diff.count_ones() > 10 {
            return None;
        }
        if (2..6).contains(&i) {
            centre += e;
        }
        if e == 0 {
            exact += 1;
        }
        if i > 0 {
            let a = x[i - 1] ^ y[i];
            let b = x[i] ^ y[i - 1];
            let prev = x[i - 1] ^ y[i - 1];
            let gain = |m: u32| {
                (a & m).count_ones() as i32 + (b & m).count_ones() as i32
                    - (prev & m).count_ones() as i32
                    - (diff & m).count_ones() as i32
            };
            peak += gain(!0);
            short_peak += gain(FAST);
        }
        if i >= 4 {
            let a = x[i - 4] ^ y[i];
            let b = x[i] ^ y[i - 4];
            shifted += a.count_ones() + b.count_ones();
            alt += (a & FAST).count_ones() + (b & FAST).count_ones();
            cx += ((x[i - 4] ^ x[i]) & FAST).count_ones();
            cy += ((y[i - 4] ^ y[i]) & FAST).count_ones();
        }
    }
    // 14 adjacent comparisons, 8 controls displaced by half the cut.
    if exact >= 2
        && centre <= 4
        && peak >= 32
        && short_peak >= 24
        && cx.min(cy) >= 19
        && shifted >= error + 56
        && alt >= errors + 32
    {
        Some((shifted - error) as f32 / 8.)
    } else {
        None
    }
}

fn verify(query: &[u32], row: &[u32], detail: bool, mut emit: impl FnMut(usize, usize, f32, f32)) {
    let n = query.len();
    let mut sum = Vec::with_capacity(n + 1);
    sum.push(0);
    let mut total = 0u32;
    for i in 0..n {
        total += (query[i] ^ row[i]).count_ones();
        sum.push(total);
    }
    let distance = |a: usize, b: usize| (sum[b] - sum[a]) as f32 / (b - a) as f32;
    if detail {
        // The regular pass already handles 28 or fewer differences across
        // eight frames. Only consider the narrow range just above that.
        for a in 0..=n - 8 {
            let b = a + 8;
            let error = sum[b] - sum[a];
            if !(29..=38).contains(&error) || sum[b - 2] - sum[a + 2] > 14 {
                continue;
            }
            if let Some(margin) = short_detail(&query[a..b], &row[a..b], error) {
                emit(a, 8, distance(a, b), margin);
            }
        }
    }
    let mut spans: Vec<(usize, usize)> = Vec::new();
    for start in (0..=n - MIN).step_by(STEP) {
        for &(len, max) in WINDOWS.iter().rev() {
            if detail && len > 23 {
                continue;
            }
            let max = if detail && len == MIN { 3.6 } else { max };
            let end = start + len;
            if end > n || distance(start, end) > max {
                continue;
            }
            // No clean section can stand in for a badly aligned tail.
            let half = start + len / 2;
            if distance(start, half) > max + 1.35 || distance(half, end) > max + 1.35 {
                continue;
            }
            let edge = (len / 6).max(4);
            if distance(start, start + edge) > (max + 2.2).min(10.8)
                || distance(end - edge, end) > (max + 2.2).min(10.8)
            {
                continue;
            }
            if let Some((_, last)) = spans.last_mut() {
                if *last >= start + MIN / 2 {
                    *last = (*last).max(end);
                    break;
                }
            }
            spans.push((start, end));
            break;
        }
    }
    for (mut a, mut b) in spans {
        let limit = (distance(a, b) + 1.8).max(4.0);
        while b - a > MIN && distance(a, a + 3) > limit {
            a += 1;
        }
        while b - a > MIN && distance(b - 3, b) > limit {
            b -= 1;
        }
        if b - a < MIN {
            continue;
        }
        let error = distance(a, b);
        let length = b - a;
        // Longer matches use the primary index and its full temporal controls.
        if detail && length > 27 {
            continue;
        }
        // A steady tone, silence, or an invariant rhythm can give excellent
        // bit agreement at *any* offset. Require both recordings to change
        // over time and the measured alignment to beat displaced controls.
        let mut x = 0;
        let mut y = 0;
        let mut shifted = 0;
        let mut count = 0;
        for lag in [4, 7, 13, 21] {
            if lag * 3 > length * 2 {
                continue;
            }
            for k in a..b - lag {
                x += (query[k] ^ query[k + lag]).count_ones();
                y += (row[k] ^ row[k + lag]).count_ones();
                shifted +=
                    (query[k] ^ row[k + lag]).count_ones() + (query[k + lag] ^ row[k]).count_ones();
                count += 1;
            }
        }
        let variation = x.min(y) as f32 / count as f32;
        let margin = (shifted as f32 / (2 * count) as f32) - error;
        let required = if detail && length < 11 {
            7.2
        } else if length >= 80 {
            4.0
        } else if length >= 44 {
            4.85
        } else if length >= 18 {
            5.5
        } else {
            6.6
        };
        if variation < 7.5 || variation - error < required - 1.25 || margin < required {
            continue;
        }
        // Short windows can look convincing at several nearby offsets.
        // For imperfect matches require the alignment to sharpen at the
        // measured frame. Compare both one-frame displacements on equal
        // support, so a poor edge cannot create the improvement by itself.
        if length < 18 && error >= 2.5 {
            let mut displaced = 0;
            for i in a..b - 1 {
                displaced +=
                    (query[i] ^ row[i + 1]).count_ones() + (query[i + 1] ^ row[i]).count_ones();
            }
            let aligned = (sum[b - 1] - sum[a]) + (sum[b] - sum[a + 1]);
            if displaced < aligned + 4 * (length as u32 - 1) {
                continue;
            }
        }
        emit(a, length, error, margin);
    }
}
