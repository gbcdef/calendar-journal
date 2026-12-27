import { JournalError, type ServerMessage } from './messages.ts'
import { withoutMedia } from './moments.ts'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DateTime } from 'luxon'
import { z } from 'zod'

process.umask(0o077)
export const root = resolve(process.env.DATA_DIR || 'data')
mkdirSync(root, { recursive: true })
const key = join(root, 'session.key')
if (!existsSync(key)) writeFileSync(key, randomBytes(32), { flag: 'wx' })
export const sessionKey = readFileSync(key)
export const db = new DatabaseSync(join(root, 'journal.sqlite'))
db.exec(
  'PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;' +
    'CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT UNIQUE COLLATE NOCASE,password TEXT,admin INTEGER DEFAULT 0,version INTEGER DEFAULT 1);' +
    'CREATE TABLE IF NOT EXISTS books(id INTEGER PRIMARY KEY,owner INTEGER REFERENCES users(id),name TEXT,color TEXT,UNIQUE(owner,name),UNIQUE(id,owner));' +
    'CREATE TABLE IF NOT EXISTS entries(id INTEGER PRIMARY KEY AUTOINCREMENT,owner INTEGER,book INTEGER,uuid TEXT COLLATE NOCASE,local TEXT,raw TEXT,media TEXT,rev INTEGER DEFAULT 1,UNIQUE(owner,uuid),FOREIGN KEY(book,owner) REFERENCES books(id,owner));' +
    'CREATE TABLE IF NOT EXISTS editor_saves(owner INTEGER REFERENCES users(id),writer TEXT,seq INTEGER,entry INTEGER,rev INTEGER,removed TEXT NOT NULL,PRIMARY KEY(owner,writer));' +
    'CREATE INDEX IF NOT EXISTS timeline ON entries(owner,local DESC);',
)

export const trashLifetime = 30 * 24 * 60 * 60 * 1000
if (!db.prepare("SELECT 1 FROM pragma_table_info('entries') WHERE name='deleted_at'").get())
  db.exec('ALTER TABLE entries ADD COLUMN deleted_at INTEGER')
db.exec('CREATE INDEX IF NOT EXISTS trash_expiry ON entries(deleted_at) WHERE deleted_at IS NOT NULL')
// Queue only media belonging to purged entries. Shared originals are checked again before unlink.
db.exec(`CREATE TABLE IF NOT EXISTS purged_media(owner INTEGER, media TEXT NOT NULL);
  CREATE TRIGGER IF NOT EXISTS queue_purged_media AFTER DELETE ON entries BEGIN
    INSERT INTO purged_media SELECT OLD.owner,OLD.media WHERE OLD.media!='[]';
    INSERT INTO purged_media SELECT OLD.owner,json_group_array(json_extract(m.value,'$[1].media'))
      FROM editor_saves s,json_each(s.removed) m WHERE s.owner=OLD.owner AND s.entry=OLD.id HAVING count(*)>0;
    UPDATE editor_saves SET removed='[]' WHERE owner=OLD.owner AND entry=OLD.id AND removed!='[]';
  END;`)
export function expireTrash(now = Date.now()) {
  db.prepare('DELETE FROM entries WHERE deleted_at<=?').run(now - trashLifetime)
}

export function transaction<T>(fn: () => T) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
export function check(
  value: unknown,
  message: ServerMessage = 'invalidArguments',
  statusCode = 400,
  detail = '',
): asserts value {
  if (!value) throw new JournalError(message, statusCode, detail)
}
export const colors = ['#1995e7', '#15ae90', '#9874e3', '#f59b46', '#ea718d', '#586ad4', '#ca9a29']
export const id = () => randomUUID().replaceAll('-', '').toUpperCase()
export const bookName = z
  .string()
  .trim()
  .min(1)
  .max(180)
  .regex(/^[^\\/\x00-\x1f]+$/)
export const bookSchema = z.object({ name: bookName, color: z.string().regex(/^#[a-fA-F0-9]{6}$/) })
export const credentials = z.object({
  name: z
    .string()
    .trim()
    .regex(/^[\p{L}\p{N}_.@-]{1,60}$/u),
  password: z.string().min(10).max(256),
})
export type User = { id: number; name: string; password: string; admin: number; version: number }
export const findUser = (name: string) =>
  db.prepare('SELECT * FROM users WHERE name=?').get(name) as User | undefined
const derive = promisify(scrypt)
export async function hash(password: string, salt = randomBytes(16).toString('hex')) {
  const buf = (await derive(password, salt, 64)) as Buffer
  return salt + ':' + buf.toString('hex')
}
export async function verify(user: User | undefined, password: string) {
  const saved = user?.password || '0'.repeat(32) + ':' + '0'.repeat(128)
  return timingSafeEqual(Buffer.from(saved), Buffer.from(await hash(password, saved.split(':')[0]))) && !!user
}
export function createBook(owner: number, name: string, color?: string) {
  const count = Number(db.prepare('SELECT count(*) n FROM books WHERE owner=?').get(owner)?.n)
  return Number(
    db
      .prepare('INSERT INTO books(owner,name,color) VALUES(?,?,?)')
      .run(owner, bookName.parse(name), color || colors[count % colors.length]).lastInsertRowid,
  )
}
export function books(owner: number) {
  return db.prepare('SELECT id,name,color FROM books WHERE owner=? ORDER BY id').all(owner) as {
    id: number
    name: string
    color: string
  }[]
}
export const kinds = ['photos', 'videos', 'audios', 'pdfAttachments'] as const
export type Kind = (typeof kinds)[number]
export const extensions = {
  photos: ['jpg', 'jpeg', 'png', 'webp', 'avif', 'gif', 'heic', 'heif'],
  videos: ['mp4', 'm4v', 'mov', 'webm'],
  audios: ['m4a', 'mp3', 'ogg', 'wav', 'aac', 'flac'],
  pdfAttachments: ['pdf'],
}
const asset = z.looseObject({
  identifier: z.string().default(id),
  md5: z.string().optional(),
  md5Thumbnail: z.string().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  orderInEntry: z.number().default(0),
})
export type Asset = z.infer<typeof asset>
export const entrySchema = z.looseObject({
  uuid: z.string().min(1).max(150),
  text: z.string().default(''),
  creationDate: z.string(),
  timeZone: z.string().default('Asia/Shanghai'),
  tags: z.array(z.string()).optional(),
  starred: z.boolean().optional(),
  isPinned: z.boolean().optional(),
  photos: z.array(asset).optional(),
  videos: z.array(asset).optional(),
  audios: z.array(asset).optional(),
  pdfAttachments: z.array(asset).optional(),
  location: z
    .looseObject({ placeName: z.string().optional(), localityName: z.string().optional() })
    .optional(),
  weather: z
    .looseObject({
      temperatureCelsius: z.number().optional(),
      conditionsDescription: z.string().optional(),
    })
    .optional(),
})
export type Entry = z.infer<typeof entrySchema>
export type Media = {
  kind: Kind
  identifier: string
  width: number
  height: number
  file?: string
  poster?: string
  position: number
}
export type Row = { id: number; book: number; local: string; raw: string; media: string; rev: number }
export const list = (owner: number) =>
  db
    .prepare('SELECT * FROM entries WHERE deleted_at IS NULL AND owner=? ORDER BY local DESC,id DESC')
    .all(owner) as Row[]
export function get(owner: number, eid: number) {
  const row = db
    .prepare('SELECT * FROM entries WHERE deleted_at IS NULL AND owner=? AND id=?')
    .get(owner, eid) as Row | undefined
  check(row, 'entryMissing', 404)
  return row
}
export function getTrashed(owner: number, eid: number) {
  const row = db
    .prepare('SELECT * FROM entries WHERE owner=? AND id=? AND deleted_at>?')
    .get(owner, eid, Date.now() - trashLifetime) as Row | undefined
  check(row, 'entryNotInTrash', 404)
  return row
}
export function parse(row: Row) {
  return { entry: JSON.parse(row.raw) as Entry, media: JSON.parse(row.media) as Media[] }
}
export function local(entry: Entry) {
  const d = DateTime.fromISO(entry.creationDate, { zone: entry.timeZone })
  check(d.isValid, 'invalidEntryDate')
  return d.toFormat("yyyy-MM-dd'T'HH:mm:ss")
}
export function insert(owner: number, book: number, e: Entry, media: Media[]) {
  return Number(
    db
      .prepare('INSERT INTO entries(owner,book,uuid,local,raw,media) VALUES(?,?,?,?,?,?)')
      .run(owner, book, e.uuid, local(e), JSON.stringify(e), JSON.stringify(media)).lastInsertRowid,
  )
}
export function view(row: Row, trashed = false) {
  const { entry: e, media } = parse(row)
  return {
    id: row.id,
    rev: row.rev,
    book: row.book,
    date: row.local,
    zone: e.timeZone,
    text: e.text,
    tags: e.tags || [],
    star: !!e.starred,
    pin: !!e.isPinned,
    place: e.location?.placeName || e.location?.localityName,
    address: typeof e.location?.address === 'string' ? e.location.address : undefined,
    hasLocation: !!e.location,
    coordinates:
      typeof e.location?.latitude === 'number' && typeof e.location.longitude === 'number'
        ? { latitude: e.location.latitude, longitude: e.location.longitude }
        : undefined,
    temperature: e.weather?.temperatureCelsius,
    weather: e.weather?.conditionsDescription,
    media: media.map(({ kind, width, height, file, poster, identifier }, i) => {
      const url =
        '/api/calendar-journal/' +
        (trashed ? `trash/${row.id}/media/` : `media/${row.id}/`) +
        i +
        '?v=' +
        row.rev +
        '&asset=' +
        encodeURIComponent(identifier)
      return {
        kind,
        width,
        height,
        identifier,
        ...(file ? { extension: file.split('.').at(-1) } : {}),
        src: file ? url : undefined,
        thumb: file && (kind === 'photos' || poster) ? url + '&preview=1' : undefined,
      }
    }),
  }
}

// Each character describes one attachment in its original position. No diary text
// or filenames are sent to the timeline until rows enter the viewport.
export function journalIndex(owner: number) {
  const rows = db
    .prepare(
      `SELECT id,book,local AS date,rev,
    json_extract(raw,'$.starred') AS star,json_extract(raw,'$.isPinned') AS pin,media
    FROM entries WHERE deleted_at IS NULL AND owner=? ORDER BY local DESC,id DESC`,
    )
    .all(owner) as {
    id: number
    book: number
    date: string
    rev: number
    star: number
    pin: number
    media: string
  }[]
  return rows.map(({ media, star, pin, ...row }) => ({
    ...row,
    star: !!star,
    pin: !!pin,
    attachments: (JSON.parse(media) as Media[])
      .map((m) =>
        !m.file
          ? '-'
          : m.kind === 'photos'
            ? 'p'
            : m.kind === 'videos'
              ? m.poster
                ? 'v'
                : 'V'
              : m.kind === 'audios'
                ? 'a'
                : 'd',
      )
      .join(''),
  }))
}

export function snippets(owner: number, ids: number[]) {
  const rows = db
    .prepare(
      'SELECT id,rev,raw FROM entries WHERE deleted_at IS NULL AND owner=? AND id IN (SELECT value FROM json_each(?))',
    )
    .all(owner, JSON.stringify(ids)) as { id: number; rev: number; raw: string }[]
  return rows.map(({ id, rev, raw }) => {
    const entry = JSON.parse(raw) as Entry
    return {
      id,
      rev,
      text: withoutMedia(entry.text).trim().slice(0, 180),
      place: entry.location?.placeName || entry.location?.localityName,
    }
  })
}

export function searchEntries(owner: number, query: string) {
  const rows = db
    .prepare('SELECT id,raw FROM entries WHERE deleted_at IS NULL AND owner=?')
    .iterate(owner)
  const ids: number[] = []
  const needle = query.toLowerCase()
  for (const row of rows) {
    const e = JSON.parse(String(row.raw)) as Entry
    if (
      [
        withoutMedia(e.text),
        e.location?.placeName,
        e.location?.localityName,
        e.location?.address,
        ...(e.tags || []),
      ]
        .join(' ')
        .toLowerCase()
        .includes(needle)
    )
      ids.push(Number(row.id))
  }
  return ids
}
