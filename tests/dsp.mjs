import { makeDemo } from './fixture.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/dsp.js', import.meta.url), 'utf8');
const {clipDuration, renderClip, renderMix, encodeWav} = Function(source +
  '\nreturn {clipDuration, renderClip, renderMix, encodeWav}')();

const sr = 44100;
const sine = (hz, size = sr / 2) =>
  Float32Array.from({length:size}, (_, i) => Math.sin(2 * Math.PI * hz * i / sr) * 0.65);
const assets = [{id:'keys', pcm:sine(440)}];
const slices = [{id:'C', asset:'keys', start:0, end:0.5}];
const base = {id:'first', slice:'C', at:0, rate:1, pitch:0, gain:1, reverse:false, fade:0};
const cut = options => renderClip(assets, slices, {...base, ...options});
const mix = (clips, start = 0, end = 2) => renderMix(assets, slices, clips, start, end);
const rms = pcm => Math.sqrt(pcm.reduce((v, x) => v + x * x, 0) / pcm.length);

function estimateFrequency(pcm) {
  const crossings = [];
  for (let i = 2; i < pcm.length - 1; i++) {
    if (pcm[i - 1] < 0 && pcm[i] >= 0) {
      crossings.push(i - 1 + pcm[i - 1] / (pcm[i - 1] - pcm[i]));
    }
  }
  return (crossings.length - 1) * sr / (crossings.at(-1) - crossings[0]);
}

test('Trim from source edges first, reverse, then apply linear gain and fades', () => {
  const original = assets[0].pcm.slice();
  const clip = {...base, trimStart:0.05, trimEnd:0.10, reverse:true, gain:0.5};
  const expected = original.slice(sr * 0.05, sr * 0.40).reverse().map(x => x / 2);
  assert.deepEqual(cut(clip), expected);
  assert.equal(clipDuration(slices, clip), expected.length / sr);
  const faded = cut({...clip, fade:0.01});
  assert.equal(Math.abs(faded[0]), 0);
  assert.equal(Math.abs(faded.at(-1)), 0);
  assert.equal(faded[441], expected[441]);
  assert.deepEqual(assets[0].pcm, original);
  assert.equal(cut({trimStart:0.51}).length, 0);
});

test('Rate changes pitch and duration. Independent retuning preserves duration.', t => {
  for (const [rate,pitch] of [[1,3],[1,-7],[2,0],[0.5,0],[2,-12],[0.5,12],[1.25,5]]) {
    const pcm = cut({rate,pitch});
    const expected = 440 * rate * 2 ** (pitch / 12);
    const measured = estimateFrequency(pcm);
    assert.equal(pcm.length, Math.round(sr / 2 / rate));
    assert.ok(Math.abs(1200 * Math.log2(measured / expected)) < 2, 'less than two cents off');
    assert.ok(rms(pcm) > 0.42 && rms(pcm) < 0.49);
    t.diagnostic('Rate ' + rate + ', semitones ' + pitch + ' → ' + measured.toFixed(2) +
                 ' Hz, ' + (1000 * pcm.length / sr) + ' ms');
    const reference = pcm.slice();
    pcm.fill(0);
    assert.deepEqual(cut({rate,pitch}), reference, 'no cache mutation through output');
  }
});

test('Faster playback suppresses high frequencies that would alias', () => {
  const high = renderClip([{id:'keys',pcm:sine(17000)}], slices, {...base, rate:2});
  assert.ok(rms(high) < 0.01);
});

test('No filter or pitch-shifter bleed in silent slices, including very short cuts', () => {
  const guarded = sine(400, sr);
  for (const n of [1,3,15,24,51,100,2000,15237]) {
    const start = sr / 2;
    guarded.fill(0, start, start + n);
    for (const rate of [0.5,1,2.1]) {
      const pcm = renderClip([{id:'keys', pcm:guarded}],
        [{...slices[0], start: start/sr, end: (start + n)/sr}],
        {...base, rate, pitch:3, reverse:true});
      assert.equal(pcm.length, Math.round(n / rate));
      assert.ok(pcm.every(x => x === 0));
    }
  }
});

test('Repeat a region, reverse only the second copy, export, undo, and reopen', () => {
  const seq = [base,{...base, id:'second', at:1}];
  const original = mix(seq);
  assert.deepEqual(original.slice(0,sr/2),assets[0].pcm);
  assert.deepEqual(original.slice(sr,sr*1.5),assets[0].pcm);
  assert.ok(original.slice(sr/2,sr).every(x => x === 0));
  const edit = [seq[0],{...seq[1],reverse:true}];
  const updated = mix(edit);
  assert.deepEqual(updated.slice(0,sr), original.slice(0,sr));
  assert.deepEqual(updated.slice(sr,sr*1.5), assets[0].pcm.slice().reverse());
  const a = encodeWav(original), b = encodeWav(updated);
  assert.notDeepEqual(a,b);
  assert.deepEqual(encodeWav(mix(JSON.parse(JSON.stringify(edit)))), b);
  assert.deepEqual(encodeWav(mix(seq)),a);
  assert.deepEqual(mix(edit,0.15,1.25),updated.slice(sr * 0.15,sr * 1.25));
  assert.throws(() => renderMix([],slices,seq,0,2), /Relink/);
});

test('Solo and mute affect the output mix only. Sum before clipping.', () => {
  const solo = {...base, solo:true, at:1};
  assert.ok(mix([base,solo]).slice(0,sr).every(x => x === 0));
  assert.deepEqual(mix([base,solo]).slice(sr,sr*1.5),cut());
  assert.ok(mix([{...base,mute:true}]).every(x => x === 0));
  assert.deepEqual(cut({mute:true}),cut());
  assert.deepEqual(mix([base,base],0,0.5),cut().map(x=>Math.max(-1,Math.min(1,2*x))));
  assert.ok(mix([]).every(x => x === 0));
});

test('WAV is mono, signed 16-bit, 44100 Hz PCM with the correct payload size', () => {
  const pcm = new Float32Array([-2,-1,-0.5,0,0.5,1,2]);
  const bytes = encodeWav(pcm);
  const buffer = Buffer.from(bytes);
  assert.equal(buffer.length,44+2*pcm.length);
  assert.equal(buffer.toString('ascii',0,4),'RIFF');
  assert.equal(buffer.toString('ascii',8,12),'WAVE');
  assert.equal(buffer.readUInt32LE(4),buffer.length - 8);
  assert.equal(buffer.readUInt16LE(20),1);
  assert.equal(buffer.readUInt16LE(22),1);
  assert.equal(buffer.readUInt32LE(24),sr);
  assert.equal(buffer.readUInt16LE(34),16);
  assert.equal(buffer.readUInt32LE(40),2*pcm.length);
  assert.deepEqual(Array.from({length:pcm.length}, (_,i) => buffer.readInt16LE(44+2*i)),
    [-32768,-32768,-16384,0,16384,32767,32767]);
});

test('End to end: render the analyzed demo without the target and leave the drums out', t => {
  const analyzer = readFileSync(new URL('../src/analysis.js', import.meta.url), 'utf8');
  const analyze = Function(analyzer + '\nreturn analyze')();
  const {refs, clean, target} = makeDemo();
  for (const input of [clean,target]) {
    const {slices:found, clips} = analyze(input, refs);
    const pcm = renderMix(refs,found,clips,0,4);
    const wav = encodeWav(pcm);
    const raw = new DataView(wav);
    let error = 0, energy = 0;
    for (let i = 0; i < pcm.length; i++) {
      const sample = raw.getInt16(44 + 2*i, true) / 32768;
      error += (sample - clean.pcm[i]) ** 2;
      energy += clean.pcm[i] ** 2;
    }
    const snr = 10 * Math.log10(energy/error);
    t.diagnostic((input === clean ? 'Clean' : 'Drums') + ': exported WAV vs dry layer ' +
      snr.toFixed(1) + ' dB signal-to-error ratio');
    assert.ok(snr > 20);
    assert.ok(pcm.slice(2.5*sr,3*sr).every(x => x === 0));
    assert.ok(pcm.slice(3.75*sr).every(x => x === 0));
    assert.ok(target.pcm.slice(2.5*sr,3*sr).some(x => Math.abs(x) > 0.1));
  }
});
