#!/usr/bin/env node
import {appendFileSync, linkSync, lstatSync, readFileSync, renameSync, truncateSync, unlinkSync, writeFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {parseArgs} from 'node:util'
import {resolve} from 'node:path'
import {catalogLabel, createDecoder, digest, openArchive, parseRequest, validID} from './inputs.mjs'

const usage = 'node tools/transfer-catalog/build.mjs request.json recordings catalog.json [--version recording|upload] [--name "Archive"] [--resume]'
const resource = path => readFileSync(new URL('../../src/' + path, import.meta.url))
const codec = resource('recordingCodec.js')
const landmarkSource = resource('landmarks.js').toString()
const packSource = resource('transferPack.ts').toString()
const {makeLandmarks, makeTransferRecord, readTransferPack, transferLabel} = Function([
  codec, landmarkSource, stripTypeScriptTypes(packSource),
  'return {makeLandmarks,makeTransferRecord,readTransferPack,transferLabel}'
].join('\n'))()

function existing(path) {
  const file = lstatSync(path, {throwIfNoEntry:false})
  if (file && !file.isFile()) throw Error('Choose an output path without links or directories in its place.')
  return !!file
}

// An interrupted build leaves one journal line per measured file. It also
// records our output digests before publication, so an interrupted rename
// can be retried without replacing an unrelated or manually edited file.
function startBuild(out, request, resume) {
  const journal = out + '.progress.jsonl', report = out + '.report.json'
  const part = index => index ? out.slice(0, -5) + '.' + (index + 1) + '.json' : out
  const cache = new Map(), owned = new Map()
  const remember = ({parts, reportHash}) => {
    const add = (path, hash) => owned.set(path, new Set([...(owned.get(path) || []), hash]))
    if (reportHash) add(report, reportHash)
    parts.forEach((hash, i) => add(part(i), hash))
  }
  const verify = path => {
    if (!existing(path)) return false
    if (!owned.get(path)?.has(digest(readFileSync(path))))
      throw Error('An output file exists or has changed. Choose a new output name.')
    return true
  }
  const check = (data, format) => {
    if (data?.format !== format || data.request !== request)
      throw Error('This build belongs to another request. Choose a new output name.')
  }
  const append = row => appendFileSync(journal, JSON.stringify(row) + '\n')
  if (!resume && [journal, report, out].some(existing))
    throw Error('Output exists. Use --resume for this request or choose a new output name.')
  if (existing(journal)) {
    const data = readFileSync(journal)
    const end = data.lastIndexOf(10) + 1
    const lines = data.toString('utf8', 0, end).split('\n')
    const head = JSON.parse(lines.shift())
    check(head, 'studio-progress-1')
    remember(head)
    for (const line of lines) {
      if (!line) continue
      const entry = JSON.parse(line)
      if (entry.parts) remember(entry)
      else cache.set(entry.record.video, entry)
    }
    // A power loss may have interrupted the last line of the journal.
    if (end < data.length) truncateSync(journal, end)
  } else {
    const head = {format:'studio-progress-1', request, parts:[]}
    if (existing(report)) {
      const raw = readFileSync(report)
      const saved = JSON.parse(raw)
      check(saved, 'studio-build-1')
      head.reportHash = digest(raw)
      head.parts = saved.parts
      remember(head)
      const stamps = new Map(saved.rows.filter(row => row.stamp).map(row => [row.video, row.stamp]))
      saved.parts.forEach((_, i) => {
        if (!verify(part(i))) throw Error('A previous catalog is missing. Choose a new output name.')
        for (const record of JSON.parse(readFileSync(part(i))).records)
          cache.set(record.video, {record, stamp:stamps.get(record.video)})
      })
    }
    verify(out)
    writeFileSync(journal, JSON.stringify(head) + '\n', {flag:'wx', mode:0o600})
    // Keep completed measurements available if a resumed run is interrupted.
    for (const entry of cache.values()) append(entry)
  }
  function finish(packs, rows) {
    const parts = packs.map(pack => digest(pack))
    const summary = {
      format:'studio-build-1', request, parts, total:rows.length,
      measured:rows.filter(r => r.status === 'measured').length,
      reused:rows.filter(r => r.status === 'reused').length,
      skipped:rows.filter(r => !r.stamp).length, rows
    }
    const result = JSON.stringify(summary) + '\n'
    const files = [...packs.map((contents, i) => [part(i), contents]), [report, result]]
    for (const [path] of files) verify(path)
    if (owned.has(part(parts.length)) && existing(part(parts.length)))
      throw Error('This run would drop a previous catalog. Keep it and use a new output name.')
    append({parts, reportHash:digest(result)})
    for (const [path, contents] of files) {
      const temp = path + '.' + process.pid + '.tmp'
      writeFileSync(temp, contents, {flag:'wx', mode:0o600})
      try {
        if (verify(path)) renameSync(temp, path)
        else linkSync(temp, path)
      } finally {
        if (existing(temp)) unlinkSync(temp)
      }
    }
    unlinkSync(journal)
    return summary
  }
  return {cache, append, finish}
}

function main() {
  const {values, positionals} = parseArgs({allowPositionals:true, options:{
    version:{type:'string', default:'recording'}, name:{type:'string'},
    resume:{type:'boolean'}, help:{type:'boolean', short:'h'}
  }})
  if (values.help) return console.log(usage)
  if (positionals.length !== 3 || !['upload', 'recording'].includes(values.version)) throw Error(usage)
  const [input, folder, out] = positionals.map(path => resolve(path))
  if (!/\.json$/i.test(out) || input === out) throw Error('Use a separate .json output file.')
  const {name, entries} = parseRequest(readFileSync(input, 'utf8'), values)
  transferLabel(name, 100)
  const withSource = openArchive(folder)
  let wasm = resource('assets/signatures.wasm')
  if (!WebAssembly.validate(wasm)) wasm = resource('assets/signatures-scalar.wasm')
  const decode = createDecoder(wasm, makeTransferRecord, makeLandmarks)
  const request = digest(JSON.stringify([name, entries.map(row => row.video)]))
  const {cache, append, finish} = startBuild(out, request, values.resume)
  const revision = digest([digest(wasm), codec, landmarkSource, packSource, createDecoder].join('\n'))
  const rows = [], packs = [], seen = new Set(), signatures = new Set()
  const date = new Date().toISOString().slice(0, 10)
  let pack, frames, bytes
  function add(record) {
    const length = Buffer.byteLength(JSON.stringify(record)) + 1
    if (!pack || pack.records.length >= 6000 || frames + record.frames > 6000000 || bytes + length > 28 * 1024 * 1024) {
      const label = catalogLabel(name, values.name !== undefined, record.video, packs.length + 1)
      pack = {format:'studio-transfers-1', name:label, date, records:[]}
      packs.push(pack)
      frames = 0
      bytes = Buffer.byteLength(JSON.stringify(pack)) + 1
    }
    pack.records.push(record)
    frames += record.frames
    bytes += length
  }
  function measure(entry) {
    const {video, version, seconds} = entry
    if (!validID(video)) return {status:'invalid-id'}
    if (seen.has(video)) return {status:'duplicate-id'}
    seen.add(video)
    if (!['recording', 'upload'].includes(version)) return {status:'invalid-version'}
    if (!Number.isFinite(seconds) || seconds < 5 || seconds > 7200) return {status:'invalid-runtime'}
    try { transferLabel(entry.title, 320); transferLabel(entry.artist, 240) }
    catch { return {status:'invalid-credit'} }
    const result = withSource(entry, source => {
      const stamp = digest(JSON.stringify([revision, entry, source.stamp]))
      const cached = cache.get(video)
      if (cached?.stamp === stamp) return {status:'reused', stamp, record:cached.record}
      const decoded = decode(entry, source)
      return decoded.record ? {status:'measured', stamp, record:decoded.record} : decoded
    })
    if (!result.record) return result
    const {record, status, stamp} = result
    if (signatures.has(record.signature)) return {status:'duplicate-sound'}
    signatures.add(record.signature)
    if (status === 'measured') append({record, stamp})
    add(record)
    return {status, stamp, seconds:record.seconds, frames:record.frames, part:packs.length}
  }
  for (const entry of entries) {
    const video = validID(entry.video) ? entry.video : null
    const row = {row:rows.length + 1, video, ...measure(entry)}
    if (row.status === 'duration-mismatch') row.expected = entry.seconds
    rows.push(row)
    if (rows.length % 50 === 0) console.error(rows.length + '/' + entries.length, 'checked')
  }
  const serialized = packs.map(data => {
    readTransferPack(data)
    return JSON.stringify(data) + '\n'
  })
  const report = finish(serialized, rows)
  console.log(report.measured, 'measured,', report.reused, 'reused,', report.skipped, 'skipped,', packs.length, 'catalogs')
  if (report.skipped) process.exitCode = 2
}

try { main() }
catch (error) {
  console.error(error instanceof SyntaxError ? 'Invalid JSON in the request or existing build.' : error.message)
  process.exitCode = 1
}
