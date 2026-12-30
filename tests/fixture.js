// Original demo recordings. All voices and percussion are synthesized locally.
// Only PCM leaves this function. The analyzer never sees a score or slice map.
function makeDemo(variant = 0) {
  const hz = 44100, beat = hz / 2, length = 8 * beat, tau = 2 * Math.PI;
  const { exp, pow, tanh, min, abs } = Math;
  // Single-cycle wavetable shared by the synths and drums.
  const table = new Float32Array(65536);
  for (let i = 0; i < table.length; i++) table[i] = Math.sin(i * tau / table.length);
  const factor = table.length / tau;
  function sin(x) { return table[(x * factor + .5) & 65535]; }
  const blank = (n = length) => new Float32Array(n);
  const asset = (id, name, pcm) => ({ id, name, pcm });
  let seed = 0x571ca1;
  function noise() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2147483648 - 1;
  }

  // Bass, Rhodes voicing, guitar melody (offset in seconds, MIDI pitch, velocity).
  // Start and finish the record with unrelated phrases around the four cuts.
  const velvet = [
    [34, [53, 56, 60, 61], [[.027, 68, .75], [.27, 65, .55]]],
    [39, [55, 61, 65],     [[.11, 67, .68], [.39, 70, .45]]],
    [37, [53, 56, 60, 63], [[.018, 65, .86], [.305, 68, 1.08]]], // Dbmaj9
    [39, [55, 61, 65, 72], [[.075, 70, .50], [.163, 72, .98], [.40, 67, .48]]],
    [41, [56, 60, 63, 67], [[.008, 72, 1], [.213, 68, .74]], .62], // Fm9
    [36, [52, 58, 63],     [[.012, 67, .89], [.139, 70, .80], [.338, 72, .84]], .76],
    [41, [53, 60, 63, 68], [[.060, 65, .74], [.275, 63, .70]]],
    [32, [55, 60, 65],     [[.035, 60, .90], [.271, 63, .76]]]
  ];
  const reed = [
    [43, [59, 66, 71], [[.01, 78, .8], [.18, 74, .7]]],
    [40, [55, 59, 64], [[.11, 71, .6], [.34, 74, .6]]],
    [45, [61, 64, 67], [[.08, 76, .9]]],
    [38, [54, 57, 64], [[.16, 69, .8], [.36, 73, .8]]]
  ];
  const brass = [
    [30, [46, 49, 54, 58], [[.046, 61, .8]]],
    [35, [45, 51, 54], [[.22, 59, .7], [.335, 63, .6]]],
    [33, [49, 52, 59], [[.03, 64, .65], [.21, 61, .65]]],
    [31, [50, 55, 59], [[.025, 62, .6], [.145, 67, .7]]]
  ];

  function phrase([root, chord, melody, sustain = 1], transpose = 0, color = 0) {
    // Simulate the softer bandwidth of a 22 kHz sampler before conversion.
    const frames = beat / 2, rate = hz / 2, out = blank(frames);
    function play(note, offset, level, decay, kind) {
      const start = Math.round(offset * rate);
      const omega = tau * 440 * pow(2, (note + transpose - 69) / 12) / rate;
      const attack = kind === 0 ? 135 : kind === 1 ? 250 : 65;
      const fall = exp(-1 / (decay * sustain * rate));
      const edgeFall = exp(-1 / (.044 * rate));
      let edge = 1, amp = level;
      for (let j = 0; j < frames - start; j++, amp *= fall, edge *= edgeFall) {
        const x = j * omega;
        let voice;
        if (kind === 0) { // Muted electric bass with a short pick attack
          voice = sin(x) + .32 * sin(2 * x) + (.10 + .18 * edge) * sin(3 * x);
        } else if (kind === 1) { // Tine piano with very slight beating
          voice = sin(x + (.22 + .85 * edge) * sin(2.001 * x))
            + .24 * sin(1.004 * x) + (.1 + .24 * edge) * sin(2 * x)
            + (.11 + color * .08) * edge * sin(6.98 * x);
        } else { // Plucked lead with a touch of vibrato and finger noise
          const p = x + .16 * sin(.00146 * j);
          voice = sin(p) + (.31 + edge * .25) * sin(2 * p)
            + (.12 + edge * .29) * sin(3.01 * p) + edge * .07 * noise();
        }
        out[start + j] += amp * min(1, 2 * j / attack) * voice;
      }
    }
    play(root, .002, .38, .232, 0);
    chord.forEach((n, i) => play(n, .004 + .004 * i, .145, .154 + .031 * i, 1));
    for (const [offset, note, level] of melody) play(note, offset, .36 * level, .113, 2);

    // Small room reflections into a soft tape curve. Taper both edges so cuts
    // play cleanly at arbitrary positions, including in reverse at double speed.
    let peak = 0;
    for (let i = 0; i < frames; i++) {
      const room = (i >= 585 ? .121 * out[i - 585] : 0)
        - (i >= 953 ? .087 * out[i - 953] : 0)
        + (i >= 1657 ? .064 * out[i - 1657] : 0);
      out[i] = tanh(1.32 * out[i] + room + .002 * noise()) * min(1, i / 50, (frames - 1 - i) / 335);
      peak = Math.max(peak, abs(out[i]));
    }
    const chunk = blank(beat);
    for (let i = 0; i < frames; i++) {
      chunk[2 * i] = .61 * out[i] / peak;
      chunk[2 * i + 1] = .305 * (out[i] + (out[i + 1] || 0)) / peak;
    }
    return chunk;
  }

  function record(notes, color, shift = 0) {
    const pcm = blank();
    for (let i = 0; i < 8; i++) {
      const chunk = phrase(notes[i % notes.length], i >= notes.length ? -2 : 0, color);
      for (let j = 0; j < beat; j++) pcm[(i * beat + j + length - shift) % length] = chunk[j];
    }
    if (shift) {
      for (let i = 0; i < 250; i++) {
        pcm[i] *= i / 250;
        pcm[length - 1 - i] *= i / 250;
      }
    }
    return pcm;
  }
  const micro = variant === 2;
  const offset = variant === 1 ? beat / 2 : 0;
  const source = record(velvet, 0, offset);
  const refs = [
    asset('velvet', 'Velvet Keys', source),
    asset('reed', 'Glasshouse', record(reed, 1)),
    asset('brass', 'Low Brass', record(brass, 2))
  ];
  const clean = blank();
  if (micro) {
    // Source position and length are measured in sixteenths. A negative
    // position flips the selected audio. Round each boundary independently
    // because a sixteenth is 5512.5 frames on this clock.
    const shuffle = [
      [15,1], [3,1], [12,1], [-2,1], [21,2], [9,2], [0,1], [30,1],
      [15,1], [28,1], [26,4], [19,1], [9,1], [26,1], [5,1], [10,2],
      [-22,1], [15,1], [12,1], [3,1], [25,1], [8,1], [29,1], [1,1],
      [31,1], [15,1]
    ];
    const frame = n => Math.round(n * beat / 4);
    let step = 0;
    for (const [pos, size] of shuffle) {
      const clip = source.slice(frame(abs(pos)), frame(abs(pos) + size));
      if (pos < 0) clip.reverse();
      const dest = frame(step);
      clean.set(clip.subarray(0, length - dest), dest);
      step += size;
    }
  } else {
    // Independent pitch change is performed by replaying the instruments in
    // a higher key with the original note lengths and amplitude envelopes.
    const raised = variant ? phrase(velvet[4], 3) : null;
    const pattern = variant
      ? ['D', 'B', 'A', 'C+', 'B', '-D', '', 'A*']
      : ['C', 'A', 'C', '-B', 'A', '', 'D', 'D*'];
    pattern.forEach((symbol, step) => {
      if (!symbol) return;
      const start = (symbol.match(/[A-D]/)[0].charCodeAt(0) - 65 + 2) * beat - offset;
      const rate = symbol.endsWith('*') ? 2 : 1;
      for (let j = 0; j < beat / rate; j++) {
        const at = symbol.startsWith('-') ? beat - 1 - j : j * rate;
        clean[step * beat + j] = symbol.endsWith('+') ? raised[j] : source[start + at];
      }
    });
  }

  // Swung eighths, late backbeat, ghost notes and a short open hat over the
  // empty beat. Keep the kit entirely separate from the sampled layer.
  const kit = blank();
  function drum(at, type, level, tail) {
    const first = Math.round(at * hz);
    let prev = 0, low = 0;
    for (let j = 0; j < hz * tail * 7 && first + j < length; j++) {
      const t = j / hz, white = noise(), high = white - prev;
      prev = white;
      low += .53 * (white - low);
      let v;
      if (type === 'kick') {
        const phase = tau * (52 * t + 2.2 * (1 - exp(-t * 59)));
        v = tanh(1.75 * sin(phase)) + .32 * high * exp(-t * 500);
      } else if (type === 'snare') {
        v = .57 * sin(tau * (186 * t + .54 * (1 - exp(-100 * t)))) * exp(-t * 23)
          + .23 * sin(tau * 323 * t) * exp(-t * 32) + .88 * low + .28 * high;
      } else {
        v = high * .76 + .17 * sin(tau * 7320 * t) * sin(tau * 2910 * t);
      }
      kit[first + j] += level * min(1, j / 32) * exp(-t / tail) * v;
    }
  }
  for (const [at, amp] of [[0, 1], [.777, .67], [1, 1], [1.762, .56], [2, 1], [2.395, .48], [2.78, .79], [3, 1], [3.389, .44]]) {
    drum(at, 'kick', .37 * amp, .077);
  }
  for (const at of [.509, 1.51, 2.508, 3.513]) drum(at, 'snare', .256, .064);
  for (const at of [1.385, 2.256, 3.897]) drum(at, 'snare', .079, .035);
  for (let i = 0; i < 8; i++) {
    drum(.5 * i + .003, 'hat', i % 2 ? .075 : .103, .025);
    drum(.5 * i + .269, 'hat', .081, i === 5 || i === 7 ? .073 : .029);
  }
  for (const at of [.142, 1.894, 3.141, 3.897]) drum(at, 'hat', .046, .017);
  const mix = blank();
  for (let i = 0; i < length; i++) mix[i] = clean[i] + .38 * tanh(kit[i] / .38) * min(1, (length - i - 1) / 250);
  const name = micro ? 'Micro Flip' : 'Midnight Flip';
  return { target: asset(micro ? 'micro' : 'flip', name, mix), refs, clean: asset('dry', name + ' (dry)', clean) };
}

exports.makeDemo = makeDemo
