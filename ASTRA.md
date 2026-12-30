# Investigate a sample with Astra

The Site opens in [browser mode](hosted.md#investigate-in-the-browser), which runs sound analysis and Stem Fission on the visitor’s device. It uses MiniLM to choose measurements for questions. The instructions below apply to the separate GPT-6.3 Astra integration. Open Analysis options and choose **GPT-6.3 Astra · Mac** under Investigator.

Drop a song into **Sniff** and choose **Analyze**. Astra uses that song and any active references. Loading another song starts a separate analysis. When dropping several files together, put the song first and follow it with the references you want.

Open the arrow beside **Analyze** to ask Astra a question, pin specific references or set a time limit. **Search Crates** is off for each new run. Enable it to compare imported files and saved takes across this browser’s crates and attach measured matches. **Search credits** starts on and can use the track title. Remove private details first. The browser remembers the credit and time settings.

Paste up to 16 video links into **Ask Astra** and choose **Analyze with Astra**. The studio loads the submitted videos as references before comparing them with your song. It reuses a saved take with the same video and cue. Both studios use the Mac helper. A link you edit or remove before submitting triggers no import. If a link fails, Astra can continue with the available recordings.

When a song is open, use **Ask Astra** or send a Console request such as “Compare this recording” followed by the link to add a reference. A link sent alone starts a new song. When no song is open and you submit several links, the first becomes the song and the rest become references.

A source marked **Audio needed** has a citation. Choose **File → References** to attach the recording or enable **Search Crates** for this run. Only measured alignments draw paths. Review **Evidence** for the report.

Choose **File → New analysis** to clear the song, or **Start fresh with this song** in Analysis options to keep the target and reset the workspace. Save the project first to keep edits. **File → Unload recordings** can detach one or all references from **Sniff & Trace**, remove their slices from **Arrange & mix**, clear **Sampler & keys** across all banks, or do all three. Undo restores an unload. Crate files stay available. **File → References → Use in Trace** restores a recording you excluded from comparisons.

## First connection

On the ChatGPT Site, choose **Get Mac helper** if prompted. Extract the ZIP and open **Connect Sample Sniffer.command**. Keep the dialog open while the helper connects. Allow local network access if prompted. Select **Retry** after fixing sign-in or if the connection check ends before the helper starts. In the full Mac package, **Start Sample Sniffer.command** opens the local studio. Choose **Connect both** to serve the ChatGPT Site too.

The launcher checks for Node.js 22 or later and Codex. The in-app investigation requires `gpt-6.3-astra` and a ChatGPT Pro sign-in. If the connection or model is unavailable, retry or choose **Local scan**. There is no automatic model switch or API billing fallback.

If the studio MCP adapter fails to start, finish any current task and close the older launcher before opening v28. Keep the studio tab open and choose **Retry** when the new helper is ready. **Recovering** signals one attempt to reconnect after an interruption. The helper checks the latest project and target audio before continuing. If the run stops, address the message and use **Resume** when offered.

Each investigation checks audio and vision, including after reconnecting. Astra reads a random spoken code from a separate WAV and a different code from the target waveform. The app requires both before continuing. A failed check leaves the local map available. Each listening window includes WAV audio, a waveform and a spectrogram. Attached videos can also supply stills. No microphone or screen capture is needed. **Astra time limit** defaults to **No time limit**. Choose 2, 5, 10, 20, 30, 60 or 120 minutes for a bounded run. If it stops at that limit, change the setting and choose **Resume**. Keep the browser tab and helper open. Individual tool requests, loss of connection, the 96-call studio budget and provider usage limits still apply.

## Trace several sources

Add references with **File → References** or drop the song first and all candidate recordings after it. The studio accepts up to 128 references within the 60-minute project limit. Use **Search Crates** for this investigation only if you want additional saved takes checked.

In **Trace**, choose the layer count to jump to the longest section with the most simultaneous sources. The layer button below the map cycles through those recordings. Each recording has its own source clock. Two uses of one recording count as two passages. Only different recordings contribute to the layer count. The mapped duration counts each moment of the song once.

**Checked at** goes to the representative excerpt for a source. The note describes that excerpt, even if you selected another appearance of the same recording. Compare the audio yourself with **A / B**. In a dense mix, pauses and masking can split an edit into several measured intervals or leave it undetected. A credit with missing audio stays separate.

**File → Export passage map** includes the overlapping intervals and their row numbers, listening notes and the report for the current map. Keep this JSON alongside your project if you want to revisit Astra’s interpretation.

## Research possible originals

Codex can search public credits, liner notes, interviews, discographies and YouTube pages. It can follow alternative releases across genres and eras, try original-language spellings, and look for less prominent samples. Remove private details from titles before starting.

Paste one YouTube video link in **Sniff** and choose **Trace**, or send the link by itself in **Console**. Astra starts a new investigation, even when a previous song is open. Save unsaved edits if you want to keep them. **Add** loads the song without starting a search.

**File → Source folder** lets you connect a folder or select files for this tab. **Search folder by sound** checks the actual audio, including tracks with missing or incorrect names. Studio compares recordings locally before attaching any matches. Astra receives the names and listening excerpts of active references. The folder listing stays on this device. **Search Crates** is a separate choice for each investigation.

Use **Scan now on this device** in the folder window for a local comparison. It works without a model or an online catalog. Scan again after adding recordings. Studio can reuse previous misses when the song, cuts and decoded source samples are unchanged in this tab. A tab-only folder selection needs to be picked again to include new files.

For linked songs, **Search credits** and **Find original recordings** start on. For a local file, enable **Search credits** and choose **Find original recordings this time**. Astra checks repeated audio, searches YouTube titles and compares eligible public domain or CC0 recordings from Wikimedia Commons and Internet Archive.

Even with **Search Crates** off, **Find original recordings** can check saved takes that match a current lead by name or video ID. Turn both off to skip these searches. The local and browser studios keep separate crates.

For a title in the current YouTube results, the Mac helper can use public metadata to look up a fingerprint through MusicBrainz and AcoustID. These automatic checks stay within the investigation.

**Search by sound** runs automatically in **Analyze with Astra** and **Local scan**. Open the arrow beside Analyze to run the local check. If the Mac helper is disconnected, choose Analyze and then Local scan. A song alone is enough. The browser compares its audio with fingerprints from [AcoustID](https://acoustid.org/database), the National Jukebox and any enabled contributor catalogs. It tests for speed and pitch changes, reversed audio and sounds that repeat under other layers. If a sample was sped up but pitched down, or the reverse, the independent tempo pass measures the song again at different intervals. A second pass reduces drum hits and requires timing evidence in the original mix. This comparison works offline with an empty crate. Folder and crate searches are optional.

**Stem Fission** checks for samples buried under a voice. Run **Set Up Stem Fission.command** once from the Mac helper v28 download or the local Studio folder. In **File → Sources & tools → Tools**, check that the model is ready. The second pass is on by default. The Mac handles separation for both the local studio and the ChatGPT Site. If the helper or model is unavailable, the original scan still works.

Astra can compare the original mix with a voice-reduced version or the estimated vocals at the same time. Try “Check underneath the verse at 0:42.” **Evidence → Sound** shows the second pass separately. It uses the same catalog, so its count overlaps the original scan. An estimate can contain traces of other sounds. A lead needs a direct comparison with the original mix and source audio before entering Trace.

**Evidence → Sound** shows the actual number checked and a row for each possible recording. Select a passage to hear it in your song or inspect it in Sniff. The second clock refers to the catalog transfer. A linked upload can start at a different time. **Listed release** opens an edition in MusicBrainz where available. Its date may refer to a reissue or compilation. A match can be the same recording, another mix or a common source. For a direct comparison, use **Trace** with source audio. **File → Export passage map** includes the fingerprint results and their provenance separately from verified audio links.

The **Sound peaks** check compares prominent frequencies over time. It runs locally and can pick up short passages after a speed or pitch change. **Two methods** means sound peaks and Chromaprint agree on the timing in one file. **Both fingerprints align** means separate fingerprints for the same recording point to the same passage in your song. Each keeps its own source times. Verify the lead with audio in Trace.

**Historical jazz & blues** in **File → YouTube collections** includes Chromaprint and sound peaks for 191 full-length public-domain recordings made before 1923. These [National Jukebox](https://data.labs.loc.gov/jukebox/) recordings come from the Library of Congress [Citizen DJ](https://citizen-dj.labs.loc.gov/public-domain-2022/) collection. Their fingerprints work offline and count separately from playlist coverage.

With **Find original recordings** on, Astra can retrieve an eligible transfer after a fingerprint match. Studio checks the file size and SHA-256 of each archive transfer, then compares its waveform across the entire song before attaching a reference. This can reveal additional cuts of the same performance, including short or reversed uses. After **Local scan**, open **Evidence → Sound → Verify audio** to run that check yourself. The transfer needs an internet connection. Select a **Trace** count to review the matched passages. Unavailable and unmatched transfers stay out of Trace.

Open **Evidence → Sound → Quieter layers** to see what Studio found underneath one or more overlapping recordings. Studio measures how the recording lines up with the song, reduces it in a temporary copy on this device and compares what remains with the enabled fingerprints. **Foreground reduced** marks a lead found this way. Compare **Mix** and **Underneath** to hear the difference. The estimate can leave echoes or go quiet when the timing is uncertain. The player and exported mix keep the original sound. With **Find original recordings** on, Astra checks any additional eligible archive recordings against the original song. After a local scan, **Verify audio** includes this check too.

With a song loaded, open **File → Sources & tools → This song**. **Leads** are possible fingerprint matches. **Matched sources** have measured audio alignments in Trace. Select a catalog with leads, open a recording and choose **Evidence** to jump to its first cue. **AcoustID** shows how much of each recording is indexed.

Browse 52,748 **MusicBrainz** credits offline by artist or title. With Mac helper v28 connected, filter by **Available for lookup**, open a recording and choose **Find fingerprint**. The helper sends its public recording ID to AcoustID. If it finds a new fingerprint and a song is loaded, choose **Check song** to compare them locally.

Use **YouTube** to filter a channel or playlist by sound coverage. **National Jukebox** lists full historical transfers. To compare another recording, search **Wikimedia Commons** or **Internet Archive**, open a result and choose **Add reference**. The row shows the comparison result. A match lists both cue times and opens in **Trace**. **Unload** lets you remove the reference without deleting anything from Crates.

**On this device** manages references and the source folder. **Tools** shows installed versions, the analysis time limit and, with a song loaded, **Monitor audio**.

Ask Astra to “Check under the horns at 0:42 and export the selection map” or “Check the gaps for repeated phrases.” Astra can compare stereo channels, repeats and quieter layers. **Monitor audio** plays the excerpts Astra hears. **Local scan** keeps analysis on this device.

With **Find original recordings** and public research enabled, ask “Look for a fingerprint for this title and test it against the song.” Astra reuses completed comparisons, checks new fingerprints locally and verifies the waveform before automatically adding an archive recording. JSON map downloads require a request and contain no audio.

**File → YouTube collections** shows coverage for [Soulhawk](https://www.youtube.com/@Soulhawk/playlists) and [Lost 45’s Classics](https://www.youtube.com/playlist?list=PLc4b1iRQZV4iSMGC5ZdjSU8lesNA1XfWf). **By sound** filters to entries with a fingerprint to check. **Different length** shows the subset with a related recording that runs a different length. A single, an album cut and a live performance can share a name. Studio keeps the time on the catalog recording and omits video time links for that subset. **Title only** entries remain searchable as text. Artist, title and duration help associate an upload with a recording. The detector never sees those labels or the playlist videos. It scans the entire target. Many catalog fingerprints cover only about the first two minutes of the source. Very short chops, buried sounds and sections outside that coverage can be missed.

Paste a public playlist or channel in Sniff and choose **Index**, or send the link by itself in Console. When you add or **Refresh** a collection, Studio reuses available fingerprints and automatically checks new entries. **Astra** beside a collection includes it in sound and title searches. To continue after stopping or check other titles, filter by playlist, artist or video link and choose **Find fingerprints**. Mac helper v28 first checks a local directory of MusicBrainz recording IDs. For other names it searches MusicBrainz online. Only public names and IDs are used to look up AcoustID fingerprints. If MusicBrainz is busy, the queue can keep checking recordings with known IDs. Deferred entries remain eligible for another search. Checks run one at a time, so large lists can take hours. Keep the tab open. **Stop lookup** preserves completed checks in this browser. Unmatched entries can be checked again after 14 days. You can check new fingerprints as they arrive.

When a voice changes over a repeating phrase, the sound search compares the frequencies shared across several repeats. **Shared across repeats** means a passage found that way also has timing evidence in the unmodified mix. Use **Play song** to hear the full mix at that time. Studio checks for small speed changes in both directions, including when the only appearance of a record plays backward.

**Evidence → Repeats** lets you play both occurrences of each phrase. Choose **With gaps** to review stretches with no direct match or independent fingerprint lead. Amber shows these stretches on the song clock. Studio offers gaps of a quarter second or longer for playback and keeps smaller timing differences in the passage map. Choose **Inspect** to focus on up to four seconds in Sniff. A repeat can be part of the performance. A sound that overlaps the phrase may come from another layer.

For a stereo file with distinct channels, the local search also checks left, right and the difference between them. A vocal at the same level in both channels can cancel in the difference, revealing a quieter sound panned to one side. In **Evidence → Sound**, compare **Mix** with **Left**, **Right** or **L − R** at the same time in your song. The L − R preview can boost a quiet channel difference. This affects only the preview. Astra can request a short pair of clips from the mix and the selected channel or difference. A sample mixed equally into both channels can cancel too, so Studio still checks the original mix. A saved mono project only has the mix. Reopen the stereo file to check its channels.

Astra and Local scan also check short repeats in isolation when their speeds agree. Both occurrences must line up with the same part of a source for this check to add a lead. This can help when the sounds surrounding a cut vary from one repeat to the next.

When Astra opens a passage of the song after the first scan, Studio checks those samples against the enabled local catalog again. **Evidence → Sound** lists the selections and the number of fingerprints checked. A new passage can join the fingerprint leads in Trace. The checked interval uses the original mix even when Astra listens through a band filter. Listening to a passage twice checks it once.

In **Sniff**, set **Start** and **Length** around a distinctive phrase and choose **••• → Search selection by sound**. You can also use **Search by sound** on a selected passage in **Evidence → Repeats**. This checks only those samples of the original song against the enabled catalog on your device. Try two to four seconds when possible. For a gap shorter than half a second, **Play** auditions the exact gap and **Search full phrase** checks its containing repeat. The times appear below the button. **Export selection map** saves the leads on the original song clock without changing the full scan.

**Update this song** appears in Collections and Evidence → Sound when the catalog changes after a scan. Check new fingerprints or update results to remove disabled records. Studio reuses unchanged comparisons. When files with sound peaks change, Studio rechecks those recordings together to catch overlapping samples. This local action preserves the existing notes, references and public research. It runs without a new Astra session or folder scan. You can stop before the updated results replace the earlier ones. The comparison cache lasts only in this tab.

**About sound search & catalogs** includes import and export controls. The built-in fingerprint data and exported lookup data are available under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). Credits link to [MusicBrainz](https://musicbrainz.org/doc/Canonical_MusicBrainz_data) or a label submitted to [AcoustID](https://data.acoustid.org/). Contributor credits can be incomplete or mistaken. You can transfer a catalog to another browser without transferring audio.

**Evidence → Repeats** shows matching sections in the song. Listen to either time or choose **Inspect** to check the passage in Sniff. An overlap means another source has timing there and may be a different layer. **File → Export passage map** keeps the repeat pairs and links even if no source is confirmed. Save the project to keep the song, attached audio and research video IDs.

**Trace** shows measured passages. Times marked **Approx.** use changes in separate frequency bands near a waveform match. The exported passage map labels these measurements `spectral`, with polarity 0 for unknown. **Evidence** keeps the listening notes and citations. A public credit or a YouTube page by itself cannot supply source timing. If a protected recording is missing, add a copy from your library.

The separate manual catalog setting is available under **Audio access & Mac helper** when automatic lookup is off. Saved takes use their own clock when `youtube.offset` is null.

**Monitor audio** plays the excerpts and A/B comparisons being checked. Toggle it in Sniff’s **•••** menu or the activity panel. It uses no microphone and leaves the analysis and exported mix unchanged.

## Search an archive by sound

In **File → Sources & tools → Recording coverage**, **Full file** counts whole recordings measured by a contributor. The bundled playlists start with 0 full files, 18 near-length fingerprints, 1,129 partial fingerprints and 317 titles without audio measurements. A playlist association can point to another edit. **This song** shows how many fingerprints Astra actually checked.

Ask “How many Soulhawk titles have only partial fingerprints?” or “Export a recording request for Soulhawk entries missing full files. Save the Archive tool.” Astra requests each named download in your browser. You choose whether to share it. No audio goes into the request.

Use the [offline Archive tool or command-line builder](README.md#extend-playlist-coverage) on the computer with the full recordings. Choose **Add catalog** for the returned fingerprints, or put the catalog files in `~/.config/sample-sniffer/catalogs/`. Mac helper v28 checks the folder before each Astra investigation. **Local scan** also checks it in the Mac studio and on the ChatGPT Site once connected to that helper. When you open Studio as an offline file, use **Add catalog**. For an existing scan, choose **Sync Mac**, then run the check under **Update this song**.

Both tools measure Chromaprint and sound peaks across the full file. Older Chromaprint catalogs still work. Ask Astra “Which passages did both methods find?” Check **Evidence → Sound** on the contributor’s file clock and verify the lead in Trace.

## Trace a sample across recordings

**Trace → Map** aligns every measured passage with a single target timeline. Choose **Focus** for a close-up, use **− / +** to zoom and drag the overview to pan. **Full map** (0) restores all sources and the whole song. Select a layered passage again to cycle through its occurrences. **List** shows every start and end. **File → Export passage map** saves timings, credits, coverage and gaps as JSON without audio.

A match measures alignment between the loaded recordings. It cannot establish a recording credit. Effects, alternate masters, very short samples and buried layers can hide passages. The coverage total counts overlapping intervals once. Layered time counts simultaneous recordings. When a follow-up comparison finds an extra passage, **Save project** keeps its test coordinates. Reopening the project rechecks them against the audio.

## Check a passage

With recordings loaded, select a passage in **Sniff** and choose **Match selection**. The following checks apply to the in-app investigation.

1. Inspect the target with `investigate_window`, verify both media channels with `confirm_media`, then read every page of `trace_sources`. Listen to each pair in `sourceChecks` and send one note per row with `review_sources` before moving to `nextOffset`. Each batch contains up to four new sources. Continue until the current map is complete.
2. Compare possible originals with `rank_candidates`. Pass the selected start and duration in seconds, such as `{"start":1.5,"duration":0.5}`.
3. Check the best match in both directions. Reuse its `asset`, `sourceStart` and `rate` with `reverse` set to `true`, then `false`. Compare signed correlation and listen to each cut in context.
4. Check another occurrence, then inspect the rebuilt passage before accepting a change. Keep source times, listening observations and supporting public credits in **Evidence**.

## Read the results

The search compares spectral peaks and loudness changes, then measures signed waveform correlation after rendering likely cuts. The result also includes the rendered spectrum and the level of the audio left over after subtracting the gain-adjusted candidate. An identical copy of the entire target receives a score of zero even if it has a different name. The search tests a finite set of speeds and pitch shifts. You can test other values explicitly. A result may miss a heavily processed sample or merge several cuts. Short tones, repeated hits and similar recordings can tie. A similarity score is a comparison metric. It cannot prove authorship or licensing.

If a strong match may mask another sample, repeat the same `rank_candidates` query with `subtractAsset` set to the first reference ID. Leave `asset` out to compare all remaining references, or choose a different recording. The tool returns the first alignment in `subtracted` and ranks the other recordings against the remaining sound without altering your mix. Check a second occurrence because subtraction errors can resemble a quiet layer.

A **web lead** points to a possible source. A **published credit** names a source in documentation. An **audio match** describes the recordings compared. Follow the cited links and listen for yourself. You can turn off candidate recording searches before starting each investigation.

See [local setup and troubleshooting](AGENT.md), [hosted permissions and tools](hosted.md), [Codex models](https://developers.openai.com/codex/models) and [Codex sign-in](https://developers.openai.com/codex/auth).

## Program the rack in the studio

Use **Ask Astra** for an optional direction of up to 1,200 characters. The default is analysis only. Edits to the arrangement or rack require a specific request.

The local `program_rack` tool reads the active bank via `inspect_studio.rackProgram`. It can assign a 25 ms to 12 second cut from the target or a loaded reference, change pad tuning, speed, gain and direction, choose an 808 or 909 kit, and set drum hits, pad hits and synth notes. A drum or pad velocity of zero removes a hit. Synth notes use MIDI 24–96 and switch on or off. The tool can also adjust channel level, pan, filter, drive, compression, delay and reverb, including individual automation steps.

The tool uses zero-based indexes for pads, drum voices and steps. Each batch has up to 64 operations and creates one undo step. A bad source range, invalid control value or stale revision rejects the batch. Listen, inspect the active bank and use **Undo** to revert it. This tool works through the direct Codex connection in either studio.
