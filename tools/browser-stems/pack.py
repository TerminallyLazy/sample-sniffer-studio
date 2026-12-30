"""Build deterministic, independently verifiable browser shards of Meta's v1-Small.
Run with Python, NumPy and PyTorch. No user recordings or sign-in needed.
SPDX-License-Identifier: MIT
"""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import torch

WEIGHTS = {
    "encoder": "da2aaa09c546e89a4cb7329797e0dc8c7430befb42652e62fe184f6b71b3ceee",
    "separator": "967e9642af28005e741453542be00846cccb0dbd58bff67c0164514f60ebcef3",
}
REVISION = "42d524af9997186360cc6a5dcc227c6100ac178a"
LIMIT = 9 * 1024 * 1024


def pad(x, multiple):
    return -x % multiple


def tensor(name, array):
    if name == "s.decoder.conv_out.weight" or name == "s.decoder.conv_out.bias":
        # Only the mono vocal estimate is used. Stems are drums, bass, other, vocals.
        array = (array[[6, 14]] + array[[7, 15]]) * np.float32(0.5)
    linear = name.endswith(".weight") and array.ndim in (2, 4)
    if linear:
        if array.ndim == 4:
            array = array.transpose(0, 2, 3, 1).reshape(array.shape[0], -1)
        n, k = array.shape
        # Rows are quantized separately in groups of 32 input channels.
        # Transpose so neighbouring outputs are contiguous for SIMD.
        groups = np.pad(array, ((0, pad(n, 8)), (0, pad(k, 32)))).reshape(n + pad(n, 8), -1, 32)
        scales = np.maximum(np.abs(groups).max(axis=2), np.float32(1e-12))
        values = np.rint((groups / scales[:, :, None]) * 127).clip(-127, 127)
        packed = values.reshape(len(groups), -1).T.astype("i1").tobytes()
        return [len(groups), groups.shape[1] * 32], packed + scales.T.astype("<f4").tobytes()
    if array.ndim == 1 and name.endswith(".bias"):
        array = np.pad(array, (0, pad(len(array), 8)))
    return [], array.astype("<f4").tobytes()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("weights", type=Path)
    ap.add_argument("output", type=Path)
    ap.add_argument("--manifest", type=Path, default=Path("src/stems/manifest.json"))
    args = ap.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    manifest = {"revision": REVISION, "shards": []}
    chunk = bytearray()
    items = []

    def flush():
        if not chunk:
            return
        digest = hashlib.sha256(chunk).hexdigest()
        (args.output / digest).write_bytes(chunk)
        manifest["shards"].append([digest, len(chunk), list(items)])
        items.clear()
        chunk.clear()

    for part, digest in WEIGHTS.items():
        name = f"stem-fission-v1-Small-{part}-{digest[:8]}.pt"
        path = args.weights / name
        with path.open("rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest() != digest:
                raise SystemExit("Wrong checkpoint. Get the pinned Meta release from " +
                                 f"https://huggingface.co/facebook/stem-fission/resolve/{REVISION}/{name}")
        state = torch.load(path, map_location="cpu", weights_only=True, mmap=True)
        for key, t in state.items():
            label = part[0] + "." + key
            dims, data = tensor(label, t.numpy())
            assert len(data) <= LIMIT and len(data) % 4 == 0
            if len(chunk) + len(data) > LIMIT:
                flush()
            items.append([label, len(data), *dims])
            chunk += data
        flush()
    args.manifest.write_text(json.dumps(manifest, separators=(",", ":")) + "\n")
    print(len(manifest["shards"]), "shards", sum(r[1] for r in manifest["shards"]), "bytes")


if __name__ == "__main__":
    main()
