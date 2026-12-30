"""Quantize the open MiniLM encoder for local tool selection. SPDX-License-Identifier: MIT"""
import argparse
import hashlib
import json
import struct
from pathlib import Path

import numpy as np

from pack import tensor

REV = "1110a243fdf4706b3f48f1d95db1a4f5529b4d41"
FILES = {"model.safetensors": "53aa51172d142c89d9012cce15ae4d6cc0ca6895895114379cacb4fab128d9db",
         "vocab.txt": "07eced375cec144d27c900241f3e339478dec958f92fddbc551f295c992038a3"}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("weights", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    for name, expected in FILES.items():
        if hashlib.sha256((args.weights / name).read_bytes()).hexdigest() != expected:
            raise SystemExit("Get the pinned MiniLM release at https://huggingface.co/"
                             f"sentence-transformers/all-MiniLM-L6-v2/resolve/{REV}/{name}")
    raw = (args.weights / "model.safetensors").read_bytes()
    start = struct.unpack("<Q", raw[:8])[0] + 8
    header = json.loads(raw[8:start])
    manifest = {"revision": REV, "shards": []}
    chunk = bytearray()
    items = []

    def data(name):
        record = header[name]
        assert record["dtype"] == "F32"
        offset = start + record["data_offsets"][0]
        return np.ndarray(record["shape"], dtype="<f4", buffer=raw, offset=offset)

    def flush():
        digest = hashlib.sha256(chunk).hexdigest()
        (args.output / digest).write_bytes(chunk)
        manifest["shards"].append([digest, len(chunk), list(items)])
        items.clear()
        chunk.clear()

    def emit(key, value):
        dims, value = tensor(key, value) if isinstance(value, np.ndarray) else ([], value)
        assert len(value) <= 8388608
        if len(chunk) + len(value) > 8388608:
            flush()
        items.append([key, len(value), *dims])
        chunk.extend(value)

    emit("vocab", (args.weights / "vocab.txt").read_bytes())
    word = data("embeddings.word_embeddings.weight")
    scales = np.maximum(np.abs(word).max(axis=1), np.float32(1e-12)) / 127
    codes = np.rint(word / scales[:, None]).clip(-127, 127).astype("i1")
    for i in range(2):
        emit("tokens" + str(i), codes[i*16000:(i+1)*16000].tobytes())
    emit("scales", scales)
    emit("positions", data("embeddings.position_embeddings.weight")[:256]
         + data("embeddings.token_type_embeddings.weight")[0])
    for field in ["weight", "bias"]:
        emit("embedding." + field, data("embeddings.LayerNorm." + field))
        for i in range(6):
            prefix = f"encoder.layer.{i}."
            qkv = [data(prefix + "attention.self." + key + "." + field) for key in ("query", "key", "value")]
            emit(f"{i}.qkv.{field}", np.concatenate(qkv))
            for name, key in [("attention.output.dense", "att"), ("attention.output.LayerNorm", "norm"),
                              ("intermediate.dense", "ff"), ("output.dense", "proj"), ("output.LayerNorm", "final")]:
                emit(f"{i}.{key}.{field}", data(f"{prefix}{name}.{field}"))
    flush()
    Path("src/investigator/manifest.json").write_text(json.dumps(manifest, separators=(",", ":")) + "\n")
    print(len(manifest["shards"]), "shards", sum(r[1] for r in manifest["shards"]), "bytes")


if __name__ == "__main__":
    main()
