# Local acoustic search

This worker receives one mono 44.1 kHz target and a set of compressed Chromaprint measurements. The selector in `src/recordingCatalog.ts` passes no artist names, titles, account data, video links or file paths to the worker. The recording ID in the results is an array position. The browser attaches the public credits and links after matching.

## Rebuild

Both deployed WebAssembly modules are checked in, so the normal Studio build only requires Node. The following commands run from the Studio repository root and reproduce the module with Rust 1.99.1.

```sh
rustup target add --toolchain 1.99.1 wasm32-unknown-unknown
export RUSTFLAGS="--remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo"
cargo +1.99.1 build --manifest-path tools/acoustic-index/Cargo.toml --locked --release --target wasm32-unknown-unknown
cp tools/acoustic-index/target/wasm32-unknown-unknown/release/studio_signatures.wasm src/assets/signatures-scalar.wasm
export RUSTFLAGS="-C target-feature=+simd128 $RUSTFLAGS"
cargo +1.99.1 build --manifest-path tools/acoustic-index/Cargo.toml --locked --features simd --release --target wasm32-unknown-unknown
cp tools/acoustic-index/target/wasm32-unknown-unknown/release/studio_signatures.wasm src/assets/signatures.wasm
chmod 644 src/assets/signatures*.wasm
node --test tests/recordingSearch.mjs
node scripts/audit-fingerprints.mjs > coverage.json
node build.mjs
```

If you set `CARGO_TARGET_DIR`, use that location in the copy command. Update `src/assets/signatures-license.txt` when changing dependencies. The data credits and software licenses are separate.

Studio validates the RustFFT SIMD module before use and loads the portable build on browsers that lack those instructions. With enough CPU and memory the browser can check tempo independently. It can also separate forward and reverse analysis and dedicate a worker to stereo channels. Each grid stays with the corresponding measurements of the original mix. The results return to serial search order before selecting passages and the time grids merge for follow-up checks. One worker performs all the same comparisons for very long songs, large indexes, short selections and cached checks. Stop terminates the active workers. These scheduling choices do not shorten the analyzed recording.

## How a passage is checked

1. The worker expands algorithm 1 descriptors and builds three tables of frame positions from different portions of each 32-bit acoustic feature vector.
2. It measures the target at multiple playback rates, forward and backward. The fine speed pass checks the mix in both directions at the same rates, including small changes around normal speed. These extra measurements keep native frame spacing and require at least 11 aligned frames, or 14 with centred filters. The denser search extends two semitones above and below normal speed. The worker keeps counts of 20 ms blocks with measurable signal so a change into silence cannot place a match entirely in a silent interval. Additional searches vary tempo independently, including when the sample has also been transposed. The detailed comparison only uses the native spacing between remeasured frames. Alternate frame positions help with short cuts at arbitrary start times. A second index aligns the centers of the 16 Chromaprint classifiers, whose windows differ in width. It checks frames measured from the original mix, including newly measured speed changes and reversals. It discards unsupported edges and never repeats measured frames to change their spacing. A `centred` cue comes from that comparison.
3. Two or more time-consistent observations nominate an alignment. The verifier measures the difference over complete sequences of frames, trims weak edges, checks for variation over time and compares the result with shifted controls. For short imperfect alignments it also checks the difference one frame to either side. An independent tempo change requires at least 12 catalog frames and 10 distinct target frames because resampling can repeat a frame. A distance is a feature difference, never a probability.
4. A second pass reduces short transients. It compares local median power across time and across frequency using a ring of 13 overlapping windows. It preserves phase, remeasures the result and rejects placements without evidence at the same offset in the original mix. This diagnostic signal stays inside the worker.
5. When the target contains aligned repeats, the worker can subtract a stable layer or estimate what several cycles share. For that estimate, it refines the lag at sample resolution and checks agreement around each frame. It takes the median of the real and imaginary parts in each frequency bin across three to six cycles. This can reduce a changing voice above a repeating phrase. Both the standard and fine playback rates are checked. A shared-layer cue must show above-background agreement at the same position in the unmodified target. The worker discards these intermediate signals.
6. The browser groups nearby measurements, maps the song and catalog clocks back into seconds and checks sustained coverage on both clocks for a possible same-recording match. The separate Trace detector requires source audio.

## Short sounds and full-recording catalogs

Each recording measured with the offline Archive page or command-line tool carries both a complete Chromaprint sequence and spectral peaks. They share one clock. Older catalogs with only Chromaprint continue to work. The two methods count as checks on the same recording.

The MIT-licensed encoder in `src/landmarks.js` takes 11,025 Hz mono PCM. A 1,024-sample window advances by 800 samples. Each frame stores up to four prominent frequencies on a logarithmic axis, without samples, phase or level. The header fixes the encoder version and sample count. Studio checks both the length and the frame encoding on import.

The browser checks both the original mix and the stereo difference signal when available. It looks for groups of peaks that retain their relative spacings, then tests how the time and frequency offsets evolve forward and in reverse. Two measurements support one another only when their target and source clocks, direction, pitch and playback rate agree. An alternate clock is retained separately for review. On an aligned interval, a second pass can ignore dominant matched frequency peaks and check for a quieter recording. This is flagged as `maskedPeaks`. It produces no isolated audio. A peak count measures alignment and conveys no probability. Repeated phrases, masking, common chords and independent pitch and tempo changes can introduce ambiguity or hide a sample.

Use the following commands for generated nonmusical controls. The scale check borrows the catalog durations and generates its own input. It measures capacity and detection on those controls. It cannot establish coverage or performance on the corresponding songs.

```sh
node --test tests/landmarks.mjs tests/landmarkPass.mjs tests/transferPack.mjs
node tools/acoustic-index/benchmark-landmarks.mjs --combined --native --seed 840119
SNIFFER_ARCHIVE_SCALE=dual node --test tests/fullTransferScan.mjs
```

## Finding a quieter recording underneath a match

A reliable phase alignment in the current project or a newly verified transfer can expose a second sound. Studio copies the corresponding source intervals into a worker without titles or file paths. It predicts the first waveform at the measured speed and polarity in 8,192-sample windows with 50% overlap. For each window the fitted delay stays within a few samples of the reported alignment. It estimates gain on one set of samples and measures the remaining power on a second set. Only blocks with strong agreement and appreciable remaining energy can contribute. Straightforward copies of one song have no reason to launch a second fingerprint search.

If a new recording matches the untouched waveform, Studio can repeat the search under two or more recordings. A pass at depth *n* needs *n* distinct, phase-aligned recordings overlapping the same blocks. These deeper checks fit 16,384 samples at a time with 50% overlap. At each step Studio chooses the strongest remaining supported alignment. It drops blocks where a fit fails or the mix is already explained. A second placement of one recording never counts as another layer. Unloading a required recording disables the associated preview.

The worker searches the temporary remainder in both directions. It also checks spectral peaks for recordings that carry them. Both methods require a passage of at least 1.5 seconds, sufficient audible signal and measurable foreground reduction. For Chromaprint, at least 16 aligned frames and 1.5 seconds of support must overlap an active region. The stored measurement uses `layer: "under"` and the song clock. `reducedLayers` records a depth above one. Its timing remains a lead. The worker releases the temporary signal after the comparison. A short **Underneath** preview recomputes the same blocks using weakly held source coordinates. The producer can play it and Astra can request it beside the original mix using `listen_layer`. The original player, project, audio export and recognition inputs stay unchanged. An additional eligible Library of Congress transfer still has to match the **unmodified** mix before entering Trace.

When the original mix has too few prominent landmarks, the direct comparison can use a reduced waveform to propose a time and speed. Studio tests the proposal again on the untouched mix, using phase peaks and signed correlation of the waveform and its second difference. It rejects discontinuous support. A proposal can join interrupted fragments only when it agrees with each existing fragment at both ends within 2.5 samples. A candidate can never be subtracted from the mix to establish its own timing.

Two more checks guard against false layers in the direct waveform map. A single sustained note can have a high correlation with excerpts of many unrelated songs. A short waveform match without a supporting phase path has to agree across audible frequency bins unless its correlation is already near unity. When a longer, well-aligned recording accounts for essentially all the signal, Studio checks the shorter candidate against the remaining waveform. It refines sub-sample timing before this test to avoid mistaking a tiny offset for another instrument.

## Stereo inputs

A two-channel decode keeps a weak link to the original AudioBuffer. When necessary the browser can re-read the same local File and check its mono samples against the current target. For a stereo file with appreciable channel differences, Studio retains a 16-bit half-difference for only the latest stereo song in the tab. The mix is unchanged. Project files, catalog exports and passage maps exclude separate channels and this diagnostic signal. A verified Astra investigation can request paired WAV excerpts of the mix and one channel or the difference, up to twelve seconds per clip.

For the stereo pass the worker measures the difference and reconstructs left and right from the mean and half-difference, one buffer at a time. Material identical in the two channels cancels in the difference. It can also cancel the desired sound, so the whole mix is always checked. The additional passes measure the signed playback rates, including small transfer differences. Each channel placement requires at least 11 aligned observations at the measured frame spacing. The usual alignment controls and suppression of overlapping placements also apply. An isolated search copies only its selected range of the channel difference. Repeated catalog checks can reuse these measurements.

## Short cuts

For a selected phrase, the worker adds silence before and after the selected samples to complete the filter windows. It clips the reported interval to the real signal and rejects intervals that extend more than 6% outside the selection. Candidate times are translated back to the song clock. The selected samples and their measurements leave no entry in the whole-song cache.

The seven classifiers with the shortest windows contribute 14 bits to a separate table. This table proposes positions for the centred pass. On an eight-frame span with 29 to 38 differing bits overall, at least two of the eight observations must match all 14 short-window bits. Both views must show a sharp alignment relative to offsets of one frame and four frames. The comparison also rejects weak centres and sequences with too little variation. A short-window candidate still reports the difference over all 32 bits. A borderline eight-frame hit or any eight-frame centred result on the transient-reduced signal needs support on two other quarter-frame grids of the original mix at the same offset. Altered-speed transient reduction cannot supply those controls for that window, so it requires a longer placement. This extra check runs at native speed. It can find a lead even when the sample is too short for the widest filters to fit entirely inside it.

At half or double speed in either direction, a centred hit needs 14 frames, the same minimum as a fine-speed centred hit. This reduces coincidences between patterns that share pitch classes across octaves. Full-band matches keep the usual threshold.

A centred eight-frame match in a reversed or speed-adjusted mix has no extra quarter-frame grids. Studio checks all 15 original observations that contributed to the eight frames. Their timing must beat the one-frame shifts in both directions by an average of at least one bit over the 28 equal-length comparisons. This retains short cuts with a clear timing peak.

For a filtered match shorter than 18 frames, the unprocessed mix must support the timing too. Studio compares the proposed alignment with both one-frame shifts over equal spans. A tie or a better average fit at the shifted positions rules out that filtered lead.

For short repeats, the same sample can have different sounds on each side. A second check uses only the samples inside each occurrence. For pairs lasting 1.14 to 5.5 seconds at nearly the same speed it measures four grids on each side. Both sides must independently pass the usual match thresholds, agree on the source position to within 0.17 seconds and overlap on that source for at least 0.58 seconds. A `phrase` lead may fill a time missing from the whole-song results. It cannot displace a whole-song hit or extend a match to a repeat with no supporting measurement. The tab caches the additional grids with the song measurements for use when the user adds fingerprints.

## Separate changes in pitch and tempo

The independent tempo pass treats the step between measurements separately from the sample rate. It uses the same 4,096-sample FFT window with 84 combinations of effective sample rate and hop, so a slowed high-pitched sample can still align with its original. Only the steps vary with spacing when converting measured frames back to the target clock. Source times remain on the fixed catalog grid. This pass requires at least 16 aligned frames, compares fresh measurements and uses no repeated frames. The worker keeps these measurements in the same temporary cache as the other passes.

For an accepted interval of at least 36 frames the worker also estimates the residual offset in each quarter. It refines the reported playback rate and source boundaries only when all four parts support a consistent trend (at least 0.75 frame of drift, R² of 0.8 or higher and no more than 4% correction). This adjustment cannot produce a new hit.

## Two fingerprints for one recording

The optional `alternate` field carries a distinct fingerprint for the same AcoustID track. Use an offline cache of AcoustID fingerprint pages named by numeric ID. The first command pairs available measurements and the second checks the expanded catalog after placing it at `src/assets/fingerprints.json`.

```sh
node tools/acoustic-index/pair-prints.mjs primary.json public-data/prints > paired.json
node scripts/audit-fingerprints.mjs > coverage.json
```

The pair builder checks the AcoustID track, the link between the pages and the durations. It leaves the separate query set in `tests/alternateSignatures.json` out of the index. Identical and near-identical measurements, long disagreements and poor time contrast are ineligible. Studio recomputes the timing offset when importing a catalog.

The search sees every measurement separately. The browser groups hits from paired prints after matching. To mark agreement the hits must have the same direction, similar pitch and speed, a substantial overlap in the song and consistent times at both ends after allowing for the measured difference between transfers. The displayed overlap is the part supported by both observations. Either print can still supply a lead alone. The total fingerprint count includes both, while the number of playlist entries and the number of possible source recordings count each once. Two fingerprints of one performance cannot prove a sampling credit.

## Rechecking the same song

The tab caches comparisons by immutable target PCM and repeat map. Reuse requires identical recording ID, fingerprint ID, encoded data, frame count and duration. Positive and negative comparisons are kept separately from the current display names and video links. The index suppresses common frame patterns per individual recording. Filtering by frequency across the entire catalog could move an existing alignment when another recording is added.

For the most recent target only, the browser keeps the measured 32-bit query frames for each pass. On an incremental check it sends them to the local worker in place of the PCM. The worker compares new or changed rows. When the set of peak descriptors changes, all recordings with peaks are checked together to avoid stale overlap detections. Removing the foreground measurement can invalidate a quieter lead. The report lists these checks under `work.rechecked`. The report contains counts and times. The cache is never written into a project, transmitted to a provider or included in exported evidence. A new investigation always starts with the current local selection. Explicit updates keep earlier public research separate and count overlapping fingerprints once.

## Coverage

`src/assets/fingerprints.json` contains public measurements from [AcoustID contributors](https://acoustid.org/database) with [MusicBrainz recording identifiers](https://musicbrainz.org/doc/Canonical_MusicBrainz_data). It includes the dataset license, a description of the selection and encoding, and links to playlist IDs derived from artist, title and duration. Each numeric print ID resolves under `https://acoustid.org/fingerprint/`. The public catalog data is available under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). The MusicBrainz mapping is CC0.

Some rare singles have an AcoustID fingerprint without a usable MusicBrainz link. For those records `submission` identifies a contributor tag in the public [data export](https://data.acoustid.org/). It links the artist and title from `meta` to the numeric track in `track_meta` and to a print in `track_fingerprint`. The fingerprint can be older than its label. In that case `fingerprintDate` identifies its separate export day. These dates refer to database events and say nothing about the recording's release date. The UI labels those names “Contributor credit” and links to the public track. If a label is mistaken, the sound comparison still describes the indicated print.

Use these commands to list the source files and check the joins locally. Point the second command at a directory with the exported `YYYY/YYYY-MM/` subdirectories. The verifier also checks any saved public fingerprint pages at `prints/<numeric id>.html` against the encoded values, duration and AcoustID track. If supplied, saved recording pages at `acoustid/<MusicBrainz recording id>.html` verify the link between each track and its fingerprint ID. It makes no network requests.

```sh
node tools/acoustic-index/check-submissions.mjs --list
node tools/acoustic-index/check-submissions.mjs /path/to/acoustid-data > verified-labels.json
node tools/acoustic-index/check-attribution.mjs /path/to/acoustid-data > competing-credits.json
```

The attribution audit flags tracks where another artist or title has at least as much support in AcoustID’s linked recording table. Review these candidates for aliases, alternate titles or conflicting credits. The counts measure contributor support for a label. They say nothing about whether a song sampled the recording. During a new lookup, the companion skips disputed credits and tries another eligible fingerprint. If only disputed versions remain, Studio reports the ambiguity.

The large collections can include multiple uploads of the same transfer. The audit uses the browser selector so a shared fingerprint counts once, while both linked videos count toward title coverage. An individual source descriptor often covers roughly 117 seconds. Source time is relative to the catalog transfer. The search scans the full target even when the source feature series stops early.

`Find fingerprints` checks matching public names and recording lengths through the companion. Only the enabled collections participate in automatic local matching. An optional public investigation can compare additional catalog entries drawn from its own current public search results. Those lookups use spans of the public metadata held by the helper. The target and private library remain outside these lookup requests.

## National Jukebox transfers

`src/assets/jukebox.json` is separate from the playlist catalog. Its recordings appear in the [jazz](https://citizen-dj.labs.loc.gov/loc-jukebox-jazz/use/) or [blues](https://citizen-dj.labs.loc.gov/loc-jukebox-blues/use/) collection of Citizen DJ, Library of Congress. The [public domain release](https://citizen-dj.labs.loc.gov/public-domain-2022/) describes the pre-1923 material.

- `transfers` contains full-length measurements. The identifier `jukebox-<take number ID>` belongs to the Library. Each recording was checked against the [National Jukebox data package](https://data.labs.loc.gov/jukebox/), then decoded to 44,100 Hz signed 16-bit mono PCM and measured with libchromaprint algorithm 1 over the entire transfer. The field `frames` counts valid observations. Windowing consumes a few seconds of context at the boundaries. The catalog contains encoded features, file sizes and SHA-256 digests. The audio stays outside the bundle.
- `records` contains additional public measurements from AcoustID, linked through a MusicBrainz recording whose artist, label, date, matrix and take match the archive item. The contributor transfer and the archive recording can have different clocks. The selector searches each measurement once, groups the resulting intervals under the same record and preserves each source time. The playlist coverage counts exclude this collection.
- The full transfer of Victor 35701, matrix C-24394, take 3 is longer than the file listed in the bulk manifest. Its first 2,953,216 bytes matched the listed digest. The `prefix` field records that length and digest. The complete transfer supplied both the signature and the SHA-256 that Studio checks.

A direct check requires a measured passage. Start with **Scan & verify**, choose **Verify audio** from Evidence, or enable **Find original recordings** in an Astra investigation. Only the built-in catalog can identify an eligible Library of Congress transfer. Studio sends no target audio to the Library, rejects redirects and checks the file size, SHA-256 and decoded duration. A confirmed source keeps its Library item link in the project and the exported passage map. Select **Browse** beside **Historical jazz & blues** to review titles, performers, years, record numbers and durations offline.

The following checks have no network dependency. The first command tests the association, source counts and permitted URLs. The second checks the two published Citizen DJ listings saved as `jazz.html` and `blues.html`, the National Jukebox JSONL release and its audio manifest saved as `bulk-metadata.jsonl` and `bulk-manifest.json`. For any local transfer named `<numeric item ID>.mp3`, that check also verifies the file, decodes it with FFmpeg and compares the app’s measurements to the independent signature. The last command checks saved public contributor pages in the supplied directory, named `<MusicBrainz recording ID>.html` and `<fingerprint ID>.html`.

```sh
node --test tests/jukebox.mjs
node tools/acoustic-index/check-jukebox.mjs /path/to/archive-review
node tools/acoustic-index/check-submissions.mjs /path/to/contributor-pages --jukebox
```

To test quieter layers with existing local copies of the public-domain transfers, run `node tools/acoustic-index/check-stacks.mjs /path/to/transfers`. Place the twelve MP3s named in the script in that folder, using the numerical Library of Congress ID as each filename (for example `129854.mp3`). The test checks the catalog hashes before using FFmpeg. It makes a 60-second mix in memory with four groups of three recordings, including three reversed cuts. It checks every recording’s time, direction and speed in the original mix and compares the incremental result to a fresh pass. No media leaves the machine.

To reproduce `src/assets/jukebox-peaks.json`, use that same archive-review directory, FFmpeg and the verified local files. The builder checks the Citizen DJ lists, item IDs, sizes and original file digests. It keeps only the resulting measurements. Add `--resume` to continue an interrupted run. The optional `--fetch` flag reads missing pre-1923 transfers from the Library of Congress into memory after checking the metadata.

```sh
node tools/acoustic-index/build-landmarks.mjs /path/to/archive-review /tmp/jukebox-peaks.json
cmp /tmp/jukebox-peaks.json src/assets/jukebox-peaks.json
```

Credit for the archive recordings goes to Citizen DJ Project, Library of Congress, National Jukebox.

## Indexing a public playlist

An explicit playlist addition or refresh checks new entries that are missing from the built-in data. There is no background fetch at startup. The companion first tries the small MusicBrainz directory in `bridge/credit-directory.mjs`. It contains recording names, IDs, durations and release appearance counts. It contributes no acoustic measurements to the browser. A recording only becomes available to the sound search after the helper locates and checks an actual public fingerprint. Other credits go through the MusicBrainz recording search service. A service interruption leaves affected titles eligible for a retry.

The directory comes from the 2026-12-29 [MusicBrainz core database](https://musicbrainz.org/doc/MusicBrainz_Database/Download) under CC0. To refresh, select non-video recordings for the credited artists, retaining spelling variants. Join `recording.artist_credit` to `artist_credit.id` and count the rows in `track` for each `recording.id`. Write one JSON array per line, in the order `[artist_credit.name, recording.name, recording.gid, seconds, track_count, recording.comment]`. Convert the MusicBrainz length from milliseconds to seconds, keeping missing lengths null. Then run the following before rebuilding the companion.

```sh
node tools/acoustic-index/build-credits.mjs artist-songs.jsonl
node --test tests/companion.mjs tests/recordingSearch.mjs
```

The builder bounds the number of titles per credited artist to keep the companion small. It omits explicitly identified live versions, remixes and other alternate recordings. A playlist may still represent a different release. The public fingerprint page must independently pass the duration check. If the selected transfer is a different length the helper can try another submission.

## Verification

The tests cover decoding and re-encoding public measurements, alignment of independent submissions, reversed and time-shifted material, repeated overlays, a deliberately missing recurrence, silence, unrelated noise, scope changes and duplicate exclusion. The independent measurement tests exercise the index directly. They do not establish the chance of detecting an arbitrary sample in a finished mix.
