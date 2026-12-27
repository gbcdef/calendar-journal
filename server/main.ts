import { searchInput, searchPlaces } from './place-search.ts'
import { travelRoutes } from './travel.ts'
import { locationInput, lookup, resolvePlace } from './places.ts'
import { marker, references } from './moments.ts'
import Fastify, { type FastifyRequest } from 'fastify'
import secureSession from '@fastify/secure-session'
import rateLimit from '@fastify/rate-limit'
import helmet from '@fastify/helmet'
import multipart from '@fastify/multipart'
import serve from '@fastify/static'
import { z } from 'zod'
import { join, extname, resolve } from 'node:path'
import { statSync, createReadStream } from 'node:fs'
import { DateTime } from 'luxon'
import sharp from 'sharp'
import {
  db,
  transaction,
  expireTrash,
  sessionKey,
  journalIndex,
  snippets,
  searchEntries,
  check,
  findUser,
  hash,
  verify,
  credentials,
  books,
  bookSchema,
  createBook,
  list,
  get,
  getTrashed,
  parse,
  view,
  colors,
  id,
  extensions,
  kinds,
  local,
  insert,
  type User,
  type Entry,
  type Media,
} from './model.ts'
import { importZip, exportZip, preview, MediaBatch, collectPurgedMedia, directory } from './archive.ts'

declare module '@fastify/secure-session' {
  interface SessionData {
    uid: number
    version: number
  }
}
declare module 'fastify' {
  interface FastifyRequest {
    owner: number
    isAdmin: boolean
  }
}

const app = Fastify({ bodyLimit: 8 * 1024 * 1024 })
await app.register(helmet, {
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'blob:', 'https://tile.openstreetmap.org', 'https://tile.openstreetmap.de'],
      connectSrc: ["'self'", 'https://tile.openstreetmap.org'],
      mediaSrc: ["'self'", 'blob:'],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      upgradeInsecureRequests: null,
    },
  },
})
await app.register(secureSession, {
  cookieName: 'calendar_journal',
  key: sessionKey,
  expiry: 86400 * 14,
  cookie: {
    path: '/api/calendar-journal/',
    sameSite: 'strict',
    httpOnly: true,
    secure: process.env.SECURE_COOKIE === '1',
    maxAge: 86400 * 14,
  },
})
await app.register(rateLimit, { global: false })
await app.register(multipart, {
  limits: { fileSize: 8 * 1024 ** 3, files: 100, parts: 102, fieldSize: 5 * 1024 ** 2 },
})
await app.register(serve, {
  root: resolve('dist'),
  index: 'index.html',
  setHeaders(reply, path) {
    if (path.endsWith('.m4v')) reply.type('video/mp4')
  },
})
app.setErrorHandler((err, req, res) => {
  const e = err as Error & { statusCode?: number }
  const status = e instanceof z.ZodError ? 400 : e.statusCode || 500
  if (status >= 500) console.error(req.routeOptions.url, e.name)
  res.status(status).send({
    error:
      status >= 500
        ? '操作失败，请稍后再试'
        : e instanceof z.ZodError
          ? '请检查输入格式、名称和密码长度'
          : e.message,
  })
})
app.addHook('onRequest', async (req) => {
  if (!['GET', 'HEAD'].includes(req.method)) {
    check(
      req.headers['x-journal'] === '1' &&
        (!req.headers.origin || new URL(req.headers.origin).host === req.host),
      '无效的请求来源',
      403,
    )
  }
})
function maintainTrash() {
  expireTrash()
  try {
    collectPurgedMedia()
  } catch (e) {
    console.error('附件清理失败，将自动重试', (e as Error).name)
  }
}
maintainTrash()
const trashTimer = setInterval(maintainTrash, 60_000).unref()
app.addHook('onClose', () => {
  clearInterval(trashTimer)
})
app.get('/health', () => ({ ok: !!db.prepare('SELECT 1').get() }))
const throttle = { config: { rateLimit: { max: 15, timeWindow: '1 minute' } } }
app.post('/api/calendar-journal/login', throttle, async (req, res) => {
  const { name, password } = credentials.parse(req.body)
  const u = findUser(name)
  const valid = await verify(u, password)
  check(u && valid, '用户名或密码不正确', 401)
  req.session.regenerate()
  req.session.set('uid', u.id)
  req.session.set('version', u.version)
  return res.code(204).send()
})
app.post('/api/calendar-journal/logout', async (req, res) => {
  req.session.delete()
  return res.code(204).send()
})
const numeric = z.coerce.number().int().positive()
const params = (r: FastifyRequest) => z.object({ id: numeric }).parse(r.params).id
const admin = (r: FastifyRequest) => check(r.isAdmin, '需要管理员权限', 403)
const changing = new Set<number>()
await app.register(
  async (api) => {
    api.addHook('onRequest', async (req, res) => {
      res.header('Cache-Control', 'private, no-store')
      const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.session.get('uid') ?? -1) as
        User | undefined
      check(u && u.version === req.session.get('version'), '请重新登录', 401)
      req.owner = u.id
      req.isAdmin = !!u.admin
    })
    travelRoutes(api)
    api.get('/index', async (req) => {
      const { name, admin } = db
        .prepare('SELECT name,admin FROM users WHERE id=?')
        .get(req.owner) as User
      return {
        user: { name, admin: !!admin, id: req.owner },
        mobileSync: 1,
        books: books(req.owner),
        entries: journalIndex(req.owner),
        colors,
      }
    })
    api.post('/sync/read', async (req) => {
      const ids = z.array(numeric).max(40).parse(req.body)
      const rows = db
        .prepare(
          'SELECT * FROM entries WHERE deleted_at IS NULL AND owner=? AND id IN (SELECT value FROM json_each(?))',
        )
        .all(req.owner, JSON.stringify(ids))
      return (rows as ReturnType<typeof get>[]).map((row) => view(row))
    })
    api.get('/entries/:id', async (req) => view(get(req.owner, params(req))))
    api.post('/place/search', throttle, async (req) => searchPlaces(searchInput.parse(req.body)))
    api.post('/place', async (req) => resolvePlace(lookup.parse(req.body), req.owner))
    api.post('/snippets', async (req) => snippets(req.owner, z.array(numeric).max(80).parse(req.body)))
    api.post('/search', async (req) =>
      searchEntries(req.owner, z.object({ q: z.string().trim().min(1).max(1024) }).parse(req.body).q),
    )
    // Compatibility with clients already open during a deployment.
    api.get('/state', async (req) => {
      const { name, admin } = db
        .prepare('SELECT name,admin FROM users WHERE id=?')
        .get(req.owner) as User
      return {
        user: { name, admin: !!admin },
        books: books(req.owner),
        entries: list(req.owner).map((row) => view(row)),
        colors,
      }
    })
    api.get('/users', async (req) => {
      admin(req)
      return db.prepare('SELECT id,name,admin FROM users ORDER BY id').all()
    })
    api.post('/users', async (req) => {
      admin(req)
      const { name, password } = credentials.parse(req.body)
      const digest = await hash(password)
      check(!findUser(name), '该用户名已存在', 409)
      db.prepare('INSERT INTO users(name,password) VALUES(?,?)').run(name, digest)
      return { ok: true }
    })
    api.post('/password', throttle, async (req) => {
      const { password, current, user } = z
        .object({
          password: credentials.shape.password,
          current: z.string().max(256).optional(),
          user: numeric.optional(),
        })
        .parse(req.body)
      const target = user ?? req.owner
      const u = db.prepare('SELECT * FROM users WHERE id=?').get(target) as User | undefined
      check(u, '用户不存在', 404)
      if (target !== req.owner) admin(req)
      else check(await verify(u, current || ''), '当前密码错误', 403)
      const changed = db
        .prepare('UPDATE users SET password=?, version=version+1 WHERE id=? AND version=?')
        .run(await hash(password), target, u.version)
      check(changed.changes, '密码已变更，请重新登录', 409)
      if (target === req.owner) req.session.set('version', u.version + 1)
      return { ok: true }
    })
    api.post('/books', async (req) => {
      const { name, color } = bookSchema.parse(req.body)
      const bid = z.object({ id: numeric.optional() }).parse(req.body).id
      const all = books(req.owner)
      check(!all.some((b) => b.name === name && b.id !== bid), '日记本重名', 409)
      if (!bid) return { id: createBook(req.owner, name, color) }
      check(
        db
          .prepare('UPDATE books SET name=?,color=? WHERE owner=? AND id=?')
          .run(name, color, req.owner, bid).changes,
        '日记本不存在',
        404,
      )
      return { id: bid }
    })
    api.delete('/books/:id', async (req) => {
      check(
        db
          .prepare(
            'DELETE FROM books WHERE owner=? AND id=? AND NOT EXISTS(SELECT 1 FROM entries WHERE book=books.id)',
          )
          .run(req.owner, params(req)).changes,
        '只能删除空日记本',
      )
      return { ok: true }
    })
    api.post('/import', async (req) => {
      check(!changing.has(req.owner), '已有导入任务', 409)
      changing.add(req.owner)
      try {
        const { files } = await req.saveRequestFiles({ limits: { files: 1, fileSize: 8 * 1024 ** 3 } })
        check(files.length === 1 && !files[0].file.truncated, '请上传一个不超过 8 GiB 的 ZIP 文件')
        return await importZip(req.owner, files[0].filepath)
      } catch (e) {
        if (e instanceof z.ZodError || !(e as { statusCode?: number }).statusCode)
          check(false, '导入失败，请检查 ZIP 是否完整、包含未加密的 Day One JSON 和支持的媒体格式')
        throw e
      } finally {
        changing.delete(req.owner)
      }
    })
    api.get('/export', async (req, res) =>
      res
        .type('application/zip')
        .header('Content-Disposition', 'attachment; filename="DayOne.zip"')
        .send(exportZip(req.owner)),
    )
    for (const trashed of [false, true]) {
      api.get(trashed ? '/trash/:id/media/:index' : '/media/:id/:index', async (req, res) => {
        const { index } = z.object({ index: z.coerce.number().int().nonnegative() }).parse(req.params)
        const row = (trashed ? getTrashed : get)(req.owner, params(req))
        const {
          revision,
          v,
          asset,
          preview: size,
        } = req.query as {
          revision?: string
          v?: string
          asset?: string
          preview?: string
        }
        const expected = revision ?? (trashed ? v : undefined)
        if (expected !== undefined) check(Number(expected) === row.rev, '附件已有更新，请同步日记', 409)
        const media = parse(row).media
        const m = asset ? media.find((m) => m.identifier === asset) : media[index]
        check(m?.file, '附件缺失', 404)
        if (size) {
          const source = m.kind === 'photos' ? m.file : m.poster
          check(source, '无预览', 404)
          const dest = await preview(req.owner, source, size === 'small')
          return res.type('image/jpeg').send(createReadStream(dest))
        }
        const ext = extname(m.file)
        if (ext === '.pdf') res.header('Content-Disposition', 'attachment; filename="journal.pdf"')
        return res.sendFile(m.file, directory(req.owner), { cacheControl: false })
      })
    }
    api.patch('/entries/:id', async (req) => {
      const row = get(req.owner, params(req)),
        { entry } = parse(row)
      const { star, pin, rev } = z
        .object({ star: z.boolean().optional(), pin: z.boolean().optional(), rev: numeric })
        .parse(req.body)
      check(row.rev === rev, '日记已有更新，请刷新', 409)
      entry.starred = star ?? entry.starred
      entry.isPinned = pin ?? entry.isPinned
      entry.modifiedDate = new Date().toISOString()
      db.prepare('UPDATE entries SET raw=?,rev=rev+1 WHERE id=?').run(JSON.stringify(entry), row.id)
      return { ok: true }
    })
    api.get('/trash', async (req) => {
      expireTrash()
      return db
        .prepare(
          `SELECT id,book,rev,local AS date,substr(json_extract(raw,'$.text'),1,140) AS text,
        deleted_at AS deletedAt FROM entries WHERE owner=? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC,id DESC`,
        )
        .all(req.owner)
    })
    api.get('/trash/:id', async (req) => view(getTrashed(req.owner, params(req)), true))
    for (const action of ['restore', 'purge'] as const) {
      api.post('/trash/:id/' + action, async (req) =>
        transaction(() => {
          expireTrash()
          const id = params(req)
          const { rev } = z.object({ rev: numeric }).parse(req.body)
          const row = db
            .prepare('SELECT rev FROM entries WHERE owner=? AND id=? AND deleted_at IS NOT NULL')
            .get(req.owner, id)
          check(row, '这篇日记已不在垃圾箱中', 404)
          check(row.rev === rev, '垃圾箱已更新，请刷新', 409)
          if (action === 'restore') {
            db.prepare('UPDATE entries SET deleted_at=NULL,rev=rev+1 WHERE owner=? AND id=?').run(
              req.owner,
              id,
            )
            return view(get(req.owner, id))
          }
          db.prepare('DELETE FROM entries WHERE owner=? AND id=?').run(req.owner, id)
          return { ok: true }
        }),
      )
    }
    api.delete('/entries/:id', async (req) => {
      const row = get(req.owner, params(req))
      check(row.rev === z.object({ rev: numeric }).parse(req.body).rev, '日记已有更新，请刷新', 409)
      db.prepare('UPDATE entries SET deleted_at=?,rev=rev+1 WHERE id=?').run(Date.now(), row.id)
      return { ok: true }
    })
    // Closing a writer and moving its entry must be atomic with a late save/retry.
    const moveToTrash = async (req: FastifyRequest) => {
      const { writer } = z.object({ writer: z.uuid() }).parse(req.params)
      const body = z
        .object({
          account: z.string(),
          id: numeric.optional(),
          rev: numeric.optional(),
          deletedAt: z.number().int().positive().optional(),
        })
        .parse(req.body)
      check(findUser(body.account)?.id === req.owner, '账号已切换，请重新打开日记', 409)
      return transaction(() => {
        const receipt = db
          .prepare('SELECT seq,entry,rev FROM editor_saves WHERE owner=? AND writer=?')
          .get(req.owner, writer)
        if (receipt?.seq === 0) return { id: receipt.entry }
        const id = receipt?.entry ?? body.id
        check(!body.id || id === body.id, '草稿与日记不匹配', 409)
        if (id) {
          const row = db
            .prepare('SELECT rev,deleted_at FROM entries WHERE owner=? AND id=?')
            .get(req.owner, id)
          if (row && row.deleted_at === null) {
            check(row.rev === (receipt?.rev ?? body.rev), '日记已有更新，请刷新后重试', 409)
            db.prepare('UPDATE entries SET deleted_at=?,rev=rev+1 WHERE owner=? AND id=?').run(
              Math.min(Date.now(), body.deletedAt ?? Date.now()),
              req.owner,
              id,
            )
          }
        }
        db.prepare(
          "INSERT OR REPLACE INTO editor_saves(owner,writer,seq,entry,rev,removed) VALUES(?,?,0,?,NULL,'[]')",
        ).run(req.owner, writer, id ?? null)
        return { id }
      })
    }
    api.delete('/editor-saves/:writer', moveToTrash)
    api.post('/trash/move/:writer', moveToTrash)
    api.post('/entries', async (req) => {
      const { files, values } = await req.saveRequestFiles({
        limits: { fileSize: 1024 ** 3, files: 60 },
      })
      const field = z.object({ value: z.string() }).parse(values.payload)
      const raw: unknown = JSON.parse(field.value)
      const d = z
        .object({
          autosave: z
            .object({
              writer: z.uuid(),
              seq: numeric,
              account: z.string(),
              copyFrom: numeric.optional(),
              replay: z.boolean().optional(),
            })
            .optional(),
          id: numeric.optional(),
          rev: numeric.optional(),
          book: numeric,
          date: z.string(),
          zone: z.string(),
          location: locationInput.nullish(),
          text: z.string().max(4000000),
          tags: z.array(z.string()),
          keep: z.array(z.string()),
          // File inputs use stable IDs so their placeholders can be edited before upload.
          uploadIds: z
            .array(z.string().regex(/^[A-F0-9]{32}$/))
            .max(60)
            .optional(),
        })
        .parse(raw)
      check(
        books(req.owner).some((b) => b.id === d.book),
        '请选择日记本',
      )
      const dt = DateTime.fromISO(d.date, { zone: d.zone })
      check(dt.isValid, '日期无效')
      const save = d.autosave
      if (save) check(findUser(save.account)?.id === req.owner, '账号已切换，请重新打开日记', 409)
      const receipt = () =>
        save
          ? (db
              .prepare('SELECT seq,entry,rev,removed FROM editor_saves WHERE owner=? AND writer=?')
              .get(req.owner, save.writer) as
              { seq: number; entry: number; rev: number; removed: string } | undefined)
          : undefined
      const last = receipt()
      check(last?.seq !== 0, '这篇日记已删除', 409)
      const entryId = last?.entry ?? d.id
      check(!d.id || entryId === d.id, '草稿与日记不匹配', 409)
      // Mobile outbox records are immutable. A lost response can be acknowledged
      // even after another client has edited or deleted the committed entry.
      if (save?.replay && last?.seq === save.seq) return { id: last.entry, rev: last.rev }
      const row = entryId ? get(req.owner, entryId) : undefined
      if (last && save) {
        check(row?.rev === last.rev && save.seq >= last.seq, '日记已有更新，已保留本机草稿', 409)
        if (save.seq === last.seq) return { id: last.entry, rev: last.rev }
      }
      const expectedRev = last?.rev ?? d.rev
      if (row) check(row.rev === expectedRev, '日记已有更新，已保留本机草稿', 409)
      const source = !row && save?.copyFrom ? get(req.owner, save.copyFrom) : undefined
      const copy = source ? parse(source) : undefined
      const original = row ? parse(row) : copy
      if (copy) {
        check(
          d.keep.every((identifier) => copy.media.some((m) => m.identifier === identifier)),
          '原日记的附件已变更，请检查草稿附件',
          409,
        )
        copy.entry.uuid = id()
      }
      // Undo may put an attachment back after its removal has already synced.
      type RemovedAsset = { media: Media; asset?: NonNullable<Entry['photos']>[number] }
      const retired = new Map<string, RemovedAsset>(last ? JSON.parse(last.removed) : [])
      const requested = new Set([...d.keep, ...(d.uploadIds ?? [])])
      if (original)
        for (const [identifier, saved] of retired) {
          if (!requested.has(identifier)) continue
          original.media.push(saved.media)
          if (saved.asset) (original.entry[saved.media.kind] ??= []).push(saved.asset)
          retired.delete(identifier)
        }
      const previousIds = new Set(original?.media.map((m) => m.identifier))
      const keep = new Set(d.keep)
      if (last || copy)
        for (const identifier of d.uploadIds ?? []) if (previousIds.has(identifier)) keep.add(identifier)
      if (d.uploadIds) {
        const ids = new Set(d.uploadIds)
        check(
          ids.size === files.length &&
            ids.size === d.uploadIds.length &&
            (!!last || !!copy || !original?.media.some((m) => ids.has(m.identifier))),
          '附件标识不匹配',
        )
      }
      const e: Entry = original?.entry ?? {
        uuid: id(),
        timeZone: d.zone,
        text: '',
        creationDate: '',
        starred: false,
        isPinned: false,
      }
      const media = original?.media.filter((m) => keep.has(m.identifier)) || []
      const removed = original?.media.filter((m) => !keep.has(m.identifier)) || []
      if (save)
        for (const m of removed)
          retired.set(m.identifier, {
            media: m,
            asset: e[m.kind]?.find((a) => a.identifier === m.identifier),
          })
      for (const k of kinds) if (e[k]) e[k] = e[k].filter((a) => keep.has(a.identifier))
      let body = d.text
      const removedIds = new Set(removed.map((m) => m.identifier))
      for (const r of references(body).reverse()) {
        if (removedIds.has(r.id)) body = body.slice(0, r.from) + body.slice(r.to)
      }
      using uploads = new MediaBatch()
      for (const [i, upload] of files.entries()) {
        if ((last || copy) && d.uploadIds && previousIds.has(d.uploadIds[i])) continue
        check(!upload.file.truncated, '附件过大')
        const ext = extname(upload.filename).slice(1).toLowerCase()
        const kind = kinds.find((k) => extensions[k].includes(ext))
        check(kind, '不支持此附件格式')
        const { file, md5, path } = await uploads.store(
          req.owner,
          createReadStream(upload.filepath),
          ext,
          kind,
        )
        const { width, height } =
          kind === 'photos' ? await sharp(path).metadata() : { width: 16, height: 9 }
        const identifier = d.uploadIds?.[i] ?? id(),
          position = Math.max(-1, ...media.map((m) => m.position)) + 1
        media.push({ kind, identifier, width, height, position, file })
        const items = (e[kind] ??= [])
        items.push({
          identifier,
          width,
          height,
          orderInEntry: position,
          md5,
          type: ext,
          fileSize: statSync(path).size,
        })
        if (!d.uploadIds) body += '\n\n' + marker({ kind, identifier })
      }
      check(
        body.trim() ||
          media.length ||
          (save && row) ||
          (original && !original.entry.text && !original.media.length),
        '请填写正文或添加媒体',
      )
      if (copy || body !== e.text || removed.length || files.length) {
        delete e.richText
        const order = new Map<string, number>()
        for (const ref of references(body)) {
          if (!order.has(ref.id)) order.set(ref.id, order.size)
        }
        for (const m of media) if (!order.has(m.identifier)) order.set(m.identifier, order.size)
        for (const m of media) m.position = order.get(m.identifier)!
        media.sort((a, b) => a.position - b.position)
        for (const k of kinds) {
          const assets = e[k]
          if (!assets) continue
          for (const asset of assets)
            asset.orderInEntry = order.get(asset.identifier) ?? asset.orderInEntry
          assets.sort((a, b) => a.orderInEntry - b.orderInEntry)
        }
      }
      // Omitted fields preserve the full Day One object, including imported address metadata.
      if (d.location === null) delete e.location
      else if (d.location) e.location = d.location
      Object.assign(e, {
        text: body,
        tags: d.tags,
        timeZone: d.zone,
        creationDate: dt.toUTC().toISO(),
        modifiedDate: new Date().toISOString(),
      })
      return transaction(() => {
        // File I/O can yield to another request, so recheck inside the SQLite transaction.
        const latest = receipt()
        if (save && latest?.seq === save.seq) return { id: latest.entry, rev: latest.rev }
        check(latest?.seq === last?.seq, '更新正在同步，请重试', 409)
        if (source) check(get(req.owner, source.id).rev === source.rev, '原日记已有更新', 409)
        uploads.publish()
        let eid = entryId
        if (eid) {
          const updated = db
            .prepare(
              'UPDATE entries SET raw=?,media=?,book=?,local=?,rev=rev+1 WHERE id=? AND owner=? AND rev=? AND deleted_at IS NULL',
            )
            .run(
              JSON.stringify(e),
              JSON.stringify(media),
              d.book,
              local(e),
              eid,
              req.owner,
              expectedRev!,
            )
          check(updated.changes, '日记已有更新，请刷新后重试', 409)
        } else eid = insert(req.owner, d.book, e, media)
        const rev = entryId ? expectedRev! + 1 : 1
        if (save)
          db.prepare(
            'INSERT INTO editor_saves(owner,writer,seq,entry,rev,removed) VALUES(?,?,?,?,?,?) ON CONFLICT(owner,writer) DO UPDATE SET seq=excluded.seq,rev=excluded.rev,removed=excluded.removed',
          ).run(req.owner, save.writer, save.seq, eid, rev, JSON.stringify([...retired]))
        return { id: eid, rev }
      })
    })
  },
  { prefix: '/api/calendar-journal' },
)
await app.listen({ host: process.env.HOST || '0.0.0.0', port: Number(process.env.PORT || 8080) })
