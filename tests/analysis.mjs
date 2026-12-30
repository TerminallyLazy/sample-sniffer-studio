import { makeDemo } from './fixture.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Worker } from 'node:worker_threads'

const read = name => readFileSync(new URL('../src/' + name + '.js', import.meta.url), 'utf8')
const analyzer = read('analysis')
const analyze = Function(analyzer + '\nreturn analyze')()
const sr = 44100
const demos = [makeDemo(), makeDemo(1)]
const cases = [
  { offset: 1, order: ['C', 'A', 'C', '-B', 'A', '', 'D', 'D*'] },
  { offset: 0.75, order: ['D', 'B', 'A', 'C+', 'B', '-D', '', 'A*'] }
]
const remap = (a, id) => ({ pcm: a.pcm, name: 'untitled', id })
const nearest = (r, c) => r.slices.find(s => s.id === c.slice)

for (const [i, example] of demos.entries()) {
  const { order, offset } = cases[i]
  const refs = example.refs.map((a, j) => remap(a, 'r' + j)).reverse()
  for (const kind of ['clean', 'target']) {
    test('Fixture ' + (i + 1) + ', ' + (kind === 'clean' ? 'dry' : 'with drums'), t => {
      const values = []
      const result = analyze(remap(example[kind], 'x'), refs, {}, x => values.push(x))
      const { clips, slices, bpm, events } = result
      assert.equal(bpm, 120)
      assert.equal(values.at(-1), 1)
      assert.ok(values.every((p, j) => p >= (values[j - 1] ?? 0) && p <= 1))
      assert.deepEqual(events.map(id => clips.find(c => c.id === id)), clips)
      assert.equal(new Set(events).size, events.length)
      assert.equal(slices.length, 4)
      assert.equal(clips.length, order.filter(Boolean).length)
      let worst = 0
      const check = (actual, expected) => {
        const err = Math.abs(actual - expected)
        worst = Math.max(worst, err)
        assert.ok(err <= 0.05, 'Expected ' + expected + ' s, got ' + actual + ' s')
      }
      const identities = new Map()
      for (const [step, symbol] of order.entries()) {
        const at = step / 2
        const hit = clips.find(c => Math.abs(c.at - at) <= 0.05)
        if (!symbol) {
          assert.ok(clips.every(c => {
            const s = nearest(result, c)
            return c.at >= at + 0.5 || c.at + (s.end - s.start) / c.rate <= at
          }), 'No sampled layer under drum break')
          continue
        }
        assert.ok(hit, 'Missing placement on beat ' + (step + 1))
        const s = nearest(result, hit)
        const letter = symbol.match(/[A-D]/)[0]
        const sourceStart = offset + 'ABCD'.indexOf(letter) / 2
        assert.equal(s.asset, 'r0')
        check(s.start, sourceStart)
        check(s.end, sourceStart + 0.5)
        check(hit.at, at)
        assert.equal(hit.reverse, symbol.startsWith('-'))
        assert.equal(hit.pitch, symbol.endsWith('+') ? 3 : 0)
        assert.equal(hit.rate, symbol.endsWith('*') ? 2 : 1)
        check(hit.at + (s.end - s.start) / hit.rate, at + 0.5 / hit.rate)
        assert.equal(hit.alternatives.length, 0)
        assert.ok(hit.score > 0 && hit.score <= 1)
        if (identities.has(letter)) assert.equal(hit.slice, identities.get(letter))
        identities.set(letter, hit.slice)
      }
      assert.deepEqual([...identities.values()].sort(), ['A', 'B', 'C', 'D'])
      assert.deepEqual(slices.map(s => s.id), ['A', 'B', 'C', 'D'])
      assert.ok(slices.every((s, k) => !k || s.start > slices[k - 1].start))
      t.diagnostic('7/7, no extras or ambiguous matches. Maximum boundary error ' +
        (1000 * worst).toFixed(2) + ' ms.')
    })
  }
  test('Fixture ' + (i + 1) + ' rejects distractors without a matching reference', () => {
    assert.equal(analyze(example.target, refs.slice(0, 2)).clips.length, 0)
  })
}

const { target, refs } = demos[0]
test('No references reuses earlier excerpts, without matching a slice to itself', () => {
  const r = analyze(target, [])
  assert.ok(r.slices.every(s => s.asset === target.id))
  const first = r.clips.find(c => c.at === 0)
  const repeat = r.clips.find(c => c.at === 1)
  assert.ok(first && repeat && first.slice === repeat.slice)
  assert.ok(repeat.score > 0.8)
  assert.equal(nearest(r, repeat).start, 0)
  for (const c of r.clips.filter(x => x.score > 0)) {
    assert.ok(nearest(r, c).end <= c.at, 'Repeated excerpts predate their use')
  }
})
test('Focused search respects range, and exposes ambiguous source alternatives', () => {
  const r = analyze(target, [refs[0], remap(refs[0], 'copy')], { start: 1, end: 2, bpm: 120 })
  assert.deepEqual(r.clips.map(c => c.at), [1, 1.5])
  for (const c of r.clips) {
    assert.equal(c.alternatives.length, 1)
    const alt = nearest(r, c.alternatives[0])
    assert.equal(alt.asset, 'copy')
    assert.equal(alt.start, nearest(r, c).start)
  }
})
test('Two sources can contribute to the same arrangement', () => {
  const pair = refs.slice(0, 2)
  const pcm = new Float32Array(sr)
  pcm.set(pair[0].pcm.subarray(sr, sr * 1.5))
  pcm.set(pair[1].pcm.subarray(0, sr / 2), sr / 2)
  const r = analyze({pcm, id:'pair'}, pair, {bpm:120})
  assert.deepEqual(r.clips.map(c => nearest(r, c).asset), pair.map(a => a.id))
})
test('Silence and a short empty selection produce no matches', () => {
  const silence = {pcm: new Float32Array(sr), id:'silence'}
  for (const library of [[], refs]) assert.deepEqual(analyze(silence, library).clips, [])
  assert.deepEqual(analyze(target, refs, {start: 2, end: 2}).clips, [])
})
test('Terminating the analysis worker during a search prevents final output', async () => {
  const code = `
    const {parentPort, workerData} = require('node:worker_threads')
    ${analyzer}
    const r = analyze(workerData.target, workerData.refs, {}, p => parentPort.postMessage(p))
    parentPort.postMessage(r)
  `
  const worker = new Worker(code, { eval: true, workerData: {target, refs} })
  const log = []
  await new Promise((resolve, reject) => {
    worker.on('error', reject)
    worker.on('message', p => {
      log.push(p)
      if (p > 0.35) worker.terminate().then(resolve, reject)
    })
  })
  assert.ok(log.some(p => p > 0.35))
  assert.ok(log.every(p => typeof p === 'number' && p < 1))
})

// Each row contains a source sixteenth-note index, a length in sixteenths
// and an optional reversal. Neither the score nor the tempo goes to analyze().
const fragments = [
  [15,1], [3,1], [12,1], [2,1,true], [21,2], [9,2], [0,1], [30,1],
  [15,1], [28,1], [26,4], [19,1], [9,1], [26,1], [5,1], [10,2],
  [22,1,true], [15,1], [12,1], [3,1], [25,1], [8,1], [29,1], [1,1],
  [31,1], [15,1]
]
const microDemo = makeDemo(2)
for (const drums of [false, true]) {
  test('Shuffled sixteenth, eighth and quarter chops ' + (drums ? 'with drums' : 'dry'), t => {
    const pcm = new Float32Array(4 * sr)
    const frame = step => Math.round(step * sr / 8)
    let step = 0
    const expected = fragments.map(([x, n, reverse = false]) => {
      const part = refs[0].pcm.slice(frame(x), frame(x + n))
      if (reverse) part.reverse()
      const at = step / 8
      pcm.set(part.subarray(0, pcm.length - frame(step)), frame(step))
      step += n
      return { at, start: x / 8, end: (x + n) / 8, reverse }
    })
    assert.equal(step, 32)
    if (drums) {
      for (let i = 0; i < pcm.length; i++) pcm[i] += target.pcm[i] - demos[0].clean.pcm[i]
    }
    const audio = drums ? microDemo.target : microDemo.clean
    assert.equal(microDemo.target.name, 'Micro Flip')
    assert.equal(audio.pcm.length, pcm.length)
    assert.ok(audio.pcm.every((x, i) => Math.abs(x - pcm[i]) < 1e-6))
    const r = analyze(audio, microDemo.refs)
    assert.equal(r.bpm, 120)
    const ids = new Map()
    let worst = 0, micro = 0
    for (const c of r.clips) {
      const s = nearest(r, c)
      const wanted = expected.find(e => Math.abs(e.at - c.at) < 0.02)
      assert.ok(wanted, 'Unexpected hit at ' + c.at)
      assert.equal(s.asset, refs[0].id)
      assert.equal(c.rate, 1)
      assert.equal(c.pitch, 0)
      assert.equal(c.reverse, wanted.reverse)
      const error = Math.max(Math.abs(c.at - wanted.at), Math.abs(s.start - wanted.start),
                             Math.abs(s.end - wanted.end))
      assert.ok(error < 0.02, 'Wrong fragment at ' + c.at)
      worst = Math.max(worst, error)
      const sourceRange = wanted.start + '/' + wanted.end
      if (ids.has(sourceRange)) assert.equal(ids.get(sourceRange), s.id)
      ids.set(sourceRange, s.id)
      if (wanted.end - wanted.start === 0.125) micro++
    }
    assert.ok(r.clips.length >= (drums ? 24 : 26))
    assert.equal(new Set(r.clips.map(c => c.at)).size, r.clips.length)
    t.diagnostic(r.clips.length + '/26 total, ' + micro +
      '/22 sixteenths, no extras. Maximum boundary error ' + (1000 * worst).toFixed(2) + ' ms.')
  })
}
