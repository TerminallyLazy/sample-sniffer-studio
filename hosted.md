# Analyze from the browser studio

## What visitors need

| Feature | Requirement |
| --- | --- |
| Sampler, arrangement, Trace with supplied references, exports and local fingerprint search | A compatible browser. Each visitor supplies their own files and sees their own browser storage. |
| Browser investigator, analysis questions and automatic separation | A modern desktop browser with WebAssembly SIMD. Hardware WebGPU recommended. |
| GPT-6.3 Astra through local Codex | Mac helper running on the visitor’s Mac, local network permission, Node.js 22.13 or newer, Codex and their own ChatGPT Pro sign-in with Astra access. |
| Live ChatGPT review | Sample Sniffer plugin on the same signed-in account. Anyone who can open the studio can copy a report instead. |
| Direct YouTube imports | The Mac helper, yt-dlp with EJS, Deno and FFmpeg. Some videos are unavailable. |
| Installed VST3 effects | The full local studio and a configured plug-in host. |

Changing the Site audience changes who can open it. The helper always connects to this browser’s own computer. Publishing does not give visitors the owner’s account, files, models or Mac. Review sessions require sign-in.

## Investigate in the browser

Open **Sniff** and drop a song. The Site defaults to **This browser**. Use the arrow beside **Analyze** to ask a question, select references or change settings, then choose **Investigate**. No installer, API key or personal helper connection is required. **Search Crates** is off at the start of each run.

Try “What plays under the voice at 0:42? Is anything reversed?” MiniLM ranks the requested measurements. Studio checks the original mix and, when enabled, two Stem Fission estimates. It follows all pages of the source map, examines the requested passages and reports measured evidence. The report distinguishes confirmed timing from unverified fingerprint leads. For a short region, give a timestamp or select the region and ask about “this selection.”

**Check public archives** checks eligible Library of Congress audio and searches Wikimedia Commons and Internet Archive using public recording names from built-in fingerprint hits. The browser compares available public-domain or CC0 candidates by sound. Turn this setting off to avoid those requests. The browser investigator keeps your song, file names and question on the device. Only the selected public MusicBrainz recording ID goes to the Site for **Find fingerprint**. Network errors leave the built-in catalog available.

**File → Sources & tools → Tools** shows model storage and offers **Source code** and **Clear**. The first question loads about 25 MB of MiniLM weights. Stem Fission loads about 505 MB once, subject to browser storage limits. The studio checks the model files when reading them. Hardware WebGPU works best. CPU separation can take hours. Use **Mix only** to skip it for this scan or turn off **Stem Fission** for future runs. Mix-only fingerprint searches require neither model.

Browser investigations run measured audio tools. GPT-6.3 Astra is a separate optional engine with its own sign-in and access requirements. To discuss results in ChatGPT, open **Evidence → ChatGPT review → Copy report**. You can review the text before pasting it into a chat. Live review requires the plugin on the same signed-in account.

## Stem Fission

After a whole-song fingerprint scan, Studio automatically searches two more versions of the song, one with vocals reduced and one with the estimated vocals alone. It keeps the original hits and checks for additional sources even where another recording is already audible. **Evidence → Sound** shows which leads came from separation. Use **Mix** and **Backing** or **Vocals** to compare a passage. A separated estimate can contain artifacts. Only direct source comparisons against the original song enter Trace.

For the browser runtime, see [Browser tools](tools/browser-stems/README.md). The following instructions apply to the optional native setup.

1. On an Apple silicon Mac with macOS 14 or later and Python 3.12 or 3.13, open **Set Up Stem Fission.command** once. It comes with the [Mac helper](https://sample-sniffer-studio.terminallylazy.chatgpt.site/Connect-Sample-Sniffer.zip) and the full project. Allow about 3 GB for the Python environment and model.
2. Open **Connect Sample Sniffer.command** for the Site or **Start Sample Sniffer.command** for the local studio. The two use one installation in `~/.config/sample-sniffer/stem-fission/`. With the current helper already running, start a new scan.
3. Check **File → Sources & tools → Tools → Stem Fission**. The setting starts on and applies to future Astra investigations and local scans. Turn it off for a faster mix-only search.

The model runs on your Mac. Studio sends mono audio to the loopback helper in overlapping sections and keeps the latest estimate in tab memory. For **Local scan**, the separation and fingerprint comparison stay on your device. In an Astra investigation, the agent can request pairs of short excerpts to compare each estimate with the mix. The original recording and estimates never ship inside a passage map.

If a model is unavailable the original scan remains available. A model failure is shown separately. Repeated passes use the same enabled fingerprints, so they do not increase catalog coverage. A selected-window search still tests the original song.

## Trace a single link with Astra

Select **GPT-6.3 Astra · Mac** under Investigator for the helper workflow below. In browser mode, open a saved take or choose a file to supply audio for a YouTube link.

Paste one YouTube video link in **Sniff** and choose **Trace**, or send the link by itself in **Console**. Astra starts a new investigation, even when a previous song is open. Save unsaved edits if you want to keep them. **Add** loads the song without starting a search.

**File → Source folder** lets you connect a folder or select files for this tab. **Search folder by sound** checks the actual audio, including tracks with missing or incorrect names. Studio compares recordings locally before attaching any matches. Astra receives the names and listening excerpts of active references. The folder listing stays on this device. **Search Crates** is a separate choice for each investigation.

Use **Scan now on this device** in the folder window for a local comparison. It works without a model or an online catalog. Scan again after adding recordings. Studio can reuse previous misses when the song, cuts and decoded source samples are unchanged in this tab. A tab-only folder selection needs to be picked again to include new files.

For linked songs, **Search credits** and **Find original recordings** start on. For a local file, enable **Search credits** and choose **Find original recordings this time**. Astra checks repeated audio, searches YouTube titles and compares eligible public domain or CC0 recordings from Wikimedia Commons and Internet Archive.

Even with **Search Crates** off, **Find original recordings** can check saved takes that match a current lead by name or video ID. Turn both off to skip these searches. The local and browser studios keep separate crates.

For a title in the current YouTube results, the Mac helper can use public metadata to look up a fingerprint through MusicBrainz and AcoustID. These automatic checks stay within the investigation.

**Search by sound** runs automatically in **Investigate**, **Analyze with Astra** and **Local scan**. Open the arrow beside Analyze to run the local check. A song alone is enough. The browser compares its audio with fingerprints from [AcoustID](https://acoustid.org/database), the National Jukebox and any enabled contributor catalogs. It tests for speed and pitch changes, reversed audio and sounds that repeat under other layers. If a sample was sped up but pitched down, or the reverse, the independent tempo pass measures the song again at different intervals. This comparison works offline with an empty crate. Folder and crate searches are optional.

**Evidence → Sound** shows the actual number checked and a row for each possible recording. Select a passage to hear it in your song or inspect it in Sniff. The second clock refers to the catalog transfer. A linked upload can start at a different time. **Listed release** opens an edition in MusicBrainz where available. Its date may refer to a reissue or compilation. A match can be the same recording, another mix or a common source. For a direct comparison, use **Trace** with source audio. **File → Export passage map** includes the fingerprint results and their provenance separately from verified audio links.

The **Sound peaks** check compares prominent frequencies over time. It runs locally and can pick up short passages after a speed or pitch change. **Two methods** means sound peaks and Chromaprint agree on the timing in one file. **Both fingerprints align** means separate fingerprints for the same recording point to the same passage in your song. Each keeps its own source times. Verify the lead with audio in Trace.

**Historical jazz & blues** in **File → YouTube collections** includes Chromaprint and sound peaks for 191 full-length public-domain recordings made before 1923. These [National Jukebox](https://data.labs.loc.gov/jukebox/) recordings come from the Library of Congress [Citizen DJ](https://citizen-dj.labs.loc.gov/public-domain-2022/) collection. Their fingerprints work offline and count separately from playlist coverage.

With **Find original recordings** on, Astra can retrieve an eligible transfer after a fingerprint match. Studio checks the file size and SHA-256 of each archive transfer, then compares its waveform across the entire song before attaching a reference. This can reveal additional cuts of the same performance, including short or reversed uses. After **Local scan**, open **Evidence → Sound → Verify audio** to run that check yourself. The transfer needs an internet connection. Select a **Trace** count to review the matched passages. Unavailable and unmatched transfers stay out of Trace.

Open **Evidence → Sound → Quieter layers** to see what Studio found underneath one or more overlapping recordings. Studio measures how the recording lines up with the song, reduces it in a temporary copy on this device and compares what remains with the enabled fingerprints. **Foreground reduced** marks a lead found this way. Compare **Mix** and **Underneath** to hear the difference. The estimate can leave echoes or go quiet when the timing is uncertain. The player and exported mix keep the original sound. With **Find original recordings** on, Astra checks any additional eligible archive recordings against the original song. After a local scan, **Verify audio** includes this check too.

With a song loaded, open **File → Sources & tools → This song**. **Leads** are possible fingerprint matches. **Matched sources** have measured audio alignments in Trace. Select a catalog with leads, open a recording and choose **Evidence** to jump to its first cue. **AcoustID** shows how much of each recording is indexed.

Browse 52,748 **MusicBrainz** credits offline by artist or title. On the Site or with Mac helper v28 connected, filter by **Available for lookup**, open a recording and choose **Find fingerprint**. The helper sends its public recording ID to AcoustID. If it finds a new fingerprint and a song is loaded, choose **Check song** to compare them locally.

Use **YouTube** to filter a channel or playlist by sound coverage. **National Jukebox** lists full historical transfers. To compare another recording, search **Wikimedia Commons** or **Internet Archive**, open a result and choose **Add reference**. The row shows the comparison result. A match lists both cue times and opens in **Trace**. **Unload** lets you remove the reference without deleting anything from Crates.

**On this device** manages references and the source folder. **Tools** shows installed versions, the analysis time limit and, with a song loaded, **Monitor audio**.

Ask Astra to “Check under the horns at 0:42 and export the selection map” or “Check the gaps for repeated phrases.” Astra can compare stereo channels, repeats and quieter layers. **Monitor audio** plays the excerpts Astra hears. **Local scan** keeps analysis on this device.

With **Find original recordings** and public research enabled, ask “Look for a fingerprint for this title and test it against the song.” Astra reuses completed comparisons, checks new fingerprints locally and verifies the waveform before automatically adding an archive recording. JSON map downloads require a request and contain no audio.

**File → YouTube collections** shows coverage for [Soulhawk](https://www.youtube.com/@Soulhawk/playlists) and [Lost 45’s Classics](https://www.youtube.com/playlist?list=PLc4b1iRQZV4iSMGC5ZdjSU8lesNA1XfWf). **By sound** filters to entries linked to catalog fingerprints. **Different length** shows uploads that may use another edit. For these, Studio omits video time links and shows the time in the catalog recording. **Title only** entries remain searchable as text. Artist, title and duration help associate an upload with a recording. The detector never sees those labels or the playlist videos. It scans the entire target. Many catalog fingerprints cover only about the first two minutes of the source. Very short chops, buried sounds and sections outside that coverage can be missed.

Paste a public playlist or channel in Sniff and choose **Index**, or send the link by itself in Console. When you add or **Refresh** a collection, Studio reuses available fingerprints and automatically checks new entries. **Astra** beside a collection includes it in sound and title searches. To continue after stopping or check other titles, filter by playlist, artist or video link and choose **Find fingerprints**. Mac helper v28 first checks a local directory of MusicBrainz recording IDs. For other names it searches MusicBrainz online. Only public names and IDs are used to look up AcoustID fingerprints. If MusicBrainz is busy, the queue can keep checking recordings with known IDs. Deferred entries remain eligible for another search. Checks run one at a time, so large lists can take hours. Keep the tab open. **Stop lookup** preserves completed checks in this browser. Unmatched entries can be checked again after 14 days. You can check new fingerprints as they arrive.

**Evidence → Repeats** lets you play both occurrences of each phrase. Choose **With gaps** to review stretches with no direct match or independent fingerprint lead. Amber shows these stretches on the song clock. Studio offers gaps of a quarter second or longer for playback and keeps smaller timing differences in the passage map. Choose **Inspect** to focus on up to four seconds in Sniff. A repeat can be part of the performance. A sound that overlaps the phrase may come from another layer.

Astra and Local scan also check short repeats in isolation when their speeds agree. Both occurrences must line up with the same part of a source for this check to add a lead. This can help when the sounds surrounding a cut vary from one repeat to the next.

When Astra opens a passage of the song after the first scan, Studio checks those samples against the enabled local catalog again. **Evidence → Sound** lists the selections and the number of fingerprints checked. A new passage can join the fingerprint leads in Trace. The checked interval uses the original mix even when Astra listens through a band filter. Listening to a passage twice checks it once.

In **Sniff**, set **Start** and **Length** around a distinctive phrase and choose **••• → Search selection by sound**. You can also use **Search by sound** on a selected passage in **Evidence → Repeats**. This checks only those samples of the original song against the enabled catalog on your device. Try two to four seconds when possible. **Export selection map** saves the leads on the original song clock without changing the full scan.

**Update this song** appears in Collections and Evidence → Sound when the catalog changes after a scan. Check new fingerprints or update results to remove disabled records. Studio reuses unchanged comparisons. When files with sound peaks change, Studio rechecks those recordings together to catch overlapping samples. This local action preserves the existing notes, references and public research. It runs without a new Astra session or folder scan. You can stop before the updated results replace the earlier ones. The comparison cache lasts only in this tab.

**About sound search & catalogs** includes import and export controls. The built-in fingerprint data and exported lookup data are available under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). Credits link to [MusicBrainz](https://musicbrainz.org/doc/Canonical_MusicBrainz_data) or a label submitted to [AcoustID](https://data.acoustid.org/). Contributor credits can be incomplete or mistaken. You can transfer a catalog to another browser without transferring audio.

**Evidence → Repeats** shows matching sections in the song. Listen to either time or choose **Inspect** to check the passage in Sniff. An overlap means another source has timing there and may be a different layer. **File → Export passage map** keeps the repeat pairs and links even if no source is confirmed. Save the project to keep the song, attached audio and research video IDs.

**Trace** shows measured passages. Times marked **Approx.** use changes in separate frequency bands near a waveform match. The exported passage map labels these measurements `spectral`, with polarity 0 for unknown. **Evidence** keeps the listening notes and citations. A public credit or a YouTube page by itself cannot supply source timing. If a protected recording is missing, add a copy from your library.

## Share a catalog with the browser studio

Open **File → Sources & tools → Recording coverage**. The two bundled collections start with 1,464 unique videos. Of these, 18 link to near-length fingerprints, 1,129 to partial fingerprints and 317 have only titles. No contributor full files are included. These counts describe the catalog. See **This song** for actual comparisons.

Filter to **Missing full files** and choose **Save request** for all matching pages. **Save Archive tool** provides an offline HTML file. On the computer holding the recordings, open the request in that tool, assign the files, then choose **Measure** and **Save catalog**. For larger batches choose **Command-line tool** to download the [builder](tools/transfer-catalog/README.md). Both tools measure Chromaprint and sound peaks. Older Chromaprint catalogs still work. Share only the catalog JSON files.

Choose **Add catalog** in the browser studio. To use the same files in both studios, place them in `~/.config/sample-sniffer/catalogs/` and choose **Sync Mac**. Mac helper v28 checks the folder before each Astra investigation. **Local scan** also checks it in the Mac studio and on the ChatGPT Site once connected to that helper. When you open Studio as an offline file, use **Add catalog**. Each browser keeps its own catalog copy. For an existing scan, run the check under **Update this song**. See [coverage and version checks](README.md#extend-playlist-coverage).

## Run Astra in Sample Sniffer

Open Analysis options and choose **GPT-6.3 Astra · Mac** under Investigator.

1. Drop a song into **Sniff** and choose **Analyze**. Astra uses that song and any active references. Loading another song starts a separate analysis. When dropping several files together, put the song first and follow it with the references you want.
2. Open the arrow beside **Analyze** to ask Astra a question, pin specific references or set a time limit. **Search Crates** is off for each new run. Enable it to compare imported files and saved takes across this browser’s crates and attach measured matches. **Search credits** starts on and can use the track title. Remove private details first. The browser remembers the credit and time settings.
3. A source marked **Audio needed** has a citation. Choose **File → References** to attach the recording or enable **Search Crates** for this run. Only measured alignments draw paths. Review **Evidence** for the report.
4. **Following** shows the active tool by default. Click it to pause screen changes. Choose **Follow** to rejoin. **Monitor audio** controls auditions separately. Click the run status for **Activity**, then choose a recording to compare with the target in **Trace**. **Stop** ends access. When the run finishes, open **Evidence** for the report.

Paste up to 16 video links into **Ask Astra** and choose **Analyze with Astra**. The studio loads the submitted videos as references before comparing them with your song. It reuses a saved take with the same video and cue. Both studios use the Mac helper. A link you edit or remove before submitting triggers no import. If a link fails, Astra can continue with the available recordings.

Mac helper v28 supports multi-source listening in the browser studio. Astra checks a pair of excerpts for every matched recording. **Trace** groups simultaneous sources and shows the listening note for the selected recording. Choose the layer count to visit the busiest overlap, then **Checked at** to revisit the excerpt behind a note. The passage export includes the current notes, report and measured intervals without audio.

When a song is open, use **Ask Astra** or send a Console request such as “Compare this recording” followed by the link to add a reference. A link sent alone starts a new song. When no song is open and you submit several links, the first becomes the song and the rest become references.

Choose **File → New analysis** to clear the song, or **Start fresh with this song** in Analysis options to keep the target and reset the workspace. Save the project first to keep edits. **File → Unload recordings** can detach one or all references from **Sniff & Trace**, remove their slices from **Arrange & mix**, clear **Sampler & keys** across all banks, or do all three. Undo restores an unload. Crate files stay available. **File → References → Use in Trace** restores a recording you excluded from comparisons.

**Monitor audio** plays the excerpts and A/B comparisons being checked. Toggle it in Sniff’s **•••** menu or the activity panel. It uses no microphone and leaves the analysis and exported mix unchanged.

## First connection on a Mac

If the studio shows **Connect Codex on this Mac**, select **Get Mac helper**. Extract the ZIP and open **Connect Sample Sniffer.command**. Keep its window and the studio tab open. If you use the full Mac studio, you can choose **Connect both** in **Start Sample Sniffer.command** instead. One launcher handles one active investigation at a time. The hosted and local studios keep separate crates.

The launcher needs Node.js 22 or later and a Codex client signed in to ChatGPT Pro. It can open the Node.js download page and offer to install Codex through npm. After installing Node, reopen the launcher. Choose **Sign in** if an account check is needed. No API key is required.

Allow local network access for this site if prompted. When the helper is offline, the site checks for it for three minutes after you choose **Get Mac helper**. It resumes the selected investigation when the connection is ready. If setup takes longer or you just restored sign-in, choose **Retry**. If you changed the track, references or edits, start again from **Analyze**. **Use local results** returns to the browser’s analysis.

If the helper says **Ready** but Codex cannot start the studio MCP adapter, choose **Get Mac helper** to download v28. Keep this tab open. Finish any active investigation, close the old launcher, unzip the new download and run **Connect Sample Sniffer.command**. Check for **v28** in the launcher window. When it says **Ready**, choose **Retry** in the studio.

**Recovering** means the helper is trying to continue the same run. If it stops, follow the status message and choose **Resume** when available.

## What the direct connection shares

The ChatGPT Site connects to the Mac helper through a browser request restricted to the Sample Sniffer origin. Codex can inspect the loaded timeline, recording titles, timing, linked video IDs and musical analysis. It can request up to 12 seconds of audio and four timestamped stills per window. Several requests can cover the whole recording. Media capabilities vary by client and model. Public search may use track details. Remove private information from titles first.

The in-app investigation requires `gpt-6.3-astra` and a ChatGPT Pro sign-in. If the connection or model is unavailable, retry or choose **Local scan**. There is no automatic model switch or API billing fallback. **Analysis time limit** defaults to **No time limit**. Choose 2, 5, 10, 20, 30, 60 or 120 minutes for a bounded run. If it stops at that limit, change the setting and choose **Resume**. Keep the browser tab and helper open. Individual tool requests, loss of connection, the 96-call studio budget and provider usage limits still apply. The browser keeps up to 100 evidence notes per recording when storage is available. **Clear this track’s notes** removes them.

Each investigation checks audio and vision, including after reconnecting. Astra reads a random spoken code from a separate WAV and a different code from the target waveform. The app requires both before continuing. A failed check leaves the local map available. Each listening window includes WAV audio, a waveform and a spectrogram. Attached videos can also supply stills. No microphone or screen capture is needed.

**Trace → Map** and **Trace → Edit** connect every matched recording to one target. Follow a color across both waveforms. Gray areas have no measured match. Select a recording’s name to isolate it, or choose **+1 layer** at an overlap to compare the other source. **List** shows every time range. Use **Focus** to enlarge both ends of a passage and **Full map** to see the entire song again. **File → Export passage map** saves timings, coverage, gaps and credits as JSON. Manual edits are listed separately.

## Opt-in live ChatGPT review

For a new browser scan, choose **Investigator → Astra in ChatGPT** and **Analyze for ChatGPT**. When the analysis finishes, you decide what to send. For a project already open, choose **File → ChatGPT review**. Use **Share manually** to copy the report or attach the local A/B file. For each matched source, the file pairs the mix with a forward excerpt of the source. The guide includes the WAV and project times.

For a live review, enable Sample Sniffer in ChatGPT if available and sign in to the Site using that account. Choose Astra in ChatGPT if your account offers it. This opens a separate conversation. Neither a Site visit nor a sign-in runs a model. You can also reach the review from **Evidence → ChatGPT review** or **Console → Review options**. Expand **Live ChatGPT review**, check what will be shared and choose **Start live review**. Open ChatGPT with Sample Sniffer enabled and ask it to trace the open project. On the same account, the directory plugin can locate a single live review. To select among several sessions or include your original question, copy the request and paste it there. Keep the studio tab open. End the session to delete shared excerpts. The code grants access only to the same account for up to 30 minutes. Disconnects can leave expired objects until the next access. A Site link alone does not give visitors the plugin.

Review shares the timeline, recording labels, previews, measured timing and fingerprint leads. `inspect_session` returns a snapshot in `investigation.sound` with up to 64 passages and 64 leads per page. Follow `nextOffset`. A negative speed indicates a reversed passage. `truncated` means at least one list exceeded 4,096 entries. For available Stem Fission estimates, use `request_window` on the target with `layer` set to `vocals` or `instrumental`, then `collect_window`. Request original audio separately to verify the estimate. Live controls and proposed edits remain subject to the existing review rules.

Use `trace_sources` with offset 0, then `collect_window` until the response is ready. Each page can contain up to four new source pairs with the mix first. After listening, use `review_sources` with that request ID and map revision for all rows in the batch, then collect the new request. Use `mapReview.nextOffset` and the same revision for the next page. Recheck the map after changes. Report incomplete scans and distinguish timing measurements from listening judgments.

The directory plugin uses OAuth with PKCE on `/plugin/mcp`. The client has no shared secret. Approval lasts up to seven days. Use [Plugin connections](https://sample-sniffer-studio.terminallylazy.chatgpt.site/plugin/connections) to disconnect. End an open session in the studio to remove its excerpts. The original Sites-managed connection at `/mcp` has its own installation and sign-in.

## Host the source

Run `npm ci` before building. To build a Worker, put your own Sites project ID in `.openai/hosting.json` alongside `"r2": "BUCKET"` and `"capabilities": ["mcp"]`. Use `npm run build:host` and `node scripts/validate-artifact.mjs`. Upload `.openai/hosting.json` and `dist/server/index.js` with those paths in the archive. Generate the optional weight shards and manifests before building as described in [browser tools](tools/browser-stems/README.md). Place each file in `dist/models/<sha256>` at `models/q8/<sha256>` in the Site’s `BUCKET`. Check that `GET /models/<sha256>` returns the expected size and digest. A local build needs no Sites credentials.

The signed-in identity comes from the Sites gateway. Self-hosters must use a trusted identity layer that strips caller-provided identity headers and sets the authenticated identity. Replace the Site origin and OAuth registration for your own deployment. Keep sign-in restricted to that deployment. A static mirror supports local analysis only.

### Directory review

The ordinary studio uses the visitor’s ChatGPT identity. The optional Tide Pool demo uses separate, temporary identities. It is disabled unless the host sets `SNIFFER_DEMO_DIGEST`. For your own deployment, generate a random 32-byte demo password and encode it as unpadded base64url. Use a dedicated lowercase username. Set the secret to the lowercase SHA-256 digest of the UTF-8 string `sample-sniffer/plugin/v1/example-login/`, the username, a newline and the encoded password, in that order. Never reuse an account password or commit the credential. Provide demo access only in the submission portal’s reviewer fields.

Each login opens just the example project for two hours. It has separate media storage, no microphone or screen capture, and no access to ordinary reviews. End the demo to close access and delete the shared example. Rotating the digest or removing it on a subsequent deployment invalidates outstanding demo sessions.

## Optional external MCP review

This separate workflow is for a client already configured to use the ChatGPT Site’s MCP tools. An external review does not launch Codex. It uses a private review code and a separate thirty-minute session. The normal **Analyze with Astra** workflow needs neither.

1. Load the arrangement or select a loop. Open **Console → Review options → External MCP access**.
2. Check **Allow playback and mixer control** if desired. Choose **Allow external review**. Protect the review code. Access requires the same signed-in site account.
3. Listen to proposed changes with **Preview**. Choose **Apply to my arrangement** to accept them as a single undo step. Changes to the arrangement or loop end live access.
4. Select **End review and delete excerpts** to revoke the review and request cleanup. Closing the tab attempts the same cleanup. An interrupted connection can leave expired objects until the next access.

A standard review shares the selected timeline, up to 24 chops, a waveform comparison and up to 1.5 seconds of target, source and reconstructed sound per chop. Console also shares the playhead, playback mode, loop, selected shared clip, trace and isolation state, windows, pad identifiers, mixer settings and the latest command receipt.

The remaining sections document the external MCP protocol. Tools marked investigation only require a compatible external investigation session. A standard review cannot use those tools. The in-app Codex connection uses its own [local adapter](AGENT.md).

## MCP tools

| Tool | Effect |
| --- | --- |
| `inspect_session` | Read the timeline and comparison image. With live control, read the latest transport snapshot, available controls and command receipt in `live`. |
| `listen_chop` | Return three WAV excerpts for a shared clip. Enabling **Listen along** in the studio also auditions these comparisons locally once the transport is free. |
| `request_window` | Investigation only. Queue a media request with `asset`, `start`, `duration` and optional `frames`, `band` or `edits`. Edits require full-band audio. |
| `discover_audio` | With online audio enabled, search the public catalogs for a title, artist or musical description. Use `collect_window` to get up to eight leads. |
| `acquire_audio` | Supply a key from this session’s search. Collect the recording ID and credit, then request a listening window. |
| `rank_candidates` | Investigation only. Queue a comparison of `start` and `duration` in the target against loaded references. Optional `asset`, `sourceStart`, `rate`, `pitch` and `reverse` constrain the search. Use `subtractAsset` to remove an independently aligned reference before testing the remaining recordings. [See a worked example](ASTRA.md). |
| `collect_window` | Investigation only. Use the request’s `id` to receive a pending status, candidate ranking or media. Allow a few seconds for the browser to respond. Collect one job before requesting another. Each job expires after 90 seconds. |
| `record_finding` | Investigation only. Send `note`, `reason`, `confidence`, optional `start` and `urls`. Choose `uncertain`, `web lead`, `audio match` or `published credit`. Web leads and published credits require HTTPS links. |
| `stage_chops` | Replace the pending edit proposal. Only the producer can apply it to the arrangement. |
| `control_studio` | Queue one command in a live session. A queued response does not guarantee execution. Check `live.last.id` and `live.last.status` with `inspect_session`. |

Every call needs the review code. `control_studio` accepts these arguments in addition to the code.

| action | target | value |
| --- | --- | --- |
| play, pause, tile | omit | omit |
| mode | target, source or rebuild | omit |
| seek | omit | target time in seconds |
| loop | omit | 0 or 1 |
| audition | shared clip ID | omit |
| pad | shared slice ID in live.pads | omit |
| focus | window ID in live.windows | omit |
| rack (investigation only) | `pads`, `keys`, `drums`, `synth`, `mixer`, `fx`, `sniff` or a sound from `live.rack` using `pad:0`–`pad:15`, `drum:0`–`drum:7` or `synth:24`–`synth:96` | omit |
| trace | `map`, `studio`, `fit`, `isolate`, `all` or `clip:<shared clip ID>` | omit |
| mix | volume, muted, low or high | 0–1 for volume, 0 or 1 for muted, −12 to +12 dB for low and high |

Allow a few seconds for delivery and acknowledgment. The browser polls about every 1.25 seconds during live control. Only one command can be pending. Commands expire after ten seconds. Busy, stale or failed commands never retry automatically. A suspended tab may need to be brought to the foreground.

## Trace the same sample through a beat

Use `inspect_session` to find the requested placements by slice and sort them by `at`. To trace the last hit, select the final placement in the loop. Send `control_studio` with `action` set to `trace` and `target` set to `clip:` followed by that placement ID. Confirm the receipt and check that `live.trace.clip` matches the ID. Then send `isolate` as the next trace target to highlight the routes for that slice. If someone changes the selection before delivery, isolation fails. Inspect the selection before continuing.

Use `all` to clear isolation, `fit` to frame the map, `studio` for the floating devices, and `map` to return. `live.trace.active` and `live.trace.isolated` report the resulting view. A clip outside the review appears as `null`. To compare what a placement sounds like, use the separate `audition` action with its bare shared clip ID. Map navigation leaves the arrangement intact.

## Testing a candidate by ear

In an investigation, `inspect_session` returns `investigation.assets` and lists which clips have short previews. Use the asset’s `asset` key when requesting media. Use offsets of 64 for long lists of clips and slices. Ask for WAVs before changing anything.

To check a possible source first, request `rank_candidates` for 0.075–4 seconds of the target and collect the result. Compare the leading and competing recordings with separate `request_window` calls at their measured times. The default audio is `full`. Select `bass`, `mid` or `high` for a frequency-filtered WAV. The spectrum describes the original full-band excerpt. These overlapping frequency ranges can contain several instruments.

For example, use this shape for `request_window` with the actual code and a loaded reference ID. The sample begins at 7.2 seconds in the reference. The proposed occurrence starts at 2.5 seconds in the target.

```json
{
  "code": "private-review-code",
  "asset": "target",
  "start": 2,
  "duration": 3,
  "edits": [
    {"op":"insert", "asset":"reference-id", "start":7.2, "end":7.7, "at":2.5, "reverse":true}
  ]
}
```

Use `collect_window` for the three WAVs and the before/after measurements. This mode accepts up to 24 edits, a target interval of 1–4 seconds and no stills. Each inserted source must be a loaded reference or a different passage from the target, with a source duration of 20 milliseconds to 12 seconds. To change an existing placement, use its `clip` ID with relevant fields such as `pitch` or `rate`. To propose the same edits for approval, call `stage_chops` with the code, those edits and a note explaining the evidence.

## Verification

Run `node --test tests/session.mjs tests/more.mjs tests/forensics.mjs`. The suite exercises the actual Worker route and browser controller with in-memory storage, mocked UI and synthesized evidence. It covers discovery, isolation, expiry, competing commands, transport and desk control, preview and approval, and stale responses. It does not contact a hosted Site, call a model or test the signed-in browser session.
