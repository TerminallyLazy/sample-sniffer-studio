//! Chromaprint descriptors and local passage retrieval. Isolated in a worker.
//! Inputs are mono PCM and public measurements. Names, credits and the crate
//! are deliberately unavailable to the search engine.
use rusty_chromaprint::{Configuration, Fingerprinter};
use std::cell::RefCell;

mod passages;
use passages::Index;

#[derive(Default)]
struct Engine {
    index: Index,
    short: Option<Index>,
    samples: Vec<i16>,
    query: Vec<u32>,
    words: Vec<u32>,
}

thread_local! {
    static ENGINE: RefCell<Engine> = RefCell::new(Engine::default());
}

// Each returned pointer is used immediately. After a subsequent call the
// vectors may have moved or the wasm memory may have grown.
#[no_mangle]
pub extern "C" fn audio_buffer(n: usize) -> *mut i16 {
    ENGINE.with(|e| {
        let mut e = e.borrow_mut();
        e.samples.resize(n, 0);
        e.samples.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn word_buffer(n: usize) -> *mut u32 {
    ENGINE.with(|e| {
        let mut e = e.borrow_mut();
        e.words.resize(n, 0);
        e.words.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn words() -> *const u32 {
    ENGINE.with(|e| e.borrow().words.as_ptr())
}

#[no_mangle]
pub extern "C" fn delay() -> usize {
    Configuration::default().delay()
}

#[no_mangle]
pub extern "C" fn add_reference() -> usize {
    ENGINE.with(|e| {
        let e = &mut *e.borrow_mut();
        e.index.add(std::mem::take(&mut e.words))
    })
}

#[no_mangle]
pub extern "C" fn seal() {
    ENGINE.with(|e| e.borrow_mut().index.build())
}

// Calculate a new descriptor series without touching the reference index.
// Supplying the effective sample rate undoes vinyl speed/pitch changes in
// one bandlimited resampling pass. A negative rate scans backwards.
#[no_mangle]
pub extern "C" fn measure(rate: i32) -> usize {
    measure_stride(rate, 1365)
}

// Keep 4,096 samples of spectral context but change how far the window
// advances. A source can be sped up while its pitch is lowered or vice versa.
#[no_mangle]
pub extern "C" fn measure_stride(rate: i32, hop: usize) -> usize {
    if !(682..=2730).contains(&hop) {
        return 0;
    }
    ENGINE.with(|e| {
        let e = &mut *e.borrow_mut();
        let mut fp = Fingerprinter::new(&Configuration::default().with_frame_overlap(4096 - hop));
        if fp.start(rate.unsigned_abs(), 1).is_err() {
            return 0;
        }
        if rate < 0 {
            e.samples.reverse();
        }
        fp.consume(&e.samples);
        fp.finish();
        if rate < 0 {
            e.samples.reverse();
        }
        e.query.clear();
        e.query.extend_from_slice(fp.fingerprint());
        e.query.len()
    })
}

#[no_mangle]
pub extern "C" fn measured_words() -> *const u32 {
    ENGINE.with(|e| e.borrow().query.as_ptr())
}

// Also supports matching an existing query signature, e.g. to check
// independent submissions without ever handling the underlying audio.
#[no_mangle]
pub extern "C" fn use_signature() {
    ENGINE.with(|e| {
        let e = &mut *e.borrow_mut();
        std::mem::swap(&mut e.query, &mut e.words);
    })
}

// Stride describes elapsed query frames per frame of the reference. Values
// other than 1 let the search check independent tempo and pitch changes.
#[no_mangle]
pub extern "C" fn search(stride: f64) -> usize {
    ENGINE.with(|e| {
        let e = &mut *e.borrow_mut();
        e.words.clear();
        if stride == 1. {
            e.index.scan(&e.query, &mut e.words);
        } else if (0.5..=2.0).contains(&stride) {
            let n = (e.query.len() as f64 / stride).floor() as usize;
            let adjusted: Vec<u32> = (0..n)
                .map(|i| e.query[(i as f64 * stride) as usize])
                .collect();
            e.index.scan(&adjusted, &mut e.words);
            // A short apparent agreement can come from repeating the same
            // frame during tempo compensation. Require at least 12 source
            // frames and at least 10 distinct query frames for a time warp.
            // Native-rate and reversed measurements use the original grid.
            let mut write = 0;
            for i in (0..e.words.len()).step_by(6) {
                let q = e.words[i + 1];
                let n = e.words[i + 3];
                let distinct =
                    ((q + n - 1) as f64 * stride) as u32 - (q as f64 * stride) as u32 + 1;
                if n >= 12 && distinct >= 10 {
                    e.words.copy_within(i..i + 6, write);
                    write += 6;
                }
            }
            e.words.truncate(write);
        }
        e.words.len()
    })
}

// A second, centred view for short cuts. Use it only without frame
// stretching. Repeated or skipped frames would weaken the timing control.
#[no_mangle]
pub extern "C" fn search_centred() -> usize {
    ENGINE.with(|e| {
        let e = &mut *e.borrow_mut();
        e.words.clear();
        let index = e.short.get_or_insert_with(|| e.index.centred_copy());
        index.scan(&passages::centred(&e.query), &mut e.words);
        e.words.len()
    })
}

// words holds exactly the 15 observations needed for 8 centred frames.
#[no_mangle]
pub extern "C" fn supports_short(track: usize, start: usize) -> bool {
    ENGINE.with(|e| {
        let e = e.borrow();
        e.short
            .as_ref()
            .is_some_and(|index| index.supports_short(track, start, &e.words))
    })
}
