# Sample Sniffer browser tools

Stem Fission separates the vocals from a mono recording. Subtract the estimate from the mix for a backing track. MiniLM embeds an analysis request and ranks a small set of supported measurements. A task score measures text similarity. It says nothing about the strength of an audio match.

The live studio loads the models in the browser. It needs no installer. These instructions are for developers who want to build their own copy of the inference tools.

## Run the example

Use Node.js 22.13 or later, Python 3.11 or later, NumPy and PyTorch. The supplied WebAssembly module requires SIMD. To rebuild it, install Zig 0.14.1 and run `sh tools/browser-stems/build.sh`.

1. In `weights/` place the two [Stem Fission checkpoints](https://huggingface.co/facebook/stem-fission/tree/42d524af9997186360cc6a5dcc227c6100ac178a), `stem-fission-v1-Small-encoder-da2aaa09.pt` and `stem-fission-v1-Small-separator-967e9642.pt`.
2. Put `model.safetensors` and `vocab.txt` from [all-MiniLM-L6-v2](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/tree/1110a243fdf4706b3f48f1d95db1a4f5529b4d41) in `weights/`.
3. Run the following in the root of this package.

```sh
python3 tools/browser-stems/pack.py weights dist/models
python3 tools/browser-stems/pack_text.py weights dist/models
node tools/browser-stems/intent-index.mjs dist/models
node tools/browser-stems/example.mjs
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open [the example](http://127.0.0.1:8000/browser-tools.html). Use a recording you have on your device. The example plays the estimated vocals for the first eight seconds. It pads shorter excerpts with silence.

On an HTTPS host serve the example and the model parts at the root of one origin. A request for `/models/<sha256>` must return the exact bytes named by the corresponding manifest. No inference service, package CDN, telemetry or paid key is required. The browser checks SHA-256 both on first use and when reading the cache.

## Runtime

- `src/stems/worker.js` handles one task at a time. Start a fresh worker per investigation or embedding. Send `{task:"intent", question}` to rank tasks. For audio, send `{task:"open"}` and wait for `ready` before sending `{task:"separate", pcm}` with a mono 44.1 kHz Float32Array of 0.5 to 64 seconds. The reply contains `vocals`. Terminate the worker to cancel a job or release resources.
- For long recordings, advance the input by 56 seconds and trim four seconds on both sides of each internal seam. The eight-second model window advances four seconds at a time. Aligning each section on this grid keeps the same context as a continuous run.
- The runtime uses 8-bit weights with block scales and 32-bit calculations. It stores certain intermediate activations in half precision. Hardware WebGPU is preferable. The WebAssembly fallback is much slower. Large files require ample memory.
- `src/modelClient.ts` and `src/investigator/run.ts` show the studio integration. They depend on the studio UI and measurement tools. The standalone example uses the inference worker directly.
- The studio counts actual matches separately from fingerprint leads. Verify the original mix against the reference. Separated estimates can contain leakage and artifacts.

## Licenses

The browser tools are MIT licensed. See LICENSE. The [Meta Stem Fission model and reference implementation](https://github.com/facebookresearch/stem-fission) use the MIT license. The MiniLM model uses Apache 2.0. Both license texts are included in `src/assets`. This distribution adapts the original models to a local runtime with quantized tensors and a mono vocal projection. It includes prepared task vectors and no model checkpoints or music.
