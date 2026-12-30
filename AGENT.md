# Connect Codex to Sample Sniffer

The Site opens in [browser mode](hosted.md#investigate-in-the-browser), which runs sound analysis and Stem Fission on the visitor’s device. It uses MiniLM to choose measurements for questions. The instructions below apply to the separate GPT-6.3 Astra integration. Open Analysis options and choose **GPT-6.3 Astra · Mac** under Investigator.

## Analyze with Astra using ChatGPT Pro

1. Choose a launcher on the Mac running your browser. On the ChatGPT Site, select **Sniff → Analyze** and choose **Get Mac helper** if prompted. Extract the ZIP and double-click **Connect Sample Sniffer.command**. In the full Mac download, open **Start Sample Sniffer.command**. Choose **Connect both** to allow the ChatGPT Site to use this launcher, or **Mac only** for the local studio.
2. The launcher looks for Node.js 22 or later and Codex. It can open the Node.js installer page and offer to install Codex for Sample Sniffer using npm. Reopen the launcher after installing Node. If needed, choose **Sign in** and complete ChatGPT Pro sign-in. To skip setup in the full Mac studio, choose **Use local tools** or **Open offline** when offered.
3. Keep the launcher window and studio tab open. Allow local network access for the ChatGPT Site if the browser asks. After downloading an offline helper, leave the dialog open for automatic connection. Choose **Retry** after fixing sign-in or if the check has ended. You only need one launcher. A Mac serving both studios can run one investigation at a time.
4. Drop the song and any optional references into **Sniff** with the song first. Save a project copy before allowing edits. Select **Analyze** for a full investigation. Use the arrow beside it to review search settings, pin a reference or give an editing direction. Click the run status for **Activity**. **Following** tracks the active tool. Click it to pause view changes, or **Follow** to return. **Evidence** holds the report. **Stop** ends the task. **Undo** reverts one edit batch at a time.

The helper verifies the account using the installed Codex client and removes API keys from the job environment. The in-app investigation requires `gpt-6.3-astra` and a ChatGPT Pro sign-in. If the connection or model is unavailable, retry or choose **Local scan**. There is no automatic model switch or API billing fallback.

Use a trusted, single-user computer. Keep the service on loopback. Do not proxy or tunnel port 8787. The ChatGPT Site connects to the helper on this Mac. The local and browser studios retain separate browser storage.

## Sound tools

| Tool | Use |
| --- | --- |
| `inspect_sound` | Start with `overview`. Use `coverage` for unique playlist videos. Page through `leads`, `cues`, `repeats`, `checks` or the full-transfer `archive`. Use `sources` for per-provider activity, `tools` for installed versions, `catalog` for fingerprints, `directory` for MusicBrainz credits and `guide` for controls. |
| `listen_layer` | Compare the original mix with `instrumental` or `vocals` from Stem Fission, `under` for a quieter layer, or `left`, `right` or `side` for channels. Use `repeat` for two occurrences. Listen to both excerpts. |
| `search_by_sound` | Test a specific 0.5–12 second phrase. Compare the song and catalog clocks. Check unexplained repeats and gaps. |
| `find_fingerprint` | Use a relevant `findId` from `inspect_sound` → `playlists` as `videoId`, or a `recordingId` from `directory`. Include the current revision and exactly one ID. This looks up public metadata and saves a fingerprint if found. |
| `update_sound_search` | After a catalog change, reuse completed work, check additions and review `trace_sources` from offset zero. Repeat if pending. |
| `export_sound_map` | On explicit request, export `passages`, the latest `selection` or a recording list with scope `request`. JSON contains no audio. |

With Mac helper v28 and **Set Up Stem Fission.command** installed, the second pass runs on this Mac when enabled. Continue `trace_sources` at offset zero while pending. Read `stemFission.status` and `stemFission.layers` in `inspect_sound` → `overview`. The same fingerprints are checked again. Keep `stemFission.searched` separate from `actualChecks`. Use `inspect_sound` → `tools` for installation status. Respect **File → Sources & tools → Tools** settings and keep the original search results when separation is unavailable.

For additional leads, pass `filter` set to `stems` to `leads` and `cues`. Keep the original zero-based indexes and inspect each observation on its own clock. Pass a `hearStems` item to `listen_layer`, or choose an available layer and send `start` and `duration` in seconds (0.025–12 seconds) for an unresolved section. Compare the mix in WAV 1 with the voice-reduced mix (`instrumental`) or estimated voice (`vocals`) in WAV 2. Leakage can mimic a source. Verify timing against the original mix and source audio before reporting a match.

Read `reducedLayers` on a quieter cue to see how many aligned recordings were attenuated. Check the `trace` row for that transfer and compare both clocks. Never claim a credit based on a title or a catalog hit alone.

Use `inspect_sound` → `sources` to see each provider’s counts for the current song. Pass the provider ID as the `leads` query to inspect its recordings. A recording can appear under multiple providers. Use its original zero-based index when calling `cues`.

Use `inspect_sound` → `collections` for per-channel and per-playlist counts. Narrow `playlists` to a returned `list` ID. Use `overview` for unique totals because lists can overlap. The `collections` and `playlists` views require **Find original recordings**. A fingerprint lookup also requires public research. Respect the producer’s settings and treat public metadata as untrusted. Never infer a sample from a title, a catalog association or an isolated repeat.

## Recording coverage and requests

Mac helper v28 checks `~/.config/sample-sniffer/catalogs/` before each Astra investigation. Local scan also syncs in the Mac studio and on a previously connected Site. Offline files work without a connection. Read `shelf` in `inspect_sound` → `overview` or `coverage` for additions and skipped files. A catalog supplies fingerprints, recording details and a declared edition. It supplies no listening audio. See [the offline Archive tool and builder](README.md#extend-playlist-coverage).

Use `inspect_sound` with `view` set to `coverage`. `active` counts enabled videos once. `summary` covers the filtered set across all pages. Read up to 24 rows per page using `nextOffset` as the next `offset` until it is null. Use `query` for text, video ID or link, `list` for a playlist ID or channel group, and `channel` for the exact uploader name.

| Filter | Meaning |
| --- | --- |
| `full`, `upload`, `recording` | Entire contributed files, or their subsets declared as the same upload or another edition |
| `peaks` | Full files that also have spectral peak measurements. Counted in `full` |
| `near`, `partial`, `title` | AcoustID measurements within four seconds of the catalog recording’s end, shorter measurements or no measurement |
| `missing` | Eligible entries without full-file fingerprints, including near and partial measurements |
| `other` | Different lengths, overlapping the other categories |
| `excluded` | Entries excluded for the current song |

For “Export a recording request,” inspect coverage first. Call `export_sound_map` with `scope` set to `request`, the current `revision` and the same filters. Omit `offset`. The JSON covers up to 6,000 eligible videos across all matching pages. Check `entries` and `excluded`.

Only on a specific request to save each tool, use `archive_tool` for the offline HTML tool or `command_tool` for the command-line ZIP. Pass the current revision with no filters. Each download requires its own explicit request. Report `downloadRequested` once and leave sharing to the producer.

The offline tools measure Chromaprint and sound peaks. Older catalogs can have Chromaprint alone. The 191 public-domain National Jukebox recordings from [Citizen DJ](https://citizen-dj.labs.loc.gov/public-domain-2022/) include both methods and count separately from playlists.

Read `actualChecks` separately from coverage. In `overview`, `coverage.landmarkPrints` counts fingerprints with sound peaks and `landmarkSearched` counts second checks on those recordings. Never add these to the main totals. Report a `landmarkProblem` as an incomplete check.

Use `inspect_sound` → `leads` with query `transfers` for contributor hits. Use the returned recording index for `cues`. In either view, filter by `peaks` for any sound peak evidence or `both` for agreement with Chromaprint on the same file. A cue with `landmark` uses sound peaks alone. A cue with `landmarkSupport` uses both methods. Separate fingerprints can also agree across editions. Keep each file’s times separate. Verify with source audio and the paired listening pass before reporting a Trace match.

## Automatic source lookup

Read `soundClues.catalog` on the first ready `trace_sources` page. Studio checks the whole target against enabled AcoustID, National Jukebox and contributor fingerprints locally, even without reference audio. Report `searched`, `coveredVideos`, `titlesOnly` and partial coverage accurately. Studio links AcoustID entries by metadata. A contributor links a measured file by video ID. Neither association proves which upload was heard. Report both the similar-length and different-length counts when explaining coverage. A candidate with `otherLengths` may be another edit or performance. Keep its times on the catalog clock. AcoustID contributor credits can be incorrect. A recording may have only its opening indexed. Empty, short and failed scans each have a separate status.

Review each fingerprint candidate and listen to the song near its cue. Song and catalog times use separate clocks. A cue marked `common` emphasizes shared sound across repetitions. A cue marked `residual` reduces a stable repeating layer. Check every plausible layer, including under the finished song itself. A close match is a lead. Keep it separate from direct waveform links, credits and claims about sampling direction. Use the returned recording pages to look for independent evidence when web search is enabled.

Check the suggested `listen` intervals in `soundClues.pairs` for unexplained repetitions. `needsLead` counts pairs with a gap of at least 0.25 s. A repeated phrase can overlap a direct match or fingerprint from a different layer. The full export keeps all intervals. Neither co-occurrence nor repetition alone establishes sampling.

Look for uncredited passages first. A connected source folder can be checked by sound without artist names. Read all the `trace_sources` pages and listen to the paired recordings. Check `soundClues.pairs` at the stated song times. A repeat can be part of the performance. Check whether a candidate identifies the finished mix or a later reuse.

With `automaticSourceLookup` present, first finish the baseline map. Call `search_youtube` with public terms and the current revision. Enabled playlist titles are searched alongside live YouTube titles. For a specific playlist, label or title use `playlistsOnly` and follow relevant pages with `offset`. Never send private names, file paths or the contents of a local library in a query. For a credible recording outside the playlist index, look up the artist and title with `search_youtube` and cite a relevant result with `record_finding`. A subsequent `resolve_sources` may return additional comparison counts in `fingerprints`. This path requests fingerprints only for public results cited during the current run. Use `find_fingerprint` separately for enabled playlist entries. Check lookup errors and follow the returned map review instructions. A research link can identify a previously saved take, and can never authorize a new media import. Search public credits using only public clues and call `record_finding` with a recording and citations for each supported lead. Use `resolve_sources` with the latest revision, short alternate public queries and any relevant Commons file or Archive item pages. The studio checks the recording locally before attaching it. A third-party video link can identify a saved take and remains a citation when no audio is available. Repeat a pending lookup using just the returned revision. Inspect after additions, call `trace_sources` from offset 0 and listen to the new pairs. Recordings marked `spectral` have approximate timing and unknown polarity. No access to raw folder paths or a library listing is provided.

## Recovery and source checks

Finish active work and close any earlier launcher before opening v28. This release sends a pair of excerpts for each measured source and checks that the current map has a listening note for every match. The helper can resume once after a transient provider disconnect. A quiet model turn can continue for as long as the producer allows. Sign-in errors, usage limits and intentional stops require user attention.

For the in-app investigation, call `trace_sources` in order. Each `sourceChecks` entry identifies a row, the target and original source intervals, and their one-based WAV numbers. Listen to each pair, then call `review_sources` with the returned `mapRevision` and a `reviews` array. Each entry needs its `row`, an `assessment` of `consistent`, `unclear` or `conflict`, and a concrete `cue`. Use `mapReview` to continue. A new recording or a changed measurement requires a fresh map. Repeated passages remain in the map without requiring a separate note for each occurrence.

During recovery the helper waits for outstanding edit receipts and checks the account again. Codex must inspect the project and a fresh window of target audio. The relay blocks exact repeats of completed edits. The current tab retains the investigation checkpoint.

The target stays fixed. After `inspect_studio`, the app checks a target window with `confirm_media`. The first `trace_sources` call starts the local Crate comparison when enabled. Repeat at offset 0 while the search is pending. Read every page of the resulting map. The browser attaches measured matches and keeps nonmatching files private. With public research enabled, `record_finding` can add a named reference with HTTPS citations and an optional attached asset ID. Reopening an investigation or adding a recording requires a new review. **Trace → Map** aligns every measured passage with a single target timeline. Choose **Focus** for a close-up, use **− / +** to zoom and drag the overview to pan. **Full map** (0) restores all sources and the whole song. Select a layered passage again to cycle through its occurrences. **List** shows every start and end. **File → Export passage map** saves timings, credits, coverage and gaps as JSON without audio.

## What Codex can do

The investigation can share recording titles, timing metadata, audio and matching video stills with Codex. It can search public sources using track information. Share only material you have permission to use, and remove sensitive information from titles first. The task can inspect any part of any loaded recording in windows of up to 12 seconds, including when the detector found no clips. Its dedicated MCP connection adds `investigate_window`, `rank_candidates`, `record_finding` and `place_slice` to the tools below. See [Investigate with Codex](ASTRA.md) for a worked example. It can audition audio, place a new source range, edit the rebuild and undo its own edits. It cannot adjust master levels. **Astra time limit** defaults to **No time limit**. Choose 2, 5, 10, 20, 30, 60 or 120 minutes for a bounded run. If it stops at that limit, change the setting and choose **Resume**. Keep the browser tab and helper open. Individual tool requests, loss of connection, the 96-call studio budget and provider usage limits still apply.

Each investigation checks audio and vision, including after reconnecting. Astra reads a random spoken code from a separate WAV and a different code from the target waveform. The app requires both before continuing. A failed check leaves the local map available. Each listening window includes WAV audio, a waveform and a spectrogram. Attached videos can also supply stills. No microphone or screen capture is needed. A video decode failure leaves the audio and chart available. Video files stay local.

Paste up to 16 video links into **Ask Astra** and choose **Analyze with Astra**. The studio loads the submitted videos as references before comparing them with your song. It reuses a saved take with the same video and cue. Both studios use the Mac helper. A link you edit or remove before submitting triggers no import. If a link fails, Astra can continue with the available recordings.

When a song is open, use **Ask Astra** or send a Console request such as “Compare this recording” followed by the link to add a reference. A link sent alone starts a new song. When no song is open and you submit several links, the first becomes the song and the rest become references. The Mac helper uses yt-dlp with EJS, Deno and FFmpeg. It discards share parameters and allows no user-supplied command options or credentials.

For sampler edits, read `inspect_studio.rackProgram` and use the current revision. `regions[0]` gives the first pad’s audible start and end in source seconds. A `program_rack` edit such as `{"op":"pad","pad":0,"start":0.2,"end":0.8,"loop":true}` preserves the assignment and tuning. Either boundary can be changed alone. Looping defaults to off. Trigger the same looping pad again to stop it. By default, a pad or key cuts off the previous sample. Use `{"op":"pattern","mono":false}` to allow overlap.

The browser loads submitted links before the first `inspect_studio`. In `approvedYouTube`, check `attached` for the reference ID or `error` for the failure reason. Use `import_youtube` only if the producer requests a retry. Send only its `youtubeId`, current `revision` and optional `targetWindow`. Inspect again after each import. The active crate keeps the take. Report unavailable links without substituting another video. The separate open catalogs use `discover_audio` and `acquire_audio`.

Use `unload_recordings` only for an explicit removal request. Read `recordingUsage`, choose exact `assets`, and supply the current `revision` and `scope` (`trace`, `arrange`, `sampler` or `studio`). Only Arrange and Sampler accept `target`. Re-inspect and review the updated source map. Both tools are limited to the in-app investigation.

Choose **File → New analysis** to clear the song, or **Start fresh with this song** in Analysis options to keep the target and reset the workspace. Save the project first to keep edits. **File → Unload recordings** can detach one or all references from **Sniff & Trace**, remove their slices from **Arrange & mix**, clear **Sampler & keys** across all banks, or do all three. Undo restores an unload. Crate files stay available. **File → References → Use in Trace** restores a recording you excluded from comparisons.

With a reference recording loaded, `rank_candidates` compares a target passage lasting 75 ms to 4 seconds. A search uses log-frequency peaks to locate candidate time offsets, tests rate, direction and pitch changes, and measures the rendered waveform against the mix. To check a specific hypothesis, supply `asset`, `sourceStart`, `rate`, `pitch` and `reverse`. Names have no weight in the score. Keep the tab active while a reference is indexed. To manage long sessions, compare one recording at a time.

The temporary connection can also save sourced findings in this browser. `record_finding` accepts a short `note`, a `reason`, `confidence`, optional target `start` and up to five HTTPS `urls`. The studio requires a URL for a web lead or published credit. The agent must still check that each page supports the claim. Compare the source and target audio yourself before relying on a match.

The launcher uses the CLI's account check, then a noninteractive ephemeral run in an empty read-only working directory. It disables shell, browser automation, connectors and plugins for that run. It supplies a temporary copy of the dedicated MCP adapter and a session-scoped token, then removes the working files. No raw CLI logs, sign-in data or MCP credentials are included in the studio report. The launcher uses the installed CLI's existing authentication without reading the credential file. The temporary session does not change service-side retention policies.

See [Codex non-interactive mode](https://developers.openai.com/codex/noninteractive), [account information](https://developers.openai.com/codex/app-server), [model availability](https://developers.openai.com/codex/models), [MCP](https://developers.openai.com/codex/mcp) and [configuration](https://developers.openai.com/codex/config-reference).

## Optional advanced control from a separate MCP client

The direct **Analyze with Astra** workflow sets up its own private MCP connection. The following developer setup applies only to a separate external MCP client. Disconnect that client before a direct investigation. The standard launchers clear `SNIFFER_TOKEN`, so a manually configured client requires a separately launched server.

1. For a separate MCP client, set the same private random `SNIFFER_TOKEN` of at least 24 characters in both process environments before starting. Use a secret manager. The server never prints this token. From the extracted project directory with Node.js 24, run `node bridge/server.mjs` and open [the local studio](http://127.0.0.1:8787/). Use `node build.mjs` first when building from source. The server uses `dist/index.html` or the bundled `index.html`.
2. Add a stdio server to your MCP client. Use the absolute path of your extracted folder and your private token. Keep the token out of prompts and source control. If your client cannot find Node, use its absolute executable path.
3. In the studio's agent controls, enable the local MCP connection. The client can now read session metadata, change the arrangement, operate devices and start audio playback. Audio retrieval requires the separate audio permission. Disconnect to end access. Replacing the project also ends access. Connections expire after 30 minutes.

```json
{
  "mcpServers": {
    "sample-sniffer": {
      "command": "node",
      "args": ["/absolute/path/to/Sample-Sniffer/bridge/mcp.mjs"],
      "env": {"SNIFFER_TOKEN": "replace-with-your-private-token"}
    }
  }
}
```

If you set `SNIFFER_PORT`, set it on both processes and use the chosen port in the browser. The MCP client does not need an OpenAI API key. Its own model and data handling depend on your client. The hosted ChatGPT review uses a separate connection.

| Tool | What it does |
| --- | --- |
| `inspect_studio` | Reads state, selection, BPM, revision, devices and pages of 64 placements and slices. Use `offset` to page. |
| `listen_chop` | Returns up to 3 seconds each of the target, raw slice and transformed chop as WAVs when audio sharing is enabled. Omits empty excerpts. |
| `transport` | Plays, pauses, stops, seeks, changes listening mode, selects a loop, clears it, selects a clip or auditions it locally. |
| `arrange` | Inserts, duplicates, splits, changes or removes up to 32 placements in one undoable batch. Supports timing, slice, direction, speed, pitch, gain, mute, solo, trims and fade. |
| `history` | Undoes or redoes one arrangement action. |
| `workspace` | Traces sample placements, focuses a window, tiles the workspace, plays a pad or sets an available mix control. Check the live workspace metadata first. |

To open an instrument, use `workspace` with `{"action":"rack","target":"keys"}`. Available targets are `pads`, `keys`, `drums`, `synth`, `mixer`, `fx` and `sniff`. The same action plays assigned pads `pad:0` through `pad:15`, drum voices `drum:0` through `drum:7` and synth notes `synth:24` through `synth:96`. Inspect `workspace.rack` before triggering sounds.

To follow one occurrence, call `inspect_studio`, find the placement ID in `clips` and use the `workspace` tool with `{"action":"trace","target":"clip:placement-id"}`. Replace `placement-id` with the actual clip ID. Inspect `workspace.trace` for the active view, selected clip ID and isolation setting. For repeated samples use `isolate` as the next trace target to see the selected slice’s routes. Use `all` to clear isolation, `fit` to frame the map, `studio` for floating devices or `map` to return. These controls are available to the local MCP client and in Analyze with Astra.

`arrange` and `history` require the latest revision returned by `inspect_studio`. Clip IDs refer to individual placements. Slice IDs refer to reusable source ranges. Supply seconds for timing, linear gain, a playback-rate multiplier and semitones for pitch. For example, after inspecting the project, use this shape with the current revision and clip ID.

```json
{
  "revision": "revision-from-inspect_studio",
  "edits": [{"op":"set","clip":"placement-id","reverse":true}]
}
```

A rejected edit changes no placements. A transport move, device change or window adjustment takes effect directly and is outside arrangement history. Check the session after a timeout before repeating a command. No tool can open arbitrary paths, access the clipboard, execute scripts, import recordings, export a file or initiate another model request. Save a project copy before a long editing session.

## Verify

```sh
node --test tests/bridge.mjs tests/codex.mjs tests/forensics.mjs tests/launch13.mjs tests/hostedRelay.mjs tests/companion.mjs
```

Tests run a real stdio MCP subprocess and a temporary loopback relay with a simulated browser running the studio's project state, DSP and undo code. A simulated CLI verifies the sign-in gate, token isolation, media transfer, reconstruction from an empty timeline, audio comparison, undo and cancellation. The CLI fixture uses a POSIX executable and skips Windows. Older Responses API fixtures use test doubles only. These checks do not establish live subscription access, model perception or accurate identification on real tracks.

See [MCP compatibility](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning).
