#!/bin/bash
# User-invoked installer. No helper route can run this script.
set -euo pipefail
umask 077
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
unset PYTHONHOME PYTHONPATH OPENAI_API_KEY CODEX_API_KEY CODEX_ACCESS_TOKEN SNIFFER_TOKEN
root="$HOME/.config/sample-sniffer/stem-fission"
echo "Sample Sniffer · Stem Fission v1-Small"
if [ "$(uname -m)" != arm64 ] || [ "$(sw_vers -productVersion | cut -d. -f1)" -lt 14 ]; then
  echo "The local model needs an Apple silicon Mac running macOS 14 or later. The regular scan still works." >&2
  exit 1
fi
python=''
if command -v uv >/dev/null; then
  python=$(uv python find --no-project --no-python-downloads 3.12 2>/dev/null || true)
fi
for candidate in "$python" python3.12 python3.13 /opt/homebrew/opt/python@3.12/bin/python3.12 /opt/homebrew/opt/python@3.13/bin/python3.13 python3; do
  if [ -n "$candidate" ] && "$candidate" -I -c 'import platform,sys;sys.exit(not ((3,12)<=sys.version_info[:2]<=(3,13) and platform.machine()=="arm64"))' 2>/dev/null; then
    python="$candidate"
    break
  fi
  python=''
done
if [ -z "$python" ]; then
  echo "Install Python 3.12 for Apple silicon from python.org, then open this file again." >&2
  exit 1
fi
echo "Checking the isolated Python environment and 1.8 GB of model weights…"
mkdir -p "$(dirname "$root")"
if [ -L "$root" ] || { [ -e "$root" ] && [ ! -f "$root/.sniffer-model" ]; }; then
  echo "An existing folder occupies $root. Move it aside before setting up Stem Fission." >&2
  exit 1
fi
mkdir -p "$root"
touch "$root/.sniffer-model"
stage=$(mktemp -d "$root/.setup.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
fetch() {
  local url=$1 dest=$2 sum=$3
  if [ -s "$dest" ] && [ "$(shasum -a 256 "$dest" | cut -d' ' -f1)" = "$sum" ]; then return; fi
  curl -q --fail --show-error --progress-bar --location --proto '=https' --proto-redir '=https' --retry 3 --connect-timeout 30 "$url" -o "$stage/part"
  if [ "$(shasum -a 256 "$stage/part" | cut -d' ' -f1)" != "$sum" ]; then
    echo "The download did not pass its checksum. Run setup again." >&2
    exit 1
  fi
  mv "$stage/part" "$dest"
}
source_rev=68b464ecb92f6d6b60747e52a46279b77e401db5
model_rev=42d524af9997186360cc6a5dcc227c6100ac178a
if [ ! -x "$root/bin/python3" ] || [ ! -f "$root/ready.json" ] ||
   ! "$root/bin/python3" -IB -c 'import stem_fission,numpy,torch,torchaudio' >/dev/null 2>&1; then
  "$python" -I -m venv "$root"
  echo "Installing Meta’s inference code and PyTorch for Sample Sniffer…"
  fetch "https://codeload.github.com/facebookresearch/stem-fission/tar.gz/$source_rev" "$stage/stem-fission.tar.gz" 57abb66bbab21e3f0529624c69f0c5c0b2748783896b0031d6063d096275682f
  "$root/bin/python3" -I -m pip --isolated install --disable-pip-version-check --no-cache-dir --quiet --index-url https://pypi.org/simple \
    torch==2.16.0 torchaudio==2.11.1 torchcodec==1.0.0 numpy==2.6.0 "$stage/stem-fission.tar.gz"
fi
mkdir -p "$root/weights"
weight() {
  local name="stem-fission-v1-Small-$1.pt"
  fetch "https://huggingface.co/facebook/stem-fission/resolve/$model_rev/$name" "$root/weights/$name" "$2"
}
weight encoder-da2aaa09 da2aaa09c546e89a4cb7329797e0dc8c7430befb42652e62fe184f6b71b3ceee
weight separator-967e9642 967e9642af28005e741453542be00846cccb0dbd58bff67c0164514f60ebcef3
echo "Testing local separation…"
"$root/bin/python3" -IB - "$stage/ready.json" <<'CHECK'
import json, sys
from pathlib import Path
import torch
from stem_fission import StemSeparator

device = "mps" if torch.backends.mps.is_available() else "cpu"
model = StemSeparator.from_pretrained("v1-Small", stems=["vocals"], device=device,
                                     weights_dir=Path(sys.prefix) / "weights", quality="medium")
out = model.separate(torch.zeros(1, 44100), 44100)["vocals"]
if out.shape != (2, 44100) or not torch.isfinite(out).all():
    raise SystemExit("The local model could not separate audio.")
Path(sys.argv[1]).write_text(json.dumps({"model": "v1-Small", "version": 1, "device": device}))
print("Ready on " + ("Apple GPU" if device == "mps" else "CPU") + ".")
CHECK
mv "$stage/ready.json" "$root/ready.json"
echo "Start a new scan in Sample Sniffer. Both studios share this installation."
