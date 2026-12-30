# Build an offline recording catalog

Run this on the computer that holds the full recordings. Start in the directory containing `tools`, with Node 22.13 or later and FFmpeg on your PATH. No network connection or package install is needed.

1. Export a request from Studio or use the coverage workbook's request CSV.
2. Put the files in one folder. Name each file after its exact video ID, such as `-a_34567890.flac`. WAV, AIFF, FLAC, MP3, AAC, M4A, Ogg, Opus, WMA, MP4, MOV, MKV and WebM are supported. For video, the first audio stream is used.
3. Build the catalog and import the resulting `catalog.json` into Studio.

```sh
node tools/transfer-catalog/build.mjs request.json /path/to/recordings catalog.json
```

Each catalog uses the request name and its first measured video ID so different contributors can share parts of one request. To choose your own name, add `--name "Archive name"`. The first part keeps that exact name and later parts get a number.

The default is `recording` for another copy of the song. Use `--version upload` only for files matching the upload's exact edit and timing. A row's own version takes precedence. To keep existing filenames, add a relative `file` path to each JSON entry, or use the CSV columns `File` and `Version`.

```json
{
  "video": "-a_34567890",
  "title": "Field recording",
  "artist": "Archive",
  "seconds": 181,
  "file": "Reel 20/Side B.wav",
  "version": "recording"
}
```

Check credits and edition labels before sharing. The builder measures every decoded sample from 5 seconds to 2 hours. It skips partial or unreadable files, duplicate fingerprints and ambiguous filenames. Uploads must be within 2 seconds of the listed length. Other copies allow 5.5% difference, with a minimum tolerance of 3 seconds and a maximum of 15. For a known alternate edit outside that range, check the file and enter the expected duration for that edition with `version` set to `recording`.

## Resume and review

Keep `catalog.json.report.json` beside the catalog. It lists each video, its measurement status and catalog part. If interrupted, leave the progress file in place. Fix missing files and rerun the same command with `--resume`. The builder checks changed files and mappings again. It also remeasures files after an engine update. Use a fresh output name if you change the video list or catalog name.

Exit code 0 means all rows passed. Code 2 means some rows were skipped. Code 1 indicates a setup or output error. If no row passes, only the report is produced.

Share just the catalog files. Large requests may also produce `catalog.2.json` and subsequent parts. Each contains credits, video IDs, timing, Chromaprint fingerprints and acoustic landmarks. The landmarks describe short sound patterns that Studio can look for inside a mix. The recordings and file paths stay with the archive.
