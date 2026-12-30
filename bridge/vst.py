"""One trusted local VST3 effect per process. Input and output never touch disk."""
import json
import math
import os
import re
import sys

# Keep native logging out of the reply pipe, including during import or teardown.
reply = os.fdopen(os.dup(1), 'wb')
os.dup2(2, 1)

try:
    import numpy as np
    from pedalboard import load_plugin
except Exception:
    sys.exit(20)


def parameters(effect):
    blocked = {'__proto__', 'prototype', 'constructor', 'hasOwnProperty', 'toString', 'valueOf',
               'isPrototypeOf', 'toLocaleString', 'propertyIsEnumerable', '__defineGetter__',
               '__defineSetter__', '__lookupGetter__', '__lookupSetter__'}
    result = {}
    for key, param in effect.parameters.items():
        if re.fullmatch(r'[A-Za-z0-9_]{1,128}', key) and key not in blocked:
            result[key] = param
            if len(result) >= 512:
                break
    return result


def controls(params):
    for key, param in params.items():
        value = float(param.raw_value)
        if math.isfinite(value):
            yield dict(key=key, name=str(param.name or key)[:128], label=str(param.label or '')[:48],
                       value=min(1.0, max(0.0, value)))


def bounce(effect, raw):
    if not raw or len(raw) % 4 or len(raw) > 120 * 44100 * 4:
        sys.exit(24)
    frames = len(raw) // 4
    # Pad very short selections so the host can distinguish channels from time.
    audio = np.zeros((2, max(frames, 512)), dtype=np.float32)
    audio[:, :frames] = np.frombuffer(raw, dtype='<i2').reshape(-1, 2).T
    audio *= 1 / 32768
    remaining = frames
    # Some effects buffer a short initial latency. Drain only enough silence to
    # fill that gap, keeping the export aligned with the selected song region.
    for n in range(4):
        block = effect.process(audio, 44100, buffer_size=1024, reset=n == 0)
        if block.ndim != 2 or block.shape[0] != 2:
            sys.exit(24)
        out = block[:, :remaining].T
        if not np.isfinite(out).all():
            sys.exit(24)
        pcm = np.clip(np.rint(out * 32768), -32768, 32767).astype('<i2')
        reply.write(pcm.tobytes())
        remaining -= len(pcm)
        if remaining == 0:
            return
        audio = np.zeros((2, max(remaining, 4096)), dtype=np.float32)
    sys.exit(24)


def main(path, action):
    try:
        effect = load_plugin(path)
        if not effect.is_effect:
            sys.exit(22)
    except Exception:
        sys.exit(21)
    try:
        params = parameters(effect)
        if action == 'inspect':
            reply.write(json.dumps(list(controls(params)), allow_nan=False).encode('ascii'))
            return
        if action != 'bounce':
            sys.exit(23)
        supplied = json.loads(sys.stdin.buffer.readline(128 * 1024))
        for key, value in supplied.items():
            if key not in params or type(value) not in (int, float) or not 0 <= value <= 1:
                sys.exit(23)
            params[key].raw_value = value
    except Exception:
        sys.exit(23)
    try:
        bounce(effect, sys.stdin.buffer.read(120 * 44100 * 4 + 1))
    except Exception:
        sys.exit(24)


if __name__ == '__main__':
    main(*sys.argv[1:])
    reply.close()
