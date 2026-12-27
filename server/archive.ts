import { openPromise, type Entry as Member } from 'yauzl'
import { ZipFile } from 'yazl'
import { join, parse as pathInfo, basename } from 'node:path'
import { createHash } from 'node:crypto'
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { Transform, type Readable } from 'node:stream'
import { text } from 'node:stream/consumers'
import sharp from 'sharp'
import { z } from 'zod'
import {
  db,
  books,
  check,
  createBook,
  entrySchema,
  extensions,
  id,
  insert,
  kinds,
  list,
  parse,
  root,
  transaction,
  type Kind,
  type Media,
  type Entry,
} from './model.ts'

export const directory = (owner: number) => join(root, 'media', String(owner))
// Keep the temporary originals until the database write commits. A concurrent purge
// may remove an older copy of the same content between upload and publication.
export class MediaBatch {
  private paths = new Map<string, string>()
  async store(owner: number, stream: Readable, ext: string, kind: Kind) {
    check(extensions[kind].includes(ext), '不支持附件格式 ' + ext)
    const dir = directory(owner)
    mkdirSync(dir, { recursive: true })
    const temp = join(dir, id()),
      sha = createHash('sha256'),
      md5 = createHash('md5')
    this.paths.set(temp, '')
    await pipeline(
      stream,
      new Transform({
        transform(chunk, _enc, cb) {
          sha.update(chunk)
          md5.update(chunk)
          cb(null, chunk)
        },
      }),
      createWriteStream(temp, { flags: 'wx' }),
    )
    const file = sha.digest('hex') + '.' + ext
    this.paths.set(temp, join(dir, file))
    return { file, md5: md5.digest('hex'), path: temp }
  }
  publish() {
    for (const [temp, dest] of this.paths) if (!existsSync(dest)) renameSync(temp, dest)
  }
  [Symbol.dispose]() {
    for (const temp of this.paths.keys()) rmSync(temp, { force: true })
  }
}

export function collectPurgedMedia() {
  for (const { owner } of db.prepare('SELECT DISTINCT owner FROM purged_media').all()) {
    transaction(() => {
      const candidates = new Set<string>()
      const names = (raw: string) =>
        (JSON.parse(raw) as Media[]).flatMap((m) => [m.file, m.poster]).filter((f): f is string => !!f)
      for (const row of db.prepare('SELECT media FROM purged_media WHERE owner=?').iterate(owner))
        for (const f of names(String(row.media))) candidates.add(f)
      for (const row of db.prepare('SELECT media FROM entries WHERE owner=?').iterate(owner))
        for (const f of names(String(row.media))) candidates.delete(f)
      for (const row of db
        .prepare(
          "SELECT json_extract(m.value,'$[1].media') AS media FROM editor_saves s,json_each(s.removed) m WHERE s.owner=?",
        )
        .iterate(owner))
        for (const f of names('[' + row.media + ']')) candidates.delete(f)
      for (const f of candidates) {
        if (!/^[0-9a-f]{64}\.[a-z0-9]+$/.test(f)) continue
        rmSync(join(directory(Number(owner)), f), { force: true })
        for (const suffix of ['.jpg', '.small.jpg'])
          rmSync(join(root, 'previews', String(owner), f + suffix), { force: true })
      }
      db.prepare('DELETE FROM purged_media WHERE owner=?').run(owner)
    })
  }
}

export async function preview(owner: number, file: string, small = false) {
  const folder = join(root, 'previews', String(owner))
  const dest = join(folder, file + (small ? '.small.jpg' : '.jpg'))
  const size = small ? 256 : 1280
  if (!existsSync(dest)) {
    mkdirSync(folder, { recursive: true })
    const tmp = join(folder, id())
    try {
      const cached = join(folder, file + '.jpg')
      await sharp(small && existsSync(cached) ? cached : join(directory(owner), file))
        .rotate()
        .resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: small ? 75 : 84 })
        .toFile(tmp)
      if (existsSync(join(directory(owner), file))) renameSync(tmp, dest)
    } finally {
      rmSync(tmp, { force: true })
    }
  }
  return dest
}

export async function importZip(owner: number, path: string) {
  using batch = new MediaBatch()
  const zip = await openPromise(path, { autoClose: false })
  try {
    const index = new Map<string, Member>(),
      docs: Member[] = []
    let bytes = 0,
      count = 0
    for await (const f of zip.eachEntry()) {
      if (f.fileName.includes('__MACOSX/') || f.fileName.endsWith('/')) continue
      bytes += f.uncompressedSize
      check(
        ++count <= 100000 && bytes <= 16 * 1024 ** 3 && !f.isEncrypted(),
        '请使用 16 GiB 以内的未加密导出包',
      )
      const p = pathInfo(f.fileName)
      if (p.ext.toLowerCase() === '.json') docs.push(f)
      else index.set((basename(p.dir) + '/' + p.name).toLowerCase(), f)
    }
    const files = new Map<Member, string>()
    async function resolve(folder: Kind | 'thumbnails', ...keys: (string | undefined)[]) {
      for (const key of keys) {
        if (!key) continue
        const f = index.get((folder + '/' + key).toLowerCase())
        if (!f?.uncompressedSize) continue
        if (!files.has(f)) {
          const ext = pathInfo(f.fileName).ext.slice(1).toLowerCase()
          const { file } = await batch.store(
            owner,
            await zip.openReadStreamPromise(f),
            ext,
            folder === 'thumbnails' ? 'photos' : folder,
          )
          files.set(f, file)
        }
        return files.get(f)
      }
    }
    const known = new Set(
      db
        .prepare('SELECT lower(uuid) AS uuid FROM entries WHERE owner=?')
        .all(owner)
        .map((r) => r.uuid),
    )
    const pending = new Map<string, { e: Entry; media: Media[] }[]>()
    const stats = { books: 0, added: 0, skipped: 0, media: 0, missing: 0 }
    for (const doc of docs) {
      check(doc.uncompressedSize < 128 * 1024 ** 2, '单份 JSON 过大')
      const obj: unknown = JSON.parse(
        (await text(await zip.openReadStreamPromise(doc))).replace(/^\uFEFF/, ''),
      )
      if (!obj || typeof obj !== 'object' || !('entries' in obj)) continue
      const name = pathInfo(doc.fileName).name.trim()
      if (!pending.has(name)) pending.set(name, [])
      for (const e of z.array(entrySchema).parse(obj.entries)) {
        const key = e.uuid.toLowerCase()
        if (known.has(key)) {
          stats.skipped++
          continue
        }
        known.add(key)
        const media: Media[] = []
        for (const kind of kinds)
          for (const item of e[kind] || []) {
            const file = await resolve(kind, item.md5, item.identifier)
            const poster = kind === 'videos' ? await resolve('thumbnails', item.md5Thumbnail) : undefined
            media.push({
              kind,
              file,
              poster,
              identifier: item.identifier,
              width: item.width || 4,
              height: item.height || 3,
              position: item.orderInEntry,
            })
            if (file) stats.media++
            else stats.missing++
          }
        pending.get(name)!.push({ e, media: media.sort((a, b) => a.position - b.position) })
      }
    }
    check(pending.size, '未找到 Day One JSON 日记本')
    return transaction(() => {
      batch.publish()
      const existing = books(owner)
      for (const [name, rows] of pending) {
        const book = existing.find((b) => b.name === name)?.id ?? createBook(owner, name)
        stats.books++
        for (const { e, media } of rows) {
          insert(owner, book, e, media)
          stats.added++
        }
      }
      return stats
    })
  } finally {
    zip.close()
  }
}

export function exportZip(owner: number) {
  const archive = new ZipFile(),
    seen = new Set<string>(),
    rows = list(owner)
  archive.on('error', (err) => archive.outputStream.emit('error', err))
  function add(folder: string, key: string | undefined, file?: string) {
    if (!file || !key) return
    check(/^[a-zA-Z0-9_-]+$/.test(key))
    const name = folder + '/' + key + pathInfo(file).ext
    if (!seen.has(name)) {
      archive.addFile(join(directory(owner), file), name, { compress: false })
      seen.add(name)
    }
  }
  for (const b of books(owner)) {
    const entries = rows
      .filter((r) => r.book === b.id)
      .map((row) => {
        const { entry, media } = parse(row)
        for (const m of media) {
          const a = entry[m.kind]?.find((i) => i.identifier === m.identifier)
          add(m.kind, a?.md5 || m.identifier, m.file)
          add('thumbnails', a?.md5Thumbnail, m.poster)
        }
        return entry
      })
    archive.addBuffer(
      Buffer.from(JSON.stringify({ metadata: { version: '1.0' }, entries })),
      b.name + '.json',
    )
  }
  archive.end()
  return archive.outputStream
}
