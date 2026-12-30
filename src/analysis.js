/*
 * Standalone worker entry point. Times exposed to the editor are seconds.
 * Audio alignment is measured in 44.1 kHz frames, with 10 ms feature hops.
 * No title, filename or asset ID participates in scoring.
 */
function analyze(target, refs, options = {}, progress = () => {}) {
  const SR = 44100, hop = 441, N = 1024, bins = 144, TAU = Math.PI * 2
  const { min, max, abs, round, sqrt, floor } = Math
  const start = max(0, round((options.start || 0) * SR))
  const end = min(target.pcm.length, round((options.end ?? Infinity) * SR))
  const slices = [], clips = [], events = [], history = [], ignoredReferences = []
  let bpm = +options.bpm || 120
  function finish() {
    progress(1)
    return { bpm, slices, clips, events, history, ignoredReferences }
  }
  if (end - start < 0.04 * SR) return finish()
  progress(0)

  // A small real-input FFT. Decimation by four leaves the musically useful
  // range for matching. Precise alignment later uses the untouched audio.
  const re = new Float64Array(N), im = new Float64Array(N)
  const win = new Float64Array(N), order = new Uint16Array(N)
  const cos = new Float64Array(N), sin = new Float64Array(N)
  const band = new Float64Array(N / 2)
  for (let i = 0; i < N; i++) {
    cos[i] = Math.cos(TAU * i / N)
    sin[i] = -Math.sin(TAU * i / N)
    win[i] = abs(i - N / 2) < 384 ? (1 + Math.cos(TAU * (i - N / 2) / 768)) / 8 : 0
    order[i] = (order[i >> 1] >> 1) | ((i & 1) << 9)
    if (i < N / 2) band[i] = 24 * Math.log2(i * SR / (4 * N * 80))
  }
  function fft(pcm, center) {
    for (let i = 0, k = center - 2 * N; i < N; i++, k += 4) {
      re[order[i]] = k >= 0 && k + 3 < pcm.length ?
        (pcm[k] + pcm[k + 1] + pcm[k + 2] + pcm[k + 3]) * win[i] : 0
      im[i] = 0
    }
    for (let w = 1, step = N / 2; w < N; w *= 2, step /= 2) {
      for (let b = 0; b < N; b += 2 * w) {
        for (let i = b, j = b + w, k = 0; i < b + w; i++, j++, k += step) {
          const x = re[j] * cos[k] - im[j] * sin[k]
          const y = re[j] * sin[k] + im[j] * cos[k]
          re[j] = re[i] - x
          im[j] = im[i] - y
          re[i] += x
          im[i] += y
        }
      }
    }
  }
  function index(asset) {
    const n = Math.ceil(asset.pcm.length / hop)
    const spectrum = new Float32Array(bins * n), flux = new Float32Array(n)
    const level = new Float32Array(n), peaks = Array.from({ length: bins }, () => [])
    const prev = new Float64Array(bins), power = new Float64Array(bins)
    for (let i = 0, base = 0; i < n; i++, base += bins) {
      fft(asset.pcm, i * hop)
      power.fill(0)
      for (let j = 8; j < N / 2 && band[j] < bins - 1; j++) {
        const b = band[j] | 0, f = band[j] - b
        const p = (re[j] * re[j] + im[j] * im[j]) * min(1, (j / 18) ** 3)
        power[b] += p * (1 - f)
        power[b + 1] += p * f
      }
      let total = 0, diff = 0
      for (let b = 0; b < bins; b++) {
        const x = sqrt(0.5 * power[b] + 0.25 * ((power[b - 1] || 0) + (power[b + 1] || 0)))
        total += x * x
        diff += max(0, x - prev[b])
        prev[b] = spectrum[base + b] = x
      }
      level[i] = sqrt(total)
      flux[i] = diff
      if (total < 1e-7) continue
      let peak = 0
      for (let b = 0; b < bins; b++) {
        const v = spectrum[base + b] /= level[i]
        peak = max(peak, v)
      }
      // Each query needs to visit only the frames containing its main partial.
      for (let b = 1; b < bins - 1; b++) {
        if (spectrum[base + b] >= 0.54 * peak && spectrum[base + b - 1] <= spectrum[base + b] &&
            spectrum[base + b] > spectrum[base + b + 1]) peaks[b].push(i)
      }
    }
    return { asset, spectrum, level, flux, n, peaks }
  }
  // A second export of the same mix is not an independent source. Find a
  // constant encoder / leading-silence delay on distributed sample probes,
  // then verify gain-independent correlation across the whole recording.
  // This does not rule out remasters with substantial processing or drift.
  function activeSpan(pcm) {
    let peak = 0
    for (const x of pcm) peak = max(peak, abs(x))
    let from = 0, to = pcm.length
    const floor = peak * .002
    while (from < to && abs(pcm[from]) <= floor) from++
    while (to > from && abs(pcm[to - 1]) <= floor) to--
    return pcm.subarray(from, to)
  }
  // Only trim the temporary identity check. All timing, scoring and
  // placement calculations below retain the recordings' original clocks.
  let activeTarget
  function sameRecording(raw) {
    if (raw === target.pcm) return true
    const signal = activeTarget ??= activeSpan(target.pcm)
    raw = activeSpan(raw)
    if (!signal.length || !raw.length) return false
    const n = min(raw.length, signal.length), difference = raw.length - signal.length
    const delay = min(round(.16 * SR), floor(.08 * n))
    if (abs(difference) > delay) return false
    let best = 0, shift = 0
    const ix = new Int32Array(128)
    for (let i=0; i<ix.length; i++) ix[i] = floor(n * (i+.5+.25*Math.sin(i)) / ix.length)
    for (let d = -delay; d <= delay; d++) {
      let xy=0, xx=0, yy=0
      for (let i=0; i<ix.length; i++) {
        const k=ix[i], j=k+d
        if (j<0 || j>=raw.length) continue
        const x=signal[k], y=raw[j]
        xx+=x*x; xy+=x*y; yy+=y*y
      }
      const score=xy*xy/(xx*yy+1e-20)
      if (score>best) { best=score; shift=d }
      if (score>.999999) break
    }
    if (best < .93) return false
    let xx=0, yy=0, xy=0
    for (let i=max(0,-shift); i<min(signal.length,raw.length-shift); i++) {
      const x=signal[i],y=raw[i+shift]
      xx+=x*x; yy+=y*y; xy+=x*y
    }
    return abs(xy)/sqrt(xx*yy+1e-20) >= .995
  }
  const eligible = refs.filter(a => {
    if (!a.pcm?.length) return false
    if (a.id!==target.id && !sameRecording(a.pcm)) return true
    ignoredReferences.push(a.id)
    return false
  })
  if (refs.length && !eligible.length) return finish()
  const song = index(target)
  progress(0.08)
  const sources = eligible.map((a, j, all) => {
      const s = index(a)
      progress(0.08 + 0.22 * (j + 1) / all.length)
      return s
    })
  const fromMix = sources.length === 0
  if (fromMix) sources.push(song)

  // Estimate pulse and grid phase from positive spectral changes. Integer BPM
  // candidates allow the beat length to differ from an integer number of hops.
  const onsets = []
  for (let i = 0; i < song.n; i++) {
    const f = song.flux
    if (f[i] > (f[i - 1] || 0) && f[i] >= (f[i + 1] || 0) && f[i] > 0.0001)
      onsets.push({ frame: i + 1, weight: sqrt(f[i]) })
  }
  const near = (x, period) => x - round(x / period) * period
  let phase = 0, highest = -1
  const fixed = +options.bpm > 0
  for (let tempo = fixed ? bpm : 68; tempo <= (fixed ? bpm : 182); tempo++) {
    const period = 6000 / tempo
    const votes = new Float64Array(Math.ceil(period))
    for (const o of onsets) {
      const p = o.frame % period
      for (let j = -3; j <= 3; j++) {
        const bin = round((p + j + period) % period) % votes.length
        votes[bin] += o.weight * (1 - abs(j) / 4)
      }
    }
    // Off-beat accents in a cut-up rhythm also vote for the enclosing beat.
    const support = votes.map((v, i) => {
      const at = div => votes[round((i + period * div) % period) % votes.length]
      return v + 0.55 * at(0.5) + 0.35 * (at(0.25) + at(0.75))
    })
    const best = max(...support)
    const result = best * period ** 0.30 * Math.exp(-0.2 * Math.log2(tempo / 115) ** 2)
    if (result > highest) {
      highest = result
      bpm = tempo
      phase = near(support.indexOf(best), period)
    }
  }
  if (!onsets.length && !fixed) bpm = 120
  if (abs(phase) <= 3 || (abs(near(phase, 1500 / bpm)) <= 2 &&
      abs(near(song.n, 6000 / bpm)) <= 2)) phase = 0
  const beat = SR * 60 / bpm
  const grid = [start]
  const origin = fixed && Number.isFinite(options.beatOffset)
    ? round((options.beatOffset % (60/bpm)) * SR) : phase * hop
  for (let k = floor((start - origin) / beat) + 1; origin + k * beat < end; k++) {
    const x = round(origin + k * beat)
    if (x - start >= 0.1 * beat && end - x >= 0.1 * beat) grid.push(x)
  }
  grid.push(end)

  // Test normal playback, tape-speed changes, and independent transposition.
  // Pitch represents only the semitones applied *after* varispeed.
  const transforms = []
  for (const semis of [0, -12, 12, -7, 7, -5, 5, -4, 4, -3, 3, -2, 2, -1, 1]) {
    transforms.push({ rate: 2 ** (semis / 12), pitch: 0, shift: 2 * semis })
    if (semis) transforms.push({ rate: 1, pitch: semis, shift: 2 * semis })
  }
  for (const rate of [0.75, 1.25, 1.5]) transforms.push({ rate, pitch: 0, shift: round(24 * Math.log2(rate)) })

  // Use normalized correlation at sparse positions throughout the excerpt.
  // A coarse-to-fine lag search gets sub-hop accuracy even through added drums.
  function align(a, length, ref, offset, rate, reverse, lag = 0) {
    const raw = ref.asset.pcm, span = round(length * rate)
    const count = 256, ix = new Int32Array(count), values = new Float32Array(count)
    let energy = 0
    for (let j = 0; j < count; j++) {
      const k = min(length - 1, floor(length * (j + (j * 0.61803398875 % 1)) / count))
      const pos = floor(k * rate)
      ix[j] = reverse ? span - 1 - pos : pos
      const v = values[j] = target.pcm[a + k] - (lag && k >= lag ? target.pcm[a + k - lag] : 0)
      energy += v * v
    }
    let corr = 0, pos = offset, gain = 1
    function search(lo, hi, step) {
      for (let x = max(0, lo); x <= min(hi, (fromMix ? a : raw.length) - span); x += step) {
        let xy = 0, yy = 0
        for (let j = 0; j < count; j++) {
          const u = x + ix[j]
          const v = raw[u] - (lag ? (raw[u + (reverse ? lag : -lag)] || 0) : 0)
          xy += values[j] * v
          yy += v * v
        }
        const sim = xy / sqrt(energy * yy + 1e-20)
        if (sim > corr) {
          corr = sim
          pos = x
          gain = xy / yy
        }
      }
    }
    search(offset - 2 * hop, offset + 2 * hop, 7)
    search(pos - 7, pos + 7, 1)
    search(offset - 8, offset + 8, 1)
    return { corr, pos, gain }
  }

  function matches(a, z) {
    const length = z - a
    if (length < 0.075 * SR) return []
    const count = 7, short = length < 0.19 * SR
    const margin = short ? min(0.2, 0.020 * SR / length) : 0
    const position = j => margin + (1 - 2 * margin) * (j + 0.5) / count
    const query = [], strong = [], energies = []
    let loud = 0, anchor = 0, dominant = 0, power = 0
    for (let j = 0; j < count; j++) {
      const idx = min(song.n - 1, round((a + length * position(j)) / hop))
      const frame = idx * bins
      let peak = 0
      for (let b = 1; b < bins; b++) {
        if (song.spectrum[frame + b] > song.spectrum[frame + peak]) peak = b
      }
      query.push(frame)
      strong.push(peak)
      energies.push(song.level[idx])
      power += song.level[idx] ** 2
      const value = song.spectrum[frame + peak] * sqrt(song.level[idx])
      if (value > dominant) {
        dominant = value
        anchor = j
      }
      loud = max(loud, song.level[idx])
    }
    if (loud < 0.01) return []
    // A stationary sine wave can correlate perfectly with an unrelated
    // sustained note. Demand at least some independent spectral detail.
    const detailed = query.some((base,j) => {
      const principal = strong[j], value = song.spectrum[base + principal]
      if (energies[j] < loud * .1) return false
      if (abs(principal - strong[anchor]) > 5) return true
      for (let b = 0; b < bins; b++)
        if (abs(principal - b) > 6 && song.spectrum[base+b] > value*.17) return true
      return false
    })
    if (!detailed) return []
    const candidates = []
    for (const ref of sources) {
      const pool = []
      const limit = fromMix ? a : ref.asset.pcm.length
      const positions = new Int32Array(count)
      const guide = strong.map((b, j) => song.spectrum[query[j] + b] * 0.16)
      for (const transform of transforms) {
        const { rate, pitch, shift } = transform
        // For sixteenths, prioritize exact waveform matches. Independent
        // transposition is too ambiguous on very short fragments.
        if (short && (pitch || (rate !== 1 && rate !== 2 && rate !== 0.5))) continue
        const span = round(length * rate), last = limit - span
        const key = strong[anchor] - shift
        if (last < 0 || key < 0 || key >= bins) continue
        for (const reverse of [false, true]) {
          const steps = query.map((_, j) => (reverse ? 1 - position(j) : position(j)) * span / hop)
          const low = max(0, shift), high = min(bins, bins + shift)
          let best = null
          for (let band = max(0, key - 1); band <= min(bins - 1, key + 1); band++) {
            let nextPeak = 0
            for (const peak of ref.peaks[band]) {
              if (peak < nextPeak) continue
              // A two-hop stride on long material still leaves the refined
              // source position inside the finer waveform search radius.
              if (limit > 15 * SR) nextPeak = peak + 2
              let offset = round((peak - steps[anchor]) * hop)
              if (offset > last + hop) break
              if (offset < -hop) continue
              offset = max(0, min(last, offset))
              // Reject bad matches before any dense inner products. A frame
              // missing its guiding partial already earns zero in the fit.
              let missing = 0
              for (let j = 0; j < count; j++) {
                const idx = min(ref.n - 1, round(offset / hop + steps[j]))
                positions[j] = idx
                if (ref.level[idx] <= 0.001 || guide[j] <= 0 ||
                    strong[j] < low || strong[j] >= high ||
                    ref.spectrum[idx * bins - shift + strong[j]] < guide[j]) {
                  positions[j] = ~idx
                  if (++missing > 2) break
                }
              }
              if (missing > 2) continue
              let dot = 0, norm = 0, env = 0, floorSim = 1
              for (let j = 0; j < count; j++) {
                const idx = positions[j] < 0 ? ~positions[j] : positions[j]
                const x = query[j], y = idx * bins - shift
                let sim = 0
                if (positions[j] >= 0) {
                  for (let b = low; b < high; b++) sim += song.spectrum[x + b] * ref.spectrum[y + b]
                }
                dot += sim
                floorSim = min(floorSim, sim)
                norm += ref.level[idx] ** 2
                env += ref.level[idx] * energies[j]
                if (dot + count - 1 - j < 0.68 * count) break
              }
              const spectral = dot / count
              if (spectral < 0.68) continue
              const envelope = env / sqrt(norm * power + 1e-19)
              const fit = 0.66 * spectral + 0.24 * envelope + 0.10 * floorSim
              if (best && best.fit >= fit) continue
              best = { ref, pos: offset, span, rate, reverse, pitch, spectral, envelope,
                fit, floorSim, gain: sqrt(power / max(norm, 1e-10)) }
            }
          }
          if (best && (!pitch || best.fit >= 0.925)) pool.push(best)
        }
      }
      pool.sort((x, y) => y.fit - x.fit)
      for (const m of pool.slice(0, 5)) {
        if (short && m.spectral < 0.78) continue
        let waveform = 0
        if (!m.pitch) {
          let al = align(a, length, ref, m.pos, m.rate, m.reverse)
          // First differences suppress low-frequency kicks. A borderline
          // spectral fit requires stronger waveform agreement after filtering
          // and another independent full-band match from that recording.
          if (short && m.rate === 1 && al.corr < 0.88 && m.spectral > 0.87) {
            const filtered = align(a, length, ref, m.pos, m.rate, m.reverse, 17)
            if (filtered.corr > al.corr && (m.spectral > 0.90 || filtered.corr > 0.92)) {
              al = filtered
              m.filtered = true
            }
          }
          waveform = al.corr
          if (waveform > 0.52) {
            m.pos = al.pos
            m.gain = al.gain
          }
        }
        const strong = (waveform > 0.83 && m.spectral > 0.68) ||
          (waveform > 0.65 && m.spectral > 0.94 && m.floorSim > 0.61)
        const precise = m.pitch !== 0 && m.fit >= 0.925 && m.spectral >= 0.918 && m.floorSim > 0.62
        if (short && (waveform < 0.88 || m.spectral < 0.78)) continue
        if (!strong && !precise) continue
        m.at = a
        m.gain = min(2, max(0.05, m.gain))
        m.score = min(1, strong ? 0.51 * m.fit + 0.49 * waveform : 0.85 * m.fit)
        m.waveform = waveform
        candidates.push(m)
      }
    }
    candidates.sort((x, y) => y.score - x.score)
    return candidates
  }

  const result = []
  function add(pool) {
    const m = pool[0]
    if (!m) return
    m.alts = pool.filter(x => x.ref !== m.ref && m.score - x.score < 0.1)
      .filter((x, i, all) => all.findIndex(y => y.ref === x.ref) === i).slice(0, 2)
    result.push(m)
  }
  for (let i = 0; i < grid.length - 1; i++) {
    const a = grid[i], z = grid[i + 1], mid = round((a + z) / 2)
    const whole = matches(a, z)
    if (whole.length && whole[0].score > 0.77) {
      add(whole)
    } else {
      const left = matches(a, mid), right = matches(mid, z)
      if (whole.length && (!left.length || !right.length ||
          whole[0].score + 0.08 > (left[0].score + right[0].score) / 2)) {
        add(whole)
      } else {
        const before = result.length
        for (const [pool, first, last] of [[left, a, mid], [right, mid, z]]) {
          if (pool.length) {
            add(pool)
          } else {
            const split = round((first + last) / 2)
            add(matches(first, split))
            add(matches(split, last))
          }
        }
        if (result.length === before && fromMix) {
          let energy = 0
          for (let j = a; j < z; j += 8) energy += target.pcm[j] ** 2
          if (energy / (z - a) > 1e-9) result.push({ ref: song, pos: a, span: z - a, at: a,
            rate: 1, reverse: false, gain: 1, pitch: 0, score: 0, alts: [] })
        }
      }
    }
    progress(0.30 + 0.68 * (i + 1) / (grid.length - 1))
  }

  // A filtered fragment can resemble an isolated note on an unrelated
  // recording. Require independent full-band evidence from that recording.
  const supported = new Set(result.filter(m => !m.filtered && m.score > 0).map(m => m.ref))
  for (let j = result.length - 1; j >= 0; j--) {
    const m = result[j]
    m.alts = m.alts.filter(x => !x.filtered || supported.has(x.ref))
    if (m.filtered && !supported.has(m.ref)) {
      if (m.alts.length) result[j] = { ...m.alts[0], alts: m.alts.slice(1) }
      else result.splice(j, 1)
    }
  }

  // Canonicalize source regions *after* scoring so every placement and every
  // competing recording references a stable source-time-ordered identity.
  const ordered = result.concat(result.flatMap(m => m.alts))
    .sort((a, b) => sources.indexOf(a.ref) - sources.indexOf(b.ref) || a.pos - b.pos)
  function letter(i) {
    return (i >= 26 ? letter(floor(i / 26) - 1) : '') + String.fromCharCode(65 + i % 26)
  }
  for (const m of ordered) {
    const asset = m.ref.asset.id, start = m.pos / SR, end = (m.pos + m.span) / SR
    // Accommodate rounding/lag jitter of a few samples. The previous 35 ms
    // tolerance merged audibly different attacks and reconstructed the wrong audio.
    let s = slices.find(s => s.asset === asset && abs(start - s.start) <= 8 / SR && abs(end - s.end) <= 8 / SR)
    if (!s) {
      s = { id: letter(slices.length), asset, start, end }
      slices.push(s)
      history.push({ type: 'slice', ...s })
    }
    m.slice = s.id
  }
  function placement(m) {
    const { slice, rate, reverse, pitch, gain, score } = m
    return { slice, at: m.at / SR, rate, reverse, pitch, gain, score }
  }
  for (const m of result) {
    const id = 'c' + (clips.length + 1)
    clips.push({ id, ...placement(m), alternatives: m.alts.map(placement) })
    events.push(id)
    history.push({ type: 'placement', clip: id, ...placement(m), asset: m.ref.asset.id,
      start: m.pos / SR, end: (m.pos + m.span) / SR, spectral: m.spectral, waveform: m.waveform })
  }
  return finish()
}
