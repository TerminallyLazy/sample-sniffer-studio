"""One offline, bounded, mono PCM request. Never decode a path supplied by the client."""

import json
import sys
from pathlib import Path

RATE = 44100
ROOT = Path(sys.prefix)


def offline(event, _args):
    # Torch Hub normally tries to download absent weights automatically.
    if event in ("socket.connect", "socket.getaddrinfo"):
        raise RuntimeError("Run Set Up Stem Fission.command to repair the model.")


def main():
    data = bytearray(sys.stdin.buffer.read(RATE * 4 * 64 + 1))
    if not RATE * 2 <= len(data) <= RATE * 4 * 64 or len(data) % 4 or sys.byteorder != "little":
        raise ValueError("Expected mono float32 little-endian PCM.")
    sys.addaudithook(offline)
    import torch
    from stem_fission import StemSeparator

    torch.set_num_threads(6)
    torch.set_num_interop_threads(2)
    audio = torch.frombuffer(data, dtype=torch.float32).unsqueeze(0)
    if not torch.isfinite(audio).all():
        raise ValueError("Non-finite audio.")
    receipt = json.loads((ROOT / "ready.json").read_text())
    device = receipt["device"]
    if device not in ("mps", "cpu") or receipt["model"] != "v1-Small" or receipt["version"] != 1:
        raise ValueError("Unexpected model installation.")
    model = StemSeparator.from_pretrained(
        "v1-Small", stems=["vocals"], device=device, weights_dir=ROOT / "weights", quality="medium"
    )
    vocals = model.separate(audio, RATE)["vocals"].mean(dim=0)
    if vocals.numel() != audio.numel() or not torch.isfinite(vocals).all():
        raise ValueError("Incomplete vocal estimate.")
    sys.stdout.buffer.write(vocals.contiguous().numpy().tobytes())


if __name__ == "__main__":
    main()
