import { isServerMessage } from './messages.ts'
import { preferredLanguage, requestLanguage, type Language } from './locale.ts'
import type { Readable } from 'node:stream'
import { text } from 'node:stream/consumers'
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
  type ReadStream,
} from 'node:fs'
import { copyFile, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { ZipFile } from 'yazl'
import { z } from 'zod'
import { root, check } from './model.ts'

const maxBytes = 32 * 1024 * 1024
const outputs = ['merged.gpx', 'walking.gpx', 'vehicle.gpx', 'index.html', 'segments.csv', 'routes.kml']
const filename = z
  .string()
  .regex(/^[^.@=+\-\s][^/\\:\x00-\x1f]*\.gpx$/iu)
  .refine((s) => !/[\/\\:\x00-\x1f]/.test(s) && Buffer.byteLength(s) <= 225)
const original = z.object({
  name: filename,
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  bytes: z.number().int().nonnegative(),
})
const stats = z.object({
  start: z.iso.date(),
  end: z.iso.date(),
  walking: z.number().nonnegative(),
  vehicle: z.number().nonnegative(),
  groups: z.number().int().positive(),
  counts: z.object({ points: z.number().int().positive() }).catchall(z.number()),
  speed_kmh: z.number().positive().default(10),
  gap_seconds: z.number().positive().default(300),
})
const manifest = stats.extend({
  id: z.string().regex(/^[a-f0-9]{24}$/),
  title: z.string().min(1).max(120),
  created: z.string(),
  updated: z.string().optional(),
  revision: z.number().int().nonnegative().default(0),
  originals: z.array(original).min(1).max(100),
})
export type Travel = z.infer<typeof manifest>
type Original = z.infer<typeof original>
type RecordRow = { folder: string; info: string }
const digest = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')
const fingerprint = (files: Original[]) =>
  digest(
    files
      .map((f) => f.sha256)
      .sort()
      .join(''),
  )
const libraries = new Map<number, ReturnType<typeof loadLibrary>>()
const writers = new Set<number>()

function loadLibrary(owner: number) {
  const base = join(root, 'travel', String(owner)),
    trips = join(base, 'trips')
  mkdirSync(trips, { recursive: true })
  // A crash between the two renames leaves the last good version here.
  for (const stage of readdirSync(trips, { withFileTypes: true })) {
    if (!stage.isDirectory() || !stage.name.startsWith('.upload-')) continue
    const old = join(trips, stage.name, 'previous')
    if (existsSync(old))
      for (const folder of readdirSync(old)) {
        const target = join(trips, folder)
        if (!existsSync(target) && existsSync(join(old, folder, 'manifest.json')))
          renameSync(join(old, folder), target)
      }
  }
  const db = new DatabaseSync(join(base, 'library.sqlite3'))
  db.exec(
    'CREATE TABLE IF NOT EXISTS journal_trips(id TEXT PRIMARY KEY, folder TEXT UNIQUE, info TEXT, fingerprint TEXT, start TEXT, created TEXT)',
  )
  function index(folder: string, t: Travel) {
    db.prepare('INSERT INTO journal_trips VALUES(?,?,?,?,?,?)').run(
      t.id,
      folder,
      JSON.stringify(t),
      fingerprint(t.originals),
      t.start,
      t.created,
    )
  }
  db.exec('BEGIN; DELETE FROM journal_trips')
  for (const dir of readdirSync(trips, { withFileTypes: true })) {
    if (!dir.isDirectory() || dir.name.startsWith('.')) continue
    try {
      index(
        dir.name,
        manifest.parse(JSON.parse(readFileSync(join(trips, dir.name, 'manifest.json'), 'utf8'))),
      )
    } catch {
      console.warn('跳过无法索引的旅行目录，原文件已保留', owner)
    }
  }
  db.exec('COMMIT')
  function lookup(id: string) {
    const row = db.prepare('SELECT folder,info FROM journal_trips WHERE id=?').get(id) as
      RecordRow | undefined
    check(row, 'tripMissing', 404)
    return {
      dir: join(trips, row.folder),
      folder: row.folder,
      trip: manifest.parse(JSON.parse(row.info)),
    }
  }
  return { db, base, trips, index, lookup }
}
function library(owner: number) {
  if (!libraries.has(owner)) libraries.set(owner, loadLibrary(owner))
  return libraries.get(owner)!
}

async function receive(req: FastifyRequest) {
  check(Number(req.headers['content-length'] || 0) <= maxBytes, 'oversizedRequest', 413)
  const uploads: { name: string; bytes: Buffer }[] = [],
    remove = new Set<string>()
  let title: string | undefined,
    revision: string | undefined,
    size = 0
  for await (const part of req.parts({
    preservePath: true,
    limits: { fileSize: maxBytes, files: 100, fields: 102, parts: 202, fieldSize: 1024 },
  })) {
    if (part.type === 'file') {
      check(part.fieldname === 'files', 'gpxRequired')
      const name = filename.safeParse(part.filename?.normalize('NFC'))
      check(name.success, 'invalidGpxFilename')
      const chunks: Buffer[] = []
      for await (const bytes of part.file) {
        size += bytes.length
        check(size <= maxBytes, 'oversizedFile', 413)
        chunks.push(bytes)
      }
      check(!part.file.truncated, 'oversizedFile', 413)
      uploads.push({ name: name.data, bytes: Buffer.concat(chunks) })
    } else {
      check(typeof part.value === 'string' && !part.valueTruncated, 'invalidForm')
      if (part.fieldname === 'remove') remove.add(part.value)
      else if (part.fieldname === 'title') title = part.value.trim()
      else if (part.fieldname === 'revision') revision = part.value
      else check(false, 'invalidField')
    }
  }
  return { uploads, remove, title, revision }
}
const run = promisify(execFile)
async function processFiles(dir: string, files: Original[], old?: Travel) {
  const out = join(dir, 'processed')
  const args = [
    '--web',
    '--speed',
    String(old?.speed_kmh ?? 10),
    '--gap',
    String(old?.gap_seconds ?? 300),
    '-o',
    out,
    ...files.map((f) => join(dir, 'originals', f.name)),
  ]
  try {
    const { stdout } = await run(resolve('gpx/target/release/travel-gpx'), args, { timeout: 90000 })
    renameSync(join(out, 'preview.svg'), join(dir, 'preview.svg'))
    return stats.parse(JSON.parse(stdout))
  } catch (e) {
    const err = e as { code?: number; stderr?: string }
    if (err.code === 2) {
      const code = err.stderr?.trim() ?? ''
      check(false, isServerMessage(code) ? code : 'invalidGpx')
    }
    throw e
  }
}

type Library = ReturnType<typeof loadLibrary>
function publish(lib: Library, stage: string, folder: string, t: Travel, editing: boolean) {
  const target = join(lib.trips, folder),
    candidate = join(stage, 'trip'),
    previous = join(stage, 'previous', folder)
  writeFileSync(join(candidate, 'manifest.json'), JSON.stringify(t, null, 2))
  mkdirSync(join(stage, 'previous'))
  lib.db.exec('BEGIN IMMEDIATE')
  let installed = false
  try {
    if (editing) lib.db.prepare('DELETE FROM journal_trips WHERE id=?').run(t.id)
    lib.index(folder, t)
    if (editing) renameSync(target, previous)
    renameSync(candidate, target)
    installed = true
    lib.db.exec('COMMIT')
  } catch (e) {
    if (installed) renameSync(target, candidate)
    if (existsSync(previous)) renameSync(previous, target)
    throw e
  } finally {
    if (lib.db.isTransaction) lib.db.exec('ROLLBACK')
  }
}

async function save(
  lib: Library,
  data: Awaited<ReturnType<typeof receive>>,
  language: Language,
  key?: string,
) {
  const current = key ? lib.lookup(key) : undefined,
    old = current?.trip
  const { remove, uploads, revision } = data,
    title = data.title ?? old?.title ?? ''
  if (old) check(revision === String(old.revision), 'tripChanged', 409)
  check((!old || title) && [...title].length <= 60 && !/\p{C}/u.test(title), 'invalidTripName')
  const originals = old?.originals ?? [],
    files = originals.filter((f) => !remove.has(f.name))
  check(files.length + remove.size === originals.length, 'missingRemovedFile')
  check(files.length + uploads.length >= 1 && files.length + uploads.length <= 100, 'gpxFileCount')
  if (old && !remove.size && !uploads.length && title === old.title) return { trip: old, existing: false }
  const stage = mkdtempSync(join(lib.trips, '.upload-')),
    dir = join(stage, 'trip'),
    dest = join(dir, 'originals')
  try {
    mkdirSync(dest, { recursive: true })
    const archive: { file: Original; bytes: Buffer }[] = []
    if (current)
      for (const file of originals) {
        const bytes = await readFile(join(current.dir, 'originals', file.name))
        check(digest(bytes) === file.sha256 && bytes.length === file.bytes, 'originalMismatch')
        if (remove.has(file.name)) archive.push({ file, bytes })
        else await writeFile(join(dest, file.name), bytes, { flag: 'wx' })
      }
    for (const { name, bytes } of uploads) {
      const sha256 = digest(bytes)
      check(!files.some((f) => f.name.toUpperCase() === name.toUpperCase()), 'duplicateFilename')
      check(!files.some((f) => f.sha256 === sha256), 'duplicateFile')
      await writeFile(join(dest, name), bytes, { flag: 'wx' })
      files.push({ name, sha256, bytes: bytes.length })
    }
    check(files.reduce((n, f) => n + f.bytes, 0) <= maxBytes, 'oversizedTrip', 413)
    if (!old) {
      const match = lib.db
        .prepare('SELECT info FROM journal_trips WHERE fingerprint=? ORDER BY created LIMIT 1')
        .get(fingerprint(files))
      if (match) return { trip: manifest.parse(JSON.parse(String(match.info))), existing: true }
    }
    let result
    if (current && !uploads.length && !remove.size) {
      mkdirSync(join(dir, 'processed'))
      for (const path of ['preview.svg', ...outputs.map((n) => 'processed/' + n)])
        await copyFile(join(current.dir, path), join(dir, path))
      result = current.trip
    } else result = await processFiles(dir, files, old)
    const now = new Date().toISOString()
    const trip = manifest.parse({
      ...result,
      id: old?.id ?? randomUUID().replaceAll('-', '').slice(0, 24),
      created: old?.created ?? now,
      updated: now,
      revision: (old?.revision ?? 0) + 1,
      originals: files,
      title: title || result.start + (language === 'zh' ? ' 旅行' : ' trip'),
    })
    for (const { file, bytes } of archive) {
      const folder = join(lib.base, 'removed', trip.id, file.sha256)
      mkdirSync(folder, { recursive: true })
      await writeFile(join(stage, 'removed.gpx'), bytes)
      renameSync(join(stage, 'removed.gpx'), join(folder, file.name))
    }
    const slug = trip.title.replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 32)
    const folder = current?.folder ?? [trip.start, slug, trip.id.slice(0, 10)].join('_')
    publish(lib, stage, folder, trip, !!old)
    return { trip, existing: false }
  } finally {
    // Do not delete the recovery copy if rollback itself failed.
    const prev = join(stage, 'previous')
    if (!current || existsSync(current.dir) || !existsSync(prev))
      rmSync(stage, { recursive: true, force: true })
  }
}

const lookup = (req: FastifyRequest) => library(req.owner).lookup((req.params as { id: string }).id)
const attachment = (name: string) =>
  "attachment; filename*=UTF-8''" + encodeURIComponent(name).replaceAll("'", '%27')
function opened(file: string) {
  return createReadStream(file, { fd: openSync(file, 'r') })
}
// Both the original Python exporter and the Rust exporter put the track data
// in a second inline script, immediately after Leaflet has loaded.
const tracksMarker = /<script>\s*const\s+tracks\s*=\s*/
const tileLayer = readFileSync(new URL('./map-tile-layer.js', import.meta.url), 'utf8')
let player: string | undefined
async function renderMap(dir: string, language?: Language) {
  // Read both player generations without executing the JavaScript stored in the trip.
  const file = await text(opened(join(dir, 'processed', 'index.html')))
  const marker = tracksMarker.exec(file)
  check(marker, 'mapUnavailable', 404)
  const start = marker.index + marker[0].length
  const end = file.indexOf(';', start)
  check(end !== -1, 'mapUnavailable', 404)
  const trackJson = file.slice(start, end)
  let tracks: unknown
  try {
    tracks = JSON.parse(trackJson)
  } catch {
    check(false, 'mapUnavailable', 404)
  }
  check(Array.isArray(tracks) && tracks.length, 'mapUnavailable', 404)
  player ??= readFileSync(new URL('../gpx/map/generated.html', import.meta.url), 'utf8')
  let page = player.replace('{{tracks}}', () => trackJson.replaceAll('<', '\\u003c'))
  if (language) {
    page = page
      .replace('<html>', '<html data-language="' + language + '">')
      .replace('<script>const tracks=', () => '<script>' + tileLayer + '</script><script>const tracks=')
  }
  return page
}
function zip(dir: string, t: Travel) {
  const out = new ZipFile(),
    streams: ReadStream[] = []
  const close = () => streams.forEach((s) => s.destroy())
  out.outputStream.once('close', close)
  out.on('error', (e) => (out.outputStream as Readable).destroy(e))
  try {
    // Open all files from the same revision before yielding control to an editor.
    for (const name of [
      'manifest.json',
      'preview.svg',
      ...outputs.map((n) => 'processed/' + n),
      ...t.originals.map((f) => 'originals/' + f.name),
    ]) {
      const stream = opened(join(dir, name))
      streams.push(stream)
      out.addReadStream(stream, name)
    }
    out.end()
    return out.outputStream
  } catch (e) {
    close()
    throw e
  }
}
export function travelRoutes(api: FastifyInstance) {
  api.get('/trips', async (req) =>
    library(req.owner)
      .db.prepare('SELECT info FROM journal_trips ORDER BY start DESC,created DESC')
      .all()
      .map((row) => JSON.parse(String(row.info))),
  )
  for (const route of ['/trips', '/trips/:id/edit'])
    api.post(route, async (req) => {
      const data = await receive(req)
      check(!writers.has(req.owner), 'anotherTripSaving', 409)
      writers.add(req.owner)
      try {
        const header = req.headers['accept-language']
        // Earlier clients omitted the header. Preserve their generated title convention.
        return await save(
          library(req.owner),
          data,
          header ? requestLanguage(header) : 'zh',
          (req.params as { id?: string }).id,
        )
      } finally {
        writers.delete(req.owner)
      }
    })
  api.get('/trips/:id/preview', async (req, res) =>
    res.type('image/svg+xml').send(opened(join(lookup(req).dir, 'preview.svg'))),
  )
  api.get('/trips/:id/map', async (req, res) => {
    const { dir } = lookup(req)
    const lang = (req.query as { lang?: unknown }).lang
    const language =
      typeof lang === 'string' ? preferredLanguage(lang) : requestLanguage(req.headers['accept-language'])
    return res
      .type('text/html; charset=utf-8')
      .header('Vary', 'Accept-Language')
      .header('Content-Language', language)
      .header(
        'Content-Security-Policy',
        "sandbox allow-scripts; default-src 'none'; frame-ancestors 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob: https://tile.openstreetmap.org https://cyberjapandata.gsi.go.jp",
      )
      .send(await renderMap(dir, language))
  })
  api.get('/trips/:id/file/:kind', async (req, res) => {
    const { dir, trip } = lookup(req),
      { kind } = req.params as { kind: string }
    const { name } = z.object({ name: z.string() }).parse(req.query)
    check(
      (kind === 'originals' && trip.originals.some((f) => f.name === name)) ||
        (kind === 'processed' && outputs.includes(name)),
      'fileMissing',
      404,
    )
    return res
      .type('application/octet-stream')
      .header('Content-Disposition', attachment(name))
      .send(
        kind === 'processed' && name === 'index.html'
          ? Buffer.from(await renderMap(dir))
          : opened(join(dir, kind, name)),
      )
  })
  api.get('/trips/:id/archive', async (req, res) => {
    const { dir, trip } = lookup(req)
    return res
      .type('application/zip')
      .header(
        'Content-Disposition',
        attachment(trip.start + '_' + trip.title.replace(/[\\/:*?"<>|]/g, '_') + '.zip'),
      )
      .send(zip(dir, trip))
  })
}
