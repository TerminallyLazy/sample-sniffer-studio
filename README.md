# Sample Sniffer

Track samples from source recordings to their placements in a song. Compare the audio, adjust passage timing and arrange cuts in the browser.

[Open Sample Sniffer](https://sample-sniffer-studio.terminallylazy.chatgpt.site/) · [Try a project](https://sample-sniffer-studio.terminallylazy.chatgpt.site/about) · [Support](https://sample-sniffer-studio.terminallylazy.chatgpt.site/support) · [Privacy](https://sample-sniffer-studio.terminallylazy.chatgpt.site/privacy) · [Terms](https://sample-sniffer-studio.terminallylazy.chatgpt.site/terms)

## Start here

The browser studio is free. Open it on a computer, download [Tide Pool](https://sample-sniffer-studio.terminallylazy.chatgpt.site/Tide-Pool.sniff) and use **File → Open project**. Open **Trace** to see six cuts from three original sound effects. Listen for the two sources at nine seconds.

**File → ChatGPT review** lets you save paired excerpts or copy the timing guide. For a live review, enable Sample Sniffer in ChatGPT when available and use the same account to sign in to the Site. Choose **Start live review**, keep the tab open and ask “Trace my open review.” If you have several reviews open, use **Copy request** in the tab you want. Sharing ends after 30 minutes or when you stop it. Browser analysis can run longer.

[Watch the Tide Pool walkthrough](https://terminallylazy.github.io/sample-sniffer-studio/). It uses GPT-6.3 Astra in a Codex development preview. On the Site, the browser runs the analysis and you choose the model in ChatGPT. Plugin and model availability depend on your account. The browser studio works independently of directory approval.

## Investigate in the browser

Open **Sniff** and drop a song. The Site defaults to **This browser**. Use the arrow beside **Analyze** to ask a question, select references or change settings, then choose **Investigate**. No installer, API key or personal helper connection is required. **Search Crates** is off at the start of each run.

Try “What plays under the voice at 0:42? Is anything reversed?” MiniLM ranks the requested measurements. Studio checks the original mix and, when enabled, two Stem Fission estimates. It follows all pages of the source map, examines the requested passages and reports measured evidence. The report distinguishes confirmed timing from unverified fingerprint leads. For a short region, give a timestamp or select the region and ask about “this selection.”

**Check public archives** checks eligible Library of Congress audio and searches Wikimedia Commons and Internet Archive using public recording names from built-in fingerprint hits. The browser compares available public-domain or CC0 candidates by sound. Turn this setting off to avoid those requests. The browser investigator keeps your song, file names and question on the device. Only the selected public MusicBrainz recording ID goes to the Site for **Find fingerprint**. Network errors leave the built-in catalog available.

**File → Sources & tools → Tools** shows model storage and offers **Source code** and **Clear**. The first question loads about 25 MB of MiniLM weights. Stem Fission loads about 505 MB once, subject to browser storage limits. The studio checks the model files when reading them. Hardware WebGPU works best. CPU separation can take hours. Use **Mix only** to skip it for this scan or turn off **Stem Fission** for future runs. Mix-only fingerprint searches require neither model.

Browser investigations run measured audio tools. GPT-6.3 Astra is a separate optional engine with its own sign-in and access requirements. To discuss results in ChatGPT, open **Evidence → ChatGPT review → Copy report**. You can review the text before pasting it into a chat. Live review requires the plugin on the same signed-in account.

## Run from a clone

With Node.js 22.13 or later, run `npm ci` and `npm run dev` in the repository root and visit [the local studio](http://127.0.0.1:3000). To run the two optional models from a clone, follow the [browser tools build instructions](tools/browser-stems/README.md) to populate `dist/models/`. The deployed Site serves these files automatically. For Astra on a Mac, run `npm run build` and open **Start Sample Sniffer.command**. The smaller **Connect Sample Sniffer.command** in the helper ZIP only connects to the hosted studio.

Run `npm test` for the studio checks. Run `npm run plugin` to validate the [plugin source](plugin/sample-sniffer) and build the submission ZIP in `dist/`. It points to the hosted studio. Publishing on a different domain requires your own Site configuration, storage and OAuth registration. The ZIP contains no credentials or private installation identifiers.

The studio opens on **Sniff**. Drop a song here or use **File → Import song**. When you drop several files together, the first is the target and the rest are references. A crate can reopen your last song. Open **?** for a searchable guide to the studio and its shortcuts.

Press **Play** beside the song to hear the full recording. **Excerpt** plays the selection, **Find repeat** looks elsewhere in the song and **Match selection** compares loaded references.

## Play the displays

- **Drums → Grid**. Tap a drum in the illustration to hear it. Open Grid and drag from a dark step to draw hits, or from a lit step to erase. The black play key loops the bar. Undo reverses one whole stroke. The three strips switch between drums, pads and synth.
- **Sampler or Keys → Map**. The colored arcs locate the cuts around the record. Press a mapped slot to audition it. Switch back to **Wave** to trim.
- **Mixer → Monitor**. Blue and green show the left and right outputs. A vertical line means the two channels agree. A sideways trace warns of cancellation if you sum to mono. The small displays above the faders show pan, gain and automation.
- **Console → Spectrum**. The front line shows the latest sound. Bass is on the left. Press **Hold** to freeze the graph while playback continues. Drag over a band for its frequency and level. **Session** returns to the controls.
- **Effects**. Tap a diagram to see its function. Drag vertically to edit its setting. Double-click to reset it. The step display shows when automation changes the sound.
- **Sniff**. Drag across the waveform to select up to four seconds. The spectrogram underneath shows that selection. Move over it for time, frequency and level. Use the arrow keys to inspect adjacent regions, Shift for a finer step, or Escape to dismiss the readout.

Use **?** on a display for its controls and color key.

## Trace a single link with Astra

Paste one YouTube video link in **Sniff** and choose **Trace**, or send the link by itself in **Console**. Astra starts a new investigation, even when a previous song is open. Save unsaved edits if you want to keep them. **Add** loads the song without starting a search.

**File → Source folder** lets you connect a folder or select files for this tab. **Search folder by sound** checks the actual audio, including tracks with missing or incorrect names. Studio compares recordings locally before attaching any matches. Astra receives the names and listening excerpts of active references. The folder listing stays on this device. **Search Crates** is a separate choice for each investigation.

Use **Scan now on this device** in the folder window for a local comparison. It works without a model or an online catalog. Scan again after adding recordings. Studio can reuse previous misses when the song, cuts and decoded source samples are unchanged in this tab. A tab-only folder selection needs to be picked again to include new files.

For linked songs, **Search credits** and **Find original recordings** start on. For a local file, enable **Search credits** and choose **Find original recordings this time**. Astra checks repeated audio, searches YouTube titles and compares eligible public domain or CC0 recordings from Wikimedia Commons and Internet Archive.

Even with **Search Crates** off, **Find original recordings** can check saved takes that match a current lead by name or video ID. Turn both off to skip these searches. The local and browser studios keep separate crates.

For a title in the current YouTube results, the Mac helper can use public metadata to look up a fingerprint through MusicBrainz and AcoustID. These automatic checks stay within the investigation.

**Search by sound** runs automatically in **Investigate**, **Analyze with Astra** and **Local scan**. Open the arrow beside Analyze to run the local check. If the Mac helper is disconnected, choose Analyze and then Local scan. A song alone is enough. The browser compares its audio with fingerprints from [AcoustID](https://acoustid.org/database), the National Jukebox and any enabled contributor catalogs. It tests for speed and pitch changes, reversed audio and sounds that repeat under other layers. If a sample was sped up but pitched down, or the reverse, the independent tempo pass measures the song again at different intervals. A second pass reduces drum hits. It keeps a lead from this pass only when the original mix also supports its timing. This comparison works offline with an empty crate. Folder and crate searches are optional.

To verify eligible archive leads without a model, open the arrow next to **Local scan** and choose **Scan & verify**. Studio reads matching public-domain recordings from the Library of Congress, checks the files and compares the original waveforms. The song stays on your device. The standard **Local scan** needs no network access.

**Trace → Fingerprint leads** places each possible recording on a separate row under the song. Select a striped passage to open both clocks in **Evidence → Sound**, which also reports how many fingerprints were checked. Select a passage to hear it in your song or inspect it in Sniff. The second clock refers to the catalog transfer. A linked upload can start at a different time. **Listed release** opens an edition in MusicBrainz where available. Its date may refer to a reissue or compilation. A match can be the same recording, another mix or a common source. For a direct comparison, use **Trace** with source audio. **File → Export passage map** includes the fingerprint results and their provenance separately from verified audio links.

The **Sound peaks** check compares prominent frequencies over time. It runs locally and can pick up short passages after a speed or pitch change. **Two methods** means sound peaks and Chromaprint agree on the timing in one file. **Timing differs** keeps alternate time estimates together for review. Studio also checks a stereo difference signal when available. **Both fingerprints align** means separate fingerprints for the same recording point to the same passage in your song. Each keeps its own source times. Verify the lead with audio in Trace.

**Historical jazz & blues** in **File → YouTube collections** includes Chromaprint and sound peaks for 191 full-length public-domain recordings made before 1923. These [National Jukebox](https://data.labs.loc.gov/jukebox/) recordings come from the Library of Congress [Citizen DJ](https://citizen-dj.labs.loc.gov/public-domain-2022/) collection. Their fingerprints work offline and count separately from playlist coverage.

With **Find original recordings** on, Astra can retrieve an eligible transfer after a fingerprint match. Studio checks the file size and SHA-256 of each archive transfer, then compares its waveform across the entire song before attaching a reference. This can reveal additional cuts of the same performance, including short or reversed uses. After **Local scan**, open **Evidence → Sound → Verify audio** to run that check yourself. The transfer needs an internet connection. Select a **Trace** count to review the matched passages. Unavailable and unmatched transfers stay out of Trace.

Open **Evidence → Sound → Quieter layers** to see what Studio found underneath one or more overlapping recordings. Studio measures how the recording lines up with the song, reduces it in a temporary copy on this device and compares what remains with the enabled fingerprints. **Foreground reduced** marks a lead found this way. Compare **Mix** and **Underneath** to hear the difference. The estimate can leave echoes or go quiet when the timing is uncertain. The player and exported mix keep the original sound. With **Find original recordings** on, Astra checks any additional eligible archive recordings against the original song. After a local scan, **Verify audio** includes this check too.

With a song loaded, open **File → Sources & tools → This song**. **Leads** are possible fingerprint matches. **Matched sources** have measured audio alignments in Trace. Select a catalog with leads, open a recording and choose **Evidence** to jump to its first cue. **AcoustID** shows how much of each recording is indexed.

Browse 52,748 **MusicBrainz** credits offline by artist or title. On the Site or with Mac helper v28 connected, filter by **Available for lookup**, open a recording and choose **Find fingerprint**. The helper sends its public recording ID to AcoustID. If it finds a new fingerprint and a song is loaded, choose **Check song** to compare them locally.

Use **YouTube** to filter a channel or playlist by sound coverage. **National Jukebox** lists full historical transfers. To compare another recording, search **Wikimedia Commons** or **Internet Archive**, open a result and choose **Add reference**. The row shows the comparison result. A match lists both cue times and opens in **Trace**. **Unload** lets you remove the reference without deleting anything from Crates.

**On this device** manages references and the source folder. **Tools** shows installed versions, the analysis time limit and, with a song loaded, **Monitor audio**.

Ask Astra to “Check under the horns at 0:42 and export the selection map” or “Check the gaps for repeated phrases.” Astra can compare stereo channels, repeats and quieter layers. **Monitor audio** plays the excerpts Astra hears. **Local scan** keeps analysis on this device.

With **Find original recordings** and public research enabled, ask “Look for a fingerprint for this title and test it against the song.” Astra reuses completed comparisons, checks new fingerprints locally and verifies the waveform before automatically adding an archive recording. JSON map downloads require a request and contain no audio.

**File → YouTube collections** shows coverage for [Soulhawk](https://www.youtube.com/@Soulhawk/playlists) and [Lost 45’s Classics](https://www.youtube.com/playlist?list=PLc4b1iRQZV4iSMGC5ZdjSU8lesNA1XfWf). **By sound** filters to entries with a fingerprint to check. **Different length** shows the subset with a related recording that runs a different length. A single, an album cut and a live performance can share a name. Studio keeps the time on the catalog recording and omits video time links for that subset. **Title only** entries remain searchable as text. Artist, title and duration help associate an upload with a recording. The detector never sees those labels or the playlist videos. It scans the entire target. Many catalog fingerprints cover only about the first two minutes of the source. Very short chops, buried sounds and sections outside that coverage can be missed.

Paste a public playlist or channel in Sniff and choose **Index**, or send the link by itself in Console. When you add or **Refresh** a collection, Studio reuses available fingerprints and automatically checks new entries. **Astra** beside a collection includes it in sound and title searches. To continue after stopping or check other titles, filter by playlist, artist or video link and choose **Find fingerprints**. Mac helper v28 first checks a local directory of MusicBrainz recording IDs. For other names it searches MusicBrainz online. Only public names and IDs are used to look up AcoustID fingerprints. If MusicBrainz is busy, the queue can keep checking recordings with known IDs. Deferred entries remain eligible for another search. Checks run one at a time, so large lists can take hours. Keep the tab open. **Stop lookup** preserves completed checks in this browser. Unmatched entries can be checked again after 14 days. You can check new fingerprints as they arrive.

When a voice changes over a repeating phrase, the sound search compares the frequencies shared across several repeats. **Shared across repeats** means a passage found that way also has timing evidence in the unmodified mix. Use **Play song** to hear the full mix at that time. Studio checks for small speed changes in both directions, including when the only appearance of a record plays backward.

**Evidence → Repeats** lets you play both occurrences of each phrase. Choose **With gaps** to review stretches with no direct match or independent fingerprint lead. Amber shows these stretches on the song clock. Studio offers gaps of a quarter second or longer for playback and keeps smaller timing differences in the passage map. Choose **Inspect** to focus on up to four seconds in Sniff. A repeat can be part of the performance. A sound that overlaps the phrase may come from another layer.

Astra and Local scan also check short repeats in isolation when their speeds agree. Both occurrences must line up with the same part of a source for this check to add a lead. This can help when the sounds surrounding a cut vary from one repeat to the next.

When Astra opens a passage of the song after the first scan, Studio checks those samples against the enabled local catalog again. **Evidence → Sound** lists the selections and the number of fingerprints checked. A new passage can join the fingerprint leads in Trace. The checked interval uses the original mix even when Astra listens through a band filter. Listening to a passage twice checks it once.

In **Sniff**, set **Start** and **Length** around a distinctive phrase and choose **••• → Search selection by sound**. You can also use **Search by sound** on a selected passage in **Evidence → Repeats**. This checks only those samples of the original song against the enabled catalog on your device. Try two to four seconds when possible. **Export selection map** saves the leads on the original song clock without changing the full scan.

**Update this song** appears in Collections and Evidence → Sound when the catalog changes after a scan. Check new fingerprints or update results to remove disabled records. Studio reuses unchanged comparisons. When files with sound peaks change, Studio rechecks those recordings together to catch overlapping samples. This local action preserves the existing notes, references and public research. It runs without a new Astra session or folder scan. You can stop before the updated results replace the earlier ones. The comparison cache lasts only in this tab.

**About sound search & catalogs** includes import and export controls. The built-in fingerprint data and exported lookup data are available under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). Credits link to [MusicBrainz](https://musicbrainz.org/doc/Canonical_MusicBrainz_data) or, for some obscure singles, a label submitted to [AcoustID](https://data.acoustid.org/). Contributor credits can be incomplete or mistaken. You can transfer a catalog to another browser without transferring audio.

**Evidence → Repeats** shows matching sections in the song. Listen to either time or choose **Inspect** to check the passage in Sniff. An overlap means another source has timing there and may be a different layer. **File → Export passage map** keeps the repeat pairs and links even if no source is confirmed. Save the project to keep the song, attached audio and research video IDs.

**Trace** shows measured passages. Times marked **Approx.** use changes in separate frequency bands near a waveform match. The exported passage map labels these measurements `spectral`, with polarity 0 for unknown. **Evidence** keeps the listening notes and citations. A public credit or a YouTube page by itself cannot supply source timing. If a protected recording is missing, add a copy from your library.

## Extend playlist coverage

Open **File → Sources & tools → Recording coverage**. Search by artist, title or video link, then filter by channel or playlist. The bundled Soulhawk and Lost 45’s collections contain 1,464 distinct video IDs. Each counts once, even across several playlists.

| Coverage | Videos | What Studio can compare |
| --- | ---: | --- |
| Full file | 0 | A contributor’s fingerprint of an entire recording |
| Near length | 18 | An AcoustID fingerprint reaching within four seconds of its recording’s end |
| Partial | 1,129 | A shorter AcoustID measurement, often the opening two minutes |
| Title only | 317 | Text searches only |

The 1,147 links to AcoustID use public metadata. **Different length** flags 47 of those links. These may be different edits. The browser checks your song against fingerprints. It does not play through the playlist. **This song** reports the checks that actually ran.

1. Select **Missing full files** or a narrower filter. **Save request** includes all filtered videos across pages, up to 6,000. The JSON contains IDs, credits and lengths. You can ask Astra to “Export a recording request for the Soulhawk entries missing full files.”
2. Choose **Save Archive tool**. Open `Sample Sniffer Archive.html` offline on the computer with the recordings. Choose **Open request**, then **Add folder** or **Add files**. Name files `VIDEOID.wav` or `Title [VIDEOID].flac`, or use **Choose file** on a row. Keep **Other edition** unless you can confirm the exact edit and timing for **Same upload**.
3. Choose **Measure**, review skipped entries and **Save catalog**. For recordings over 20 minutes or 128 MiB, use a 16-bit PCM WAV up to two hours long, or download the **Command-line tool**. This [resumable builder](tools/transfer-catalog/README.md) uses Node.js and FFmpeg. Only the catalog JSON files need to move between computers. Audio and file paths stay with the contributor.
4. Choose **Add catalog** in Studio. To share catalogs between studios, create `~/.config/sample-sniffer/catalogs/` on your Mac, put the catalog files there and choose **Sync Mac**. Mac helper v28 checks the folder before each Astra investigation. **Local scan** also checks it in the Mac studio and on the ChatGPT Site once connected to that helper. When you open Studio as an offline file, use **Add catalog**. For an existing scan, run the check under **Update this song**.

Both tools use free, open-source code to measure Chromaprint and sound peaks. Older Chromaprint catalogs still work. Filter **Recording coverage** by **Sound peaks** to find full files with the extra measurement. This count overlaps **Full file**.

Studio checks fingerprint data against the stated duration and rejects duplicates. A **Declared upload** is the contributor’s description of the version. Check timing against the recording itself in Trace. To retire a catalog, move it out of the Mac folder and remove it from each browser where you added it.

## Sample a YouTube track

1. Drop a YouTube link into **Crates** or choose **YouTube link**, enter the URL and select **Add to crate**. For a playlist, use **Add playlist tracks** or play a song and select **Add playing track**. Links to different start times keep separate takes.
2. Select **Use as song** to load the track in Sniff, **Analyze with Astra** to investigate the song, **Chop** to map it to pads and keys, or **Use as reference** to compare it to your current song. These actions all use the same take.
3. For a public recording, choose **Direct import → Import track**. For browser tab sampling in desktop Chrome or Edge, choose **Studio player → Share studio tab**, select the Sample Sniffer tab and enable tab audio. Playback starts at the link’s cue. Stop when you have the passage or let the track finish.
4. For a signed-in YouTube session, choose **YouTube tab → Open track on YouTube**. Pause at your cue, return to the studio, press **Share YouTube tab**, select that YouTube tab and enable tab audio. Play the track on YouTube, then press **Stop sharing**. Keep other audio out of that tab. If the browser supplies silence or blocks capture, the sampler cannot save the track.
5. The studio saves the take in this browser and opens the action you selected. Choose **Chop to pads** to commit the cuts, then **Place** to sequence them in **Arrange**. To investigate an original, sample it too and check it under **References** when analyzing the mix. In **Evidence**, **Add to crate** saves a YouTube lead with its time cue.

Direct import uses [yt-dlp](https://github.com/yt-dlp/yt-dlp) with its EJS component, Deno and FFmpeg on your Mac. If needed, run `brew install yt-dlp deno ffmpeg` and reopen the launcher. Both studios can import audio. The local studio can also include video. The helper accepts one submitted video ID at a time. It uses no browser cookies or saved downloader settings.

Sampling is audio-only by default. The optional tab video setting records **everything visible in the selected tab**, including notifications or other information on that page. Use a dedicated tab. The agent receives requested audio windows and stills when you start an investigation. The ChatGPT Site and the Mac studio both run **Analyze with Astra** using your ChatGPT Pro sign-in.

## Play a new sample

1. Select **File → Import song**. **Sampler** and **Keys** share four banks of 16 pads. Initially A divides the target into 16 equal pieces, B contains detected slices, C divides the first reference and D is blank. The pattern follows the currently active bank.
2. Choose **Chop**, select a recording, then drag on the waveform or type exact boundaries. Divide evenly, align to attacks, take one beat at a time or choose the detected cuts for that recording. For live slicing, click **Tap cuts live** and press Space at each new attack. The region starts pad 1. Up to 15 taps create the remaining boundaries. **Replace bank** writes the cuts to the active bank. Undo restores it.
3. Play from the bottom row upward with Z X C V, A S D F, Q W E R and 1 2 3 4. In **Keys** and **Synth**, use the letters on the piano. The **•••** menu connects supported Web MIDI inputs. Pads start at note 36. **Full level** ignores velocity. **16 levels** spreads one selected sample over 16 pitches with pad 8 at its original pitch.
4. Drag across the large waveform to crop the active pad. The change takes effect on release and counts as one undo. Click the waveform to play the pad. Use the edge handles to adjust each edge, Shift-drag to move the selection, or use the magnifier for a closer view. With a handle focused, use the arrows to nudge it, Shift for a single frame and Alt for 10 ms. **Trim** lets you type times in seconds, audition the source selection, save it as a WAV or crop it to the selected pad. **Trim silence** removes quiet edges. If the pad is silent, it looks for the next attack. **Chop** starts from your cropped section. **Select all** restores the full source in the editor. **Assign** replaces a single pad. Turn dials vertically, use the arrow keys for small changes or double-click to reset. Sample tuning changes both duration and pitch, like tape. **Place** writes the pad at the playhead and advances to its end when stopped. **Arrange** offers separate speed and pitch editing.
5. **One shot** plays a pad to the end after you let go. **Loop** repeats the selected pad until the same pad or key is tapped again. **Choke** is on by default and cuts off the previous sample when you play a pad or sampler key. Turn it off to layer different pads. The square button stops all live sampler notes. The sequencer retriggers loops on each programmed hit. **Place** writes one pass into Arrange.
6. Select a sound and turn its steps on or off. The small play button loops one bar. Record quantizes hits to the nearest sixteenth, including swing. **Layer** repeats the pattern over the rebuild for playback and export. The main transport switches between the source song and the rebuilt mix. Escape stops sounds. **•••** can clear a single voice or export just the pattern.
7. **Drums** switches between synthesized 808 and 909 voices. **Synth** supports multiple notes per step, four waveforms, filter, detune, gate and envelopes. Pulse, Break and Acid load starter patterns and replace the current sequence in one undoable edit.
8. **Mixer** routes the rebuild, pads, drum groups and synth through seven stereo channels. **M** mutes, **S** solos and **FX** selects channel processing. **Effects** includes drive, filter, compression, delay and reverb. Choose an automation parameter and drag a step fader for a one-step override. Double-click the fader to release it to the channel setting. **Export channel** prints a bus and honors mute and solo. These are separate studio channels, not stems extracted from a finished song.

The devices borrow workflows from pad samplers and sampling keyboards. They use original browser DSP and graphics. They cannot load legacy disk formats or emulate the electronics of an MPC2000XL or ASR-10. See [VST.md](VST.md) for optional local VST3 **effects** and offline bounce. The ChatGPT Site does not execute native plug-ins.

## Check tempo and key

Tap **Tap** along with the beat. Click the key or BPM readout to see confidence, alternatives, half or double time and manual entry. The tempo sets the sequencer and grid. The recording retains its playback speed. Detection estimates one tempo between 45 and 220 BPM and a major or minor key using windows of active audio. Sparse music, tempo changes, relative keys and half-time grooves can be ambiguous.

## Compare more than one source

**Trace → Map** connects every matched recording to one song. Each source keeps its color through repeats and overlaps. Gray areas have no measured match. Select a recording’s name to isolate it. Choose the layer count above the map to jump to the busiest overlap, then cycle through the other recordings with the layer button below. **List** shows every time range. Use **Focus** to enlarge both ends of a passage and **Full map** to see the entire song again.

Astra compares a representative pair of excerpts from each match. Choose **Checked at** to see which passage the note describes. A listening note can agree with the measurements, flag uncertainty or point out a conflict. Public credits stay separate. **File → Export passage map** saves the timing rows, simultaneous sources, coverage, gaps, credits and manual edits as JSON. It also includes the current listening notes and completed Astra report when available. Export before leaving the session to keep these together. The file contains no audio.

For a manual test, select 75 ms to four seconds in **Sniff**. Choose **Match selection** or open a reference menu and choose **Compare selection**. The lower display shows the candidate. **Hear remainder** subtracts it. Misalignment and processing can leave a residual even without another source.

In **Sniff**, open **•••** to find **Chop to pads** and **Monitor audio**. **Evidence** opens source links and findings. You can compare recordings you load yourself without a model. See [Investigate a sample](ASTRA.md) for details.

## Analyze a recording with the optional Mac helper

Drop a song into **Sniff** and choose **Analyze**. Astra uses that song and any active references. Loading another song starts a separate analysis. When dropping several files together, put the song first and follow it with the references you want.

Choose **File → New analysis** to clear the song, or **Start fresh with this song** in Analysis options to keep the target and reset the workspace. Save the project first to keep edits. **File → Unload recordings** can detach one or all references from **Sniff & Trace**, remove their slices from **Arrange & mix**, clear **Sampler & keys** across all banks, or do all three. Undo restores an unload. Crate files stay available. **File → References → Use in Trace** restores a recording you excluded from comparisons.

Open the arrow beside **Analyze** to ask Astra a question, pin specific references or set a time limit. **Search Crates** is off for each new run. Enable it to compare imported files and saved takes across this browser’s crates and attach measured matches. **Search credits** starts on and can use the track title. Remove private details first. The browser remembers the credit and time settings.

Paste up to 16 video links into **Ask Astra** and choose **Analyze with Astra**. The studio loads the submitted videos as references before comparing them with your song. It reuses a saved take with the same video and cue. Both studios use the Mac helper. A link you edit or remove before submitting triggers no import. If a link fails, Astra can continue with the available recordings.

When a song is open, use **Ask Astra** or send a Console request such as “Compare this recording” followed by the link to add a reference. A link sent alone starts a new song. When no song is open and you submit several links, the first becomes the song and the rest become references.

A source marked **Audio needed** has a citation. Choose **File → References** to attach the recording or enable **Search Crates** for this run. Only measured alignments draw paths. Review **Evidence** for the report.

**Monitor audio** plays the excerpts and A/B comparisons being checked. Toggle it in Sniff’s **•••** menu or the activity panel. It uses no microphone and leaves the analysis and exported mix unchanged.

**Local scan** runs the browser detector on the song and any references without sending media to a model or searching online.

## Stem Fission

After a whole-song fingerprint scan, Studio automatically searches two more versions of the song, one with vocals reduced and one with the estimated vocals alone. It keeps the original hits and checks for additional sources even where another recording is already audible. **Evidence → Sound** shows which leads came from separation. Use **Mix** and **Backing** or **Vocals** to compare a passage. A separated estimate can contain artifacts. Only direct source comparisons against the original song enter Trace.

For the browser runtime, see [Browser tools](tools/browser-stems/README.md). The following instructions apply to the optional native setup.

1. On an Apple silicon Mac with macOS 14 or later and Python 3.12 or 3.13, open **Set Up Stem Fission.command** once. It comes with the [Mac helper](https://sample-sniffer-studio.terminallylazy.chatgpt.site/Connect-Sample-Sniffer.zip) and the full project. Allow about 3 GB for the Python environment and model.
2. Open **Connect Sample Sniffer.command** for the Site or **Start Sample Sniffer.command** for the local studio. The two use one installation in `~/.config/sample-sniffer/stem-fission/`. With the current helper already running, start a new scan.
3. Check **File → Sources & tools → Tools → Stem Fission**. The setting starts on and applies to future Astra investigations and local scans. Turn it off for a faster mix-only search.

The model runs on your Mac. Studio sends mono audio to the loopback helper in overlapping sections and keeps the latest estimate in tab memory. For **Local scan**, the separation and fingerprint comparison stay on your device. In an Astra investigation, the agent can request pairs of short excerpts to compare each estimate with the mix. The original recording and estimates never ship inside a passage map.

If a model is unavailable the original scan remains available. A model failure is shown separately. Repeated passes use the same enabled fingerprints, so they do not increase catalog coverage. A selected-window search still tests the original song.

The installer checks the [Meta implementation](https://github.com/facebookresearch/stem-fission) and both [v1-Small weights](https://huggingface.co/facebook/stem-fission) against pinned SHA-256 digests. The model and code are MIT-licensed. The encoder also carries the [PupuM2D license](https://github.com/facebookresearch/stem-fission/blob/main/LICENSE_PupuM2D). No model files are distributed in the helper ZIP. Run the setup command again to check and repair the weights.

## Connect ChatGPT Pro on a Mac

The ChatGPT Site and the full Mac studio both use Codex on the same Mac as your browser. Pick one launcher. Leave its window open while working. Once connected, you can run further investigations in the studio.

- **ChatGPT Site**. Select **GPT-6.3 Astra · Mac** under Investigator. If Studio shows **Connect Codex on this Mac**, choose **Get Mac helper**. Extract the ZIP and double-click **Connect Sample Sniffer.command**. Allow local network access for the ChatGPT Site if your browser asks. Keep the connection dialog open. For **Mac helper offline**, the studio checks for three minutes after download and starts the selected track when ready. Choose **Retry** after fixing sign-in or if setup takes longer. **Use local results** returns to the browser’s analysis.
- **Full Mac studio**. From a clone, run `npm run build` and double-click **Start Sample Sniffer.command**. Choose **Connect both** to serve the ChatGPT Site and the local studio with one launcher, or **Mac only** to keep the site disconnected. Each studio has its own crate. Only one studio can run an investigation at a time.

For an earlier helper or a studio MCP error, install [Mac helper v28](https://sample-sniffer-studio.terminallylazy.chatgpt.site/Connect-Sample-Sniffer.zip).

Keep the studio tab open. Finish any active investigation, press **Control-C** in the old launcher, then unzip and run the new **Connect Sample Sniffer.command**. Look for **v28** in the first line. When it says **Ready**, choose **Retry** in the studio. If the new launcher detects an earlier helper, choose **Keep running** to defer the update or **Retry** after closing the older launcher.

The launcher looks for Node.js 22 or newer and an installed Codex client. It offers the [Node.js installer](https://nodejs.org/en/download) if needed. After installing Node, reopen the launcher. If Codex is missing and npm is available, the launcher offers to install it for Sample Sniffer. **Sign in** opens the ChatGPT account check. A browser session alone cannot establish Codex access. On the full Mac studio, **Use local tools** skips Codex setup and **Open offline** opens the standalone studio if Node is missing.

The in-app investigation requires `gpt-6.3-astra` and a ChatGPT Pro sign-in. If the connection or model is unavailable, retry or choose **Local scan**. There is no automatic model switch or API billing fallback.

A match measures alignment between the loaded recordings. It cannot establish a recording credit. Effects, alternate masters, very short samples and buried layers can hide passages. The coverage total counts overlapping intervals once. Layered time counts simultaneous recordings. When a follow-up comparison finds an extra passage, **Save project** keeps its test coordinates. Reopening the project rechecks them against the audio.

## Read the console

Use **Analyze** in the header to start an investigation. **Console** accepts studio commands and optional directions. Review directions in **Ask Astra** before starting.

By default, the studio shows the current tool, switches to Trace for sample comparisons and can tile related views on wider screens. Click **Following** or select another instrument to pause screen changes while work continues. Click **Follow** to rejoin. Open **Activity** from the status bar to revisit earlier steps and select a source.

The bar shows the current step, elapsed time and the last update. **Recovering** means the helper is reconnecting to the current project. **Needs attention** means the run stopped. Resolve the listed issue and select **Resume** when available. When the run shows **complete**, open **Evidence** for the report. Completion alone does not establish a sample match.

Select the question mark by the Sniff meters for the frequency ranges and strongest peaks. On Synth, select **Wave**, **Filter** or **Level** for an explanation of each plot.

## Edit a passage in Trace

Select a connection or a row in **List**, then open **Edit**. **Source** plays the original passage. **A / B** plays the adjusted source followed by the target.

Drag a range to move it or its edge handles to trim. Type exact times or press ↑ or ↓ for 1 ms steps. Hold Shift for 10 ms. **Esc** cancels the current field. **Restore measured timing** clears the selected correction. **Save project** keeps your adjustments separately from the measured audio matches.

## Arrange cuts

The upper waveform shows the recording used for the selected chop. **Mix cuts** means those slices came from the target. The middle row shows the target, and the bottom row shows the rebuild. Hover over a cut to highlight its uses. Click the timing readout to focus. Drag the bars to pan.

Use **File → Use linked cuts** in Arrange to replace eligible mix cuts with matched source material. Undo restores the prior placements. **Replay cuts** steps through the reconstruction.

Press **C** to create a chop. Drag a slice onto the rebuild to add a hit, move a hit to reposition it or drop it onto another to swap positions. Drag across the ruler to select a loop. **Analyze loop** reruns detection for that interval.

Drag a title bar to float a device and use its lower-right corner to resize it. Hold Shift to snap a moving window to the grid. Double-click a title bar to focus or restore that device. Drag empty space to pan and use the dock to reopen windows. Narrow screens stack devices vertically.

| Shortcut | Action |
| --- | --- |
| **T** | Open Arrange and tile the devices |
| **F** | Focus the selected passage in Trace or chop in Arrange |
| **+** and **−** | Zoom the timeline |
| **0** | Fit the full timeline |
| **⌘ K** or **Ctrl K** | Open Console |
| **Space** | Play or pause |
| **1** through **9** | Trigger the corresponding available pad |
| **[** and **]** | Select the previous or next chop |
| **R** or **M** | Reverse or mute the selection |
| **S** or **D** | Split or duplicate the selection |
| **⌘ Z** or **Ctrl Z** | Undo a timing change in Trace Edit or an arrangement change in Arrange |
| **?** | Show the shortcut guide |

Console also accepts local commands such as `trace C`, `isolate`, `all`, `studio`, `tile`, `play rebuild`, `pad C`, `pitch +3`, `spectrum` and `undo`. These commands work without an agent.

Select an occurrence in **Rebuild** to hear its edits when triggering the corresponding pad. Drag the Pitch, Speed and Gain dials vertically. Double-click to reset. **Edit chop** opens detailed timing, fades and match evidence. **Spectrum** switches the target between waveform and frequency displays.

The meter follows the monitored signal. The master low and high shelves at 160 Hz and 4.6 kHz affect playback and WAV export. The fader and master mute affect monitoring only. The instrument mixer and sequencer support Undo. Monitor controls and window positions are separate.

## Save, export and reconnect

- Choose **File → Save project**. The `.sniff` file includes decoded audio, the detected baseline, current arrangement, pad banks, tempo, sequence, mixer, automation and EQ. Reopen it with **File → Open project**. Saved projects include cited references. Large projects use the binary v2 format and require a current studio. Older JSON projects still open. Keep original videos separately for future frame analysis.
- **Export WAV** renders the rebuilt layer as 44.1 kHz stereo audio with master EQ and any layered pattern. A selected loop gives you the choice of exporting the loop or the full rebuild.
- Crates store local files in IndexedDB when available. Crate metadata and links use browser storage. A **Session only** recording may disappear when the tab closes. Switching browsers, profiles, ports or sites can reveal a different library. Clearing site data can remove stored recordings, links and notes. Keep independent copies of your files and saved projects.
- Select **Evidence** to read the findings and Codex report for this recording. The browser saves up to 100 notes per recording when storage is available. Notes are separate from the project file. Use **Clear this track’s notes** to remove them.

## Media and privacy limits

WAV and MP3 are good first choices. The browser must be able to decode a file's audio track for analysis. Video support depends on the container, codecs and browser. A video can play in a browser yet fail audio decoding or frame extraction. Try a shorter clip or a WAV of the soundtrack if needed. The standard decoder accepts up to 190 MiB and 18 minutes per file. A project holds up to 128 references and 60 minutes of combined audio. It converts audio to 44.1 kHz mono.

YouTube playback requires a network connection. The studio uses the browser’s tab chooser for signed-in playback. It never requests YouTube credentials or cookies. A direct import needs an available public HTTPS stream and stops at the media size and duration limits. Tab sampling runs in real time for up to 18 minutes. Audio takes trim long silent edges. Video takes preserve the shared timeline. Save the project to back up the audio and link cues.

Codex can receive titles, YouTube IDs, link cues, project data and timing information. It can request up to 12 seconds of WAV audio and four timestamped JPEG frames per window. Repeated requests can cover an entire recording. The model receives sampled frames when available. Its ability to use audio and images depends on the installed client and model. Public credit searches may use track information. Remove private details from titles before starting.

The Mac helper waits for Codex to verify your account. If startup takes more than 15 seconds, the activity panel shows that it’s still waiting. **Stop** cancels the check.

**Analysis time limit** defaults to **No time limit**. Choose 2, 5, 10, 20, 30, 60 or 120 minutes for a bounded run. If it stops at that limit, change the setting and choose **Resume**. Keep the browser tab and helper open. Individual tool requests, loss of connection, the 96-call studio budget and provider usage limits still apply. Use **Stop** to revoke control. Earlier edits remain available to undo. See [Codex setup and advanced local MCP](AGENT.md) or [ChatGPT Site setup and optional external review](hosted.md).

## Development and verification

See [local acoustic search](tools/acoustic-index/README.md) for the WebAssembly build, the offline coverage audit, measurement provenance and focused fingerprint tests. `SNIFFER_ARCHIVE_SCALE=mixed node --test tests/fullTransferScan.mjs` checks late passages against generated test signals and the bundled fingerprints. The signals share playlist durations only.

Use Node.js 22.13 or newer. Run the following from the repository root. The VST integration check also needs NumPy available to `python3`. To check an extracted helper, pass the path to its command file to `scripts/verify-adapter.mjs`.

```sh
npm ci
npm run build
npm test
node scripts/verify-adapter.mjs "$HOME/Downloads/Connect Sample Sniffer.command"
```

The analyzer runs in a browser worker. Web Audio drives playback, cursors and the animated breakdown. The same DSP renders offline audio in the order trim, direction, playback rate, independent pitch, gain and fade. A project has one target, optional reference recordings, a rebuild timeline, pad programs and a one-bar sequencer feeding a stereo mixer. Live multitrack recording is outside this build.

The spectrogram displays up to 256 time columns and 144 logarithmic bands from 40 Hz to 16 kHz. A WebGL2 shader and Canvas 2D fallback share the same palette. The overview can miss short transients in long selections. Zoom in to inspect them.

### Detector benchmarks

| Generated fixture | Dry | With drums |
| --- | --- | --- |
| Seven chops | 7/7 | 7/7 |
| Reordered, retuned and offset | 7/7 | 7/7 |
| Short chops | 26/26 | 25/26 |

The detector made no extra matches on those fixtures. The remaining missed micro chop starts at 2.000 seconds. The original clean and layered reconstructions measured 43.2 dB and 24.9 dB signal-to-error ratio against the known dry sample layer. These controlled tests cannot predict general song accuracy. The bridge tests use simulated accounts and media responses. They do not verify live Pro access or model perception.

When the tempo estimate is uncertain the detector falls back to a 68–182 BPM grid search. It tests tempo-aligned beats, half beats and sixteenths with a limited set of pitch and speed candidates. Very short windows use 0.5×, 1× and 2× speeds in either direction. Off-grid performances, heavy effects, live tempo drift and simultaneous samples may be missed. Pitch changes use overlap-add and can sound grainy at extreme settings.

The rendered turntable originates in `tools/deck.py`. The Blender models for the encoders and fader are in `tools/controls.py`. Font and icon license notices are in `src/assets` and the bundled HTML.


## License and releases

The original code and Tide Pool sound effects are released under the [MIT license](LICENSE). The fonts, icons, model implementations and catalog data retain their own license notices in [src/assets](src/assets). The [AcoustID fingerprint collection](src/assets/signatures-license.txt) is CC BY-SA 3.0. [MusicBrainz metadata](src/assets/musicbrainz-license.txt) is CC0. See the [National Jukebox credits](src/assets/landmarks-license.txt) for the historic recordings. The optional model weights are separate. See the [model build instructions](tools/browser-stems/README.md) and [fingerprint provenance](tools/acoustic-index/README.md). No license to any third-party music is granted.

The browser build writes `dist/index.html`. Use `node src/dev.mjs` for local development. For the Site, see [hosting and review](hosted.md). Use [GitHub Issues](https://github.com/TerminallyLazy/sample-sniffer-studio/issues) for reproducible problems. Keep recordings, personal details, private review IDs and credentials out of public issues.
