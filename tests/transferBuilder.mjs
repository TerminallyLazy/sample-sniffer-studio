import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {stripTypeScriptTypes} from 'node:module'
import {catalogLabel} from '../tools/transfer-catalog/inputs.mjs'

const cli = fileURLToPath(new URL('../tools/transfer-catalog/build.mjs', import.meta.url))
const source = file => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8')
const {readTransferPack, expandSignature, makeLandmarks} = Function([
  source('recordingCodec.js'), source('landmarks.js'), stripTypeScriptTypes(source('transferPack.ts')),
  'return {readTransferPack,expandSignature,makeLandmarks}'
].join('\n'))()
const options = {skip:spawnSync('ffmpeg', ['-version']).status !== 0 && 'FFmpeg is required for the offline builder'}
const read = path => JSON.parse(readFileSync(path, 'utf8'))

// A local PCM noise signal, with a selectable change after the 120 s mark.
function noise(seconds, seed = 42, changeTail = false) {
  const samples = Math.round(seconds * 11025)
  const data = Buffer.alloc(44 + samples * 2)
  data.write('RIFF')
  data.writeUInt32LE(data.length - 8, 4)
  data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20)
  data.writeUInt16LE(1, 22)
  data.writeUInt32LE(11025, 24)
  data.writeUInt32LE(22050, 28)
  data.writeUInt16LE(2, 32)
  data.writeUInt16LE(16, 34)
  data.write('data', 36)
  data.writeUInt32LE(samples * 2, 40)
  if (seed) for (let i = 0; i < samples; i++) {
    if (changeTail && i === 120 * 11025) seed = 123
    seed = Math.imul(seed, 1664525) + 1013904223 | 0
    data.writeInt16LE(seed >> 17, 44 + i * 2)
  }
  return data
}

function workspace(t, entries) {
  const root = mkdtempSync(join(tmpdir(), 'sniffer-builder-'))
  t.after(() => rmSync(root, {recursive:true, force:true}))
  const folder = join(root, 'media'), input = join(root, 'request.json'), out = join(root, 'catalog.json')
  mkdirSync(folder)
  writeFileSync(input, JSON.stringify({format:'studio-request-1', name:'Test archive', date:'2026-01-01', entries}))
  const run = (status, ...args) => {
    const result = spawnSync(process.execPath, [cli, input, folder, out, ...args], {encoding:'utf8'})
    assert.equal(result.status, status, result.stderr + result.stdout)
    return status === 1 ? result.stderr : read(out + '.report.json')
  }
  return {folder, input, out, run}
}

test('catalog names distinguish partial deliveries and stay within the Studio limit', () => {
  const base = 'Archive'.repeat(14)
  assert.equal(catalogLabel(base, true, 'A1234567890', 1), base)
  assert.equal(catalogLabel(base, true, 'B1234567890', 2), base.slice(0, 96) + ' · 2')
  assert.equal(catalogLabel(base, false, 'C1234567890', 3), base.slice(0, 86) + ' · C1234567890')
  assert.equal(catalogLabel('a'.repeat(85) + '🎧', false, 'A1234567890', 1), 'a'.repeat(85) + ' · A1234567890')
})

test('full-length sound survives pack import, resume rechecks changed files and protects prior output', options, t => {
  const {folder, out, run} = workspace(t, [
    {video:'A1234567890', title:'Noise', seconds:133, artist:''},
    {video:'B1234567890', title:'Noise B', seconds:10, artist:'Studio', file:'private/take.wav', version:'recording'}
  ])
  const first = join(folder, 'A1234567890.WAV')
  const pcm = noise(133.25)
  writeFileSync(first, pcm)
  const partial = run(2, '--version', 'upload')
  assert.deepEqual(partial.rows.map(r => r.status), ['measured', 'missing'])
  const initial = readTransferPack(read(out)).records[0]
  assert.equal(read(out).name, 'Test archive · A1234567890')
  assert.equal(initial.version, 'upload')
  assert.equal(initial.artist, 'Unknown artist')
  assert.equal(initial.seconds, Math.round(133.25 * 11025) / 11025)
  assert.ok(initial.frames * 1365 / 11025 > 130)
  assert.ok(initial.landmarks?.length)
  assert.equal(initial.landmarks, makeLandmarks(new Int16Array(pcm.buffer, pcm.byteOffset + 44, (pcm.length - 44) / 2), 11025))
  mkdirSync(join(folder, 'private'))
  writeFileSync(join(folder, 'private/take.wav'), noise(10, 64))
  const resume = () => run(0, '--resume', '--version', 'upload')
  assert.deepEqual(resume().rows.map(r => r.status), ['reused', 'measured'])
  assert.equal(read(out).name, 'Test archive · A1234567890')
  writeFileSync(first, noise(133.25, 42, true))
  assert.deepEqual(resume().rows.map(r => r.status), ['measured', 'reused'])
  const [updated, alternate] = readTransferPack(read(out)).records
  assert.equal(alternate.version, 'recording')
  const before = expandSignature(initial.signature, initial.frames)
  const after = expandSignature(updated.signature, updated.frames)
  assert.deepEqual(before.slice(0, 900), after.slice(0, 900))
  assert.notDeepEqual(before.slice(-50), after.slice(-50))
  assert.notEqual(updated.landmarks, initial.landmarks)
  assert.doesNotMatch(readFileSync(out, 'utf8') + readFileSync(out + '.report.json', 'utf8'), /private|take\.wav|sniffer-builder-/)
  assert.ok(!existsSync(out + '.progress.jsonl'))
  writeFileSync(out, 'preserve this edit')
  assert.match(run(1, '--resume'), /changed/)
  assert.equal(readFileSync(out, 'utf8'), 'preserve this edit')
})

test('reject partial, ambiguous, mislabeled, duplicate, unreadable and out-of-folder sources', options, t => {
  const entries = [
    {file:'ok.wav'}, {file:'ok.wav'}, {file:'ok.wav', seconds:19}, {file:'bad.wav'},
    {file:'silence.wav'}, {}, {file:'../other.wav'}, {file:'outside.wav'},
    {file:'https://example.invalid/test.wav'}, {file:'ok.wav', version:'unclear'},
    {file:'ok.wav', seconds:14.5, version:'upload'}, {file:'tiny.wav'}
  ].map((row, i) => ({video:'Q' + String(i).padStart(10, '0'), title:'Noise ' + i, seconds:12, ...row}))
  const {folder, out, run} = workspace(t, entries)
  for (const name of ['ok.wav', '../other.wav', entries[5].video + '.wav', entries[5].video + '.aif'])
    writeFileSync(join(folder, name), noise(12))
  writeFileSync(join(folder, 'bad.wav'), '#EXTM3U\nhttps://example.invalid/data\n')
  writeFileSync(join(folder, 'silence.wav'), noise(12, 0))
  writeFileSync(join(folder, 'tiny.wav'), noise(4))
  symlinkSync('../other.wav', join(folder, 'outside.wav'))
  assert.deepEqual(run(2).rows.map(r => r.status), [
    'measured', 'duplicate-sound', 'duration-mismatch', 'decode-failed',
    'invalid-measurement', 'ambiguous', 'invalid-path', 'invalid-path',
    'invalid-path', 'invalid-version', 'duration-mismatch', 'too-short'
  ])
  assert.equal(readTransferPack(read(out)).records.length, 1)
})

test('coverage CSV with no audio yields a missing report, then resumes from an exact ID', options, t => {
  const {folder, input, out, run} = workspace(t, [])
  writeFileSync(input, '\uFEFF"YouTube URL","Upload title","Upload seconds","Candidate artist"\r\n' +
    '"https://www.youtube.com/watch?v=-a_34567890","Noise, ""blue""","11",""\r\n')
  assert.equal(run(2, '--name', 'Named archive').rows[0].status, 'missing')
  assert.equal(existsSync(out), false)
  writeFileSync(join(folder, '-a_34567890.wav'), noise(11))
  assert.equal(run(0, '--resume', '--name', 'Named archive').measured, 1)
  assert.equal(read(out).name, 'Named archive')
  assert.equal(readTransferPack(read(out)).records[0].title, 'Noise, "blue"')
})
