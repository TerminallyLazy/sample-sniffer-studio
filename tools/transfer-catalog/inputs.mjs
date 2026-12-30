// The request identifies the recording and its expected runtime. Only the
// operator's local files supply sound. Never feed a request URL to a decoder.
import {closeSync, fstatSync, openSync, readdirSync, realpathSync, statSync} from 'node:fs'
import {extname, isAbsolute, join, relative, sep} from 'node:path'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {signatureDurationFits} from '../../bridge/signature-titles.mjs'

export const digest = value => createHash('sha256').update(value).digest('hex')
export const validID = video => typeof video === 'string' && /^[\w-]{11}$/.test(video)

// Studio identifies catalogs by name. Each partial delivery gets the same
// suffix as the browser builder, even when the contributors share a request.
export function catalogLabel(name, explicit, firstVideo, part) {
  const suffix = explicit ? (part === 1 ? '' : ' · ' + part) : ' · ' + firstVideo
  const stem = name.slice(0, 100 - suffix.length).replace(/[\ud800-\udbff]$/, '').trimEnd()
  return stem + suffix
}

// The coverage workbook uses quoted UTF-8 CSV, including escaped quotes,
// commas, CRLF and occasionally a line break in a title.
function workbook(text) {
  const rows = []
  let row = [], value = '', quoted = false
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i] ?? '\n'
    if (ch === '"') {
      if (quoted && text[i+1] === '"') { value += '"'; i++ }
      else if (quoted || !value) quoted = !quoted
      else throw Error('Unexpected quote in CSV.')
    } else if (!quoted && (ch === ',' || ch === '\n' || ch === '\r')) {
      row.push(value.trim())
      value = ''
      if (ch !== ',') {
        if (row.some(Boolean)) rows.push(row)
        row = []
        if (ch === '\r' && text[i+1] === '\n') i++
      }
    } else value += ch
  }
  if (quoted) throw Error('Unclosed quote in CSV.')
  const [header = [], ...data] = rows
  if (!['YouTube URL', 'Upload title', 'Upload seconds'].every(key => header.includes(key)))
    throw Error('Use the catalog request CSV or a Studio request JSON.')
  return {
    format: 'studio-request-1',
    name: 'Archive measurements',
    entries: data.map(fields => {
      if (fields.length !== header.length) throw Error('Incomplete row in CSV.')
      const cell = key => fields[header.indexOf(key)]
      return {
        video: cell('YouTube URL').match(/^https:\/\/(?:www\.)?youtube\.com\/watch\?v=([\w-]{11})(?:&.*)?$/)?.[1],
        title: cell('Upload title').replace(/\s+/g, ' '),
        artist: cell('Candidate artist') || '',
        seconds: Number(cell('Upload seconds')),
        file: cell('File') || undefined,
        version: cell('Version') || undefined
      }
    })
  }
}

export function parseRequest(raw, {name, version}) {
  const text = raw.replace(/^\uFEFF/, '').trim()
  const request = text.startsWith('{') ? JSON.parse(text) : workbook(text)
  if (request.format !== 'studio-request-1' || !Array.isArray(request.entries) ||
      !request.entries.length || request.entries.length > 6000)
    throw Error('Use a Studio request with 1 to 6,000 entries.')
  name = name ?? request.name
  if (typeof name !== 'string' || !name.trim() || name.length > 100 || /[\x00-\x1f]/.test(name))
    throw Error('Supply a catalog name of up to 100 characters with --name.')
  const entries = request.entries.map(row => ({
    video: row?.video, title: row?.title,
    artist: typeof row?.artist === 'string' && row.artist.trim() || 'Unknown artist',
    file: row?.file, seconds: row?.seconds, version: row?.version ?? version
  }))
  return {name: name.trim(), entries}
}

const demuxers = new Map(Object.entries({
  wav:'wav', wave:'wav', aiff:'aiff', aif:'aiff', aifc:'aiff', flac:'flac',
  mp3:'mp3', aac:'aac', m4a:'mov', mp4:'mov', mov:'mov', m4v:'mov',
  opus:'ogg', oga:'ogg', ogg:'ogg', wma:'asf', mka:'matroska', mkv:'matroska', webm:'matroska'
}))
const demuxer = file => demuxers.get(extname(file).toLowerCase().slice(1))

function stamp(fd) {
  const {dev, ino, size, mtimeNs, ctimeNs} = fstatSync(fd, {bigint:true})
  return digest([dev, ino, size, mtimeNs, ctimeNs].join('/'))
}

export function openArchive(folder) {
  const root = realpathSync(folder), names = new Map()
  for (const name of readdirSync(root)) {
    const id = name.slice(0, -extname(name).length)
    if (validID(id) && demuxer(name)) names.set(id, [...(names.get(id) || []), name])
  }
  return function withSource({video, file}, consume) {
    if (file === undefined) {
      const matches = names.get(video)
      if (!matches) return {status:'missing'}
      if (matches.length !== 1) return {status:'ambiguous'}
      file = matches[0]
    }
    if (typeof file !== 'string' || !file || isAbsolute(file) ||
        /[\0:]/.test(file) || file.split(/[\\/]/).includes('..')) return {status:'invalid-path'}
    const format = demuxer(file)
    if (!format) return {status:'unsupported-format'}
    let fd
    try {
      const path = realpathSync(join(root, file))
      const subpath = relative(root, path)
      if (isAbsolute(subpath) || subpath === '..' || subpath.startsWith('..' + sep) ||
          !statSync(path).isFile()) return {status:'invalid-path'}
      fd = openSync(path, 'r')
    } catch (error) {
      return {status:error.code === 'ENOENT' ? 'missing' : 'unreadable'}
    }
    try {
      const initial = stamp(fd)
      const result = consume({fd, format, stamp:initial})
      return initial === stamp(fd) ? result : {status:'file-changed'}
    } finally {
      closeSync(fd)
    }
  }
}

const hz = 11025, maxSeconds = 7200

export function createDecoder(wasm, makeTransferRecord, makeLandmarks) {
  const check = spawnSync('ffmpeg', ['-hide_banner', '-protocols'], {encoding:'utf8'})
  if (check.status !== 0) throw Error('Install FFmpeg and make ffmpeg available on PATH.')
  // Pass a seekable descriptor when supported. Restrict both the input
  // protocol and the demuxer so even a disguised playlist stays offline.
  const protocol = /^\s*fd\s*$/m.test(check.stdout) ? 'fd' : 'pipe'
  const engine = new WebAssembly.Instance(new WebAssembly.Module(wasm)).exports
  return function decode({video, title, artist, version, seconds:expected}, {fd, format}) {
    const result = spawnSync('ffmpeg', [
      '-hide_banner', '-v', 'error', '-nostdin', '-xerror', '-protocol_whitelist', protocol,
      '-f', format, '-i', protocol === 'fd' ? 'fd:' : 'pipe:0',
      '-map', '0:a:0', '-ac', '1', '-ar', String(hz), '-f', 's16le', 'pipe:1'
    ], {
      stdio:[fd, 'pipe', 'ignore'], maxBuffer:(maxSeconds + 1) * hz * 2, killSignal:'SIGKILL'
    })
    if (result.error?.code === 'ENOBUFS') return {status:'too-long'}
    if (result.status !== 0 || !result.stdout || result.stdout.byteLength % 2)
      return {status:'decode-failed'}
    const samples = result.stdout.byteLength / 2, seconds = samples / hz
    if (seconds < 5 || seconds > maxSeconds)
      return {status:seconds < 5 ? 'too-short' : 'too-long', seconds}
    if (version === 'upload' ? Math.abs(seconds - expected) > 2 : !signatureDurationFits(seconds, expected))
      return {status:'duration-mismatch', seconds}
    try {
      // Measure the exact same full PCM timeline twice. The WASM engine may
      // grow its memory during measure(), so consume the PCM view first.
      const pointer = engine.audio_buffer(samples)
      new Uint8Array(engine.memory.buffer, pointer, result.stdout.byteLength).set(result.stdout)
      const landmarks = makeLandmarks(new Int16Array(engine.memory.buffer, pointer, samples), hz)
      const frames = engine.measure(hz)
      const words = new Uint32Array(engine.memory.buffer, engine.measured_words(), frames)
      return {record:makeTransferRecord({video, title, artist, version, seconds, words, landmarks})}
    } catch {
      return {status:'invalid-measurement', seconds}
    }
  }
}
