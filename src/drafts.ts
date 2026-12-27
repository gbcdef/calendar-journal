import { errorNotice, localError, notice, t, type Notice } from './i18n'
import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { api, type Item } from './shared'
import type { Place } from '../server/places.ts'

export type Fields = {
  text: string
  book: number
  tags: string
  date: string
  zone: string
  location?: Place | null
  media: Item['media']
  batchPhoto?: string
}
type Ack = { id?: number; rev?: number; seq: number; media: string[] }
type Draft = {
  attempted?: boolean
  writer: string
  seq: number
  fields: Fields
  ack: Ack
  original?: Item
  copyFrom?: number
}
export type TrashItem = {
  id?: number
  rev?: number
  date: string
  deletedAt: number
  text: string
  localKey?: string
}
type ArchivedDraft = { account: string; fields: Fields; deletedAt: number; entryId?: number }
const retention = 30 * 86400000
interface Schema extends DBSchema {
  trash: { key: string; value: ArchivedDraft }

  drafts: { key: string; value: Draft }
  files: { key: [string, string]; value: File }
}
let database: ReturnType<typeof openDB<Schema>> | undefined
function connect() {
  database ??= openDB<Schema>('calendar-journal-editor', 2, {
    upgrade(db, previous) {
      if (previous < 1) {
        db.createObjectStore('drafts')
        db.createObjectStore('files')
      }
      db.createObjectStore('trash')
    },
  }).catch((e) => {
    database = undefined
    throw e
  })
  return database
}
export async function openDraft(key: string, item?: Item) {
  const db = await connect()
  let draft = await db.get('drafts', key)
  // If a fully synced editor was closed, a fresh New command starts a new note.
  if (
    draft &&
    draft.seq === draft.ack.seq &&
    ((item && item.rev !== draft.ack.rev) ||
      (JSON.parse(key)[1] === 'new' && !sessionStorage.getItem('journal-open-editor')))
  ) {
    await clearDraft(db, key)
    draft = undefined
  }
  const files = new Map<string, File>()
  if (draft) {
    const tx = db.transaction('files')
    await Promise.all(
      draft.fields.media.map(async (m) => {
        const file = await tx.store.get([key, m.identifier])
        if (file) files.set(m.identifier, file)
      }),
    )
  }
  return new DraftSession(db, key, item, draft, files)
}

export class DraftSession {
  db: IDBPDatabase<Schema>
  key: string
  original?: Item
  files: Map<string, File>
  private stored: Set<string>
  writer: string
  copyFrom?: number
  conflict = false
  seq: number
  fields?: Fields
  ack: Ack
  private attempted: boolean
  private deleting = false
  private queued?: Promise<void>
  private local: Promise<void> = Promise.resolve()
  private timer?: ReturnType<typeof setTimeout>
  private firstChange = 0
  private failures = 0
  private stopped = false
  private cancel = new AbortController()
  status?: Notice
  notify = () => {}
  constructor(
    db: IDBPDatabase<Schema>,
    key: string,
    item: Item | undefined,
    draft: Draft | undefined,
    files: Map<string, File>,
  ) {
    this.db = db
    this.key = key
    this.files = files
    this.stored = new Set(files.keys())
    this.original = draft?.original ?? item
    this.attempted = draft?.attempted ?? !!draft
    this.copyFrom = draft?.copyFrom
    this.writer = draft?.writer ?? crypto.randomUUID()
    this.fields = draft?.fields
    this.seq = draft?.seq ?? 0
    this.ack = draft?.ack ?? {
      id: item?.id,
      rev: item?.rev,
      seq: 0,
      media: item?.media.map((m) => m.identifier) ?? [],
    }
    this.status = draft ? notice(this.pending ? 'restoredLocalDraft' : 'saved') : undefined
  }
  get pending() {
    return this.seq > this.ack.seq
  }
  private show(text: Notice) {
    if (!this.stopped) {
      this.status = text
      this.notify()
    }
  }
  private persist() {
    if (!this.fields || this.stopped) return
    const tx = this.db.transaction(['drafts', 'files'], 'readwrite')
    const writes: Promise<unknown>[] = []
    const added: string[] = []
    for (const m of this.fields.media) {
      const id = m.identifier,
        file = this.files.get(id)
      if (file && !this.stored.has(id)) {
        const blobs = tx.objectStore('files')
        writes.push(
          blobs
            .getKey([this.key, id])
            .then((key) => (key ? undefined : blobs.put(file, [this.key, id]))),
        )
        added.push(id)
      }
    }
    writes.push(
      tx.objectStore('drafts').put(
        {
          attempted: this.attempted,
          writer: this.writer,
          seq: this.seq,
          fields: this.fields,
          ack: this.ack,
          original: this.original,
          copyFrom: this.copyFrom,
        },
        this.key,
      ),
    )
    this.local = Promise.all([...writes, tx.done])
      .then(() => {
        for (const id of added) this.stored.add(id)
      })
      .catch((e) => {
        this.show(notice('draftWriteFailed'))
        throw e
      })
    void this.local.catch(() => {})
  }
  change(fields: Fields) {
    if (this.deleting || this.stopped) return
    this.fields = fields
    this.seq++
    this.persist()
    this.show(notice('saving'))
    this.firstChange ||= Date.now()
    this.schedule(Math.min(900, Math.max(0, 4000 - (Date.now() - this.firstChange))))
  }
  schedule(delay = 0) {
    clearTimeout(this.timer)
    if (!this.stopped && !this.deleting && this.pending)
      this.timer = setTimeout(() => void this.flush().catch(() => {}), delay)
  }
  async durable() {
    await this.local
  }
  async saveCopy() {
    if (!this.fields || !this.conflict) return
    this.copyFrom = this.ack.id ?? this.original?.id
    this.ack = {
      seq: 0,
      media: this.fields.media.filter((m) => !this.files.has(m.identifier)).map((m) => m.identifier),
    }
    this.writer = crypto.randomUUID()
    this.conflict = false
    this.change(this.fields)
    await this.flush()
  }
  flush(): Promise<void> {
    if (this.queued) return this.queued
    clearTimeout(this.timer)
    this.queued = this.send().finally(() => {
      this.queued = undefined
    })
    return this.queued
  }
  private async send() {
    try {
      while (!this.stopped && !this.deleting && this.fields && this.pending) {
        // Online saving can still succeed if the browser has exhausted its disk quota.
        await this.local.catch(() => {})
        const fields = this.fields,
          seq = this.seq
        if (!fields.date || (!fields.text.trim() && !fields.media.length && !this.ack.id)) {
          await this.local
          this.show(notice('draftIncomplete'))
          return
        }
        if (!navigator.onLine) throw new TypeError(t('offline'))
        const form = new FormData(),
          known = new Set(this.ack.media)
        const fresh = fields.media.filter(
          (m) => this.files.has(m.identifier) && !known.has(m.identifier),
        )
        form.append(
          'payload',
          JSON.stringify({
            id: this.ack.id,
            rev: this.ack.rev,
            autosave: {
              writer: this.writer,
              seq,
              account: JSON.parse(this.key)[0],
              copyFrom: this.copyFrom,
            },
            book: fields.book,
            date: fields.date,
            zone: fields.zone,
            location: fields.location,
            text: fields.text,
            tags: fields.tags
              .split(/[,，]/)
              .map((t) => t.trim())
              .filter(Boolean),
            keep: fields.media
              .filter((m) => known.has(m.identifier) || !this.files.has(m.identifier))
              .map((m) => m.identifier),
            uploadIds: fresh.map((m) => m.identifier),
          }),
        )
        for (const m of fresh) form.append('media', this.files.get(m.identifier)!)
        if (!this.attempted) {
          this.attempted = true
          this.persist()
          await this.local.catch(() => {})
        }
        this.show(notice('syncing'))
        const r = await api<{ id: number; rev: number }>('entries', form, 'POST', this.cancel.signal)
        if (this.stopped) return
        this.ack = { ...r, seq, media: fields.media.map((m) => m.identifier) }
        this.conflict = false
        this.persist()
        await this.local.catch(() => {})
        this.failures = 0
        this.firstChange = 0
      }
      if (this.seq) this.show(notice('saved'))
    } catch (e) {
      if (this.stopped) return
      const code = (e as { status?: number }).status
      if (code && code < 500 && code !== 429) {
        this.conflict = code === 409 && !this.copyFrom
        await this.local
        this.show({ text: () => t('pendingError', { error: errorNotice(e).text() }) })
      } else {
        // Never claim local durability after an IndexedDB failure.
        await this.local
        this.show(notice('draftWaitingSync'))
        this.schedule(Math.min(30000, 1500 * 2 ** Math.min(this.failures++, 5)))
      }
      throw e
    }
  }
  async remove(fields: Fields) {
    this.deleting = true
    clearTimeout(this.timer)
    try {
      await this.queued?.catch(() => {})
      const account = JSON.parse(this.key)[0]
      const deletedAt = Date.now()
      const remote = !!this.ack.id || this.attempted
      const result = remote
        ? await api<{ id?: number }>('trash/move/' + this.writer, {
            account,
            id: this.ack.id,
            rev: this.ack.rev,
            deletedAt,
          })
        : undefined
      const tx = this.db.transaction(['drafts', 'files', 'trash'], 'readwrite')
      if (!result?.id || this.pending) {
        await tx
          .objectStore('trash')
          .put({ account, fields, deletedAt, entryId: result?.id }, this.writer)
        for (const m of fields.media) {
          const file = this.files.get(m.identifier)
          if (file) await tx.objectStore('files').put(file, [this.writer, m.identifier])
        }
      }
      await tx.objectStore('files').delete(fileRange(this.key))
      await tx.objectStore('drafts').delete(this.key)
      await tx.done
      this.dispose()
      return remote
    } finally {
      this.deleting = false
    }
  }
  async clear() {
    await clearDraft(this.db, this.key)
  }
  dispose() {
    this.stopped = true
    this.cancel.abort()
    clearTimeout(this.timer)
  }
}

const fileRange = (key: string) => IDBKeyRange.bound([key, ''], [key, '\uffff'])

export async function localTrash(account: string): Promise<TrashItem[]> {
  const db = await connect()
  const tx = db.transaction(['trash', 'files'], 'readwrite')
  const items: TrashItem[] = []
  for (
    let cursor = await tx.objectStore('trash').openCursor();
    cursor;
    cursor = await cursor.continue()
  ) {
    const { deletedAt, fields, entryId, account: owner } = cursor.value
    if (deletedAt + retention <= Date.now()) {
      await tx.objectStore('files').delete(fileRange(cursor.key))
      await cursor.delete()
    } else if (owner === account) {
      items.push({ id: entryId, date: fields.date, text: fields.text, deletedAt, localKey: cursor.key })
    }
  }
  await tx.done
  return items
}

export async function readTrashedDraft(account: string, key: string) {
  const db = await connect()
  const tx = db.transaction(['trash', 'files'])
  const archived = await tx.objectStore('trash').get(key)
  if (!archived || archived.account !== account || archived.deletedAt + retention <= Date.now())
    throw localError('draftNotInTrash')
  const files = new Map<string, File>()
  await Promise.all(
    archived.fields.media.map(async ({ identifier }) => {
      const file = await tx.objectStore('files').get([key, identifier])
      if (file) files.set(identifier, file)
    }),
  )
  await tx.done
  return { fields: archived.fields, files }
}

export async function actOnTrash(account: string, item: TrashItem, restore: boolean) {
  const db = await connect()
  const target = JSON.stringify([account, item.id ?? 'new'])
  const action = async () => {
    const local = item.localKey ? await db.get('trash', item.localKey) : undefined
    if (item.localKey && (!local || local.account !== account || local.deletedAt + retention <= Date.now()))
      throw localError('draftNotInTrash')
    if (restore && local && (await db.get('drafts', target))) throw localError('finishEditingDraft')
    const doc =
      item.id && item.rev
        ? await api<Item>('trash/' + item.id + (restore ? '/restore' : '/purge'), { rev: item.rev })
        : undefined
    if (local && item.localKey) {
      const tx = db.transaction(['trash', 'files', 'drafts'], 'readwrite')
      if (restore) {
        const media = (doc?.media ?? []).map((m) => m.identifier)
        await tx
          .objectStore('drafts')
          .put(
            {
              writer: crypto.randomUUID(),
              attempted: false,
              seq: 1,
              fields: local.fields,
              original: doc,
              ack: { id: doc?.id, rev: doc?.rev, seq: 0, media },
            },
            target,
          )
        for (const m of local.fields.media) {
          const file = await tx.objectStore('files').get([item.localKey, m.identifier])
          if (file) await tx.objectStore('files').put(file, [target, m.identifier])
        }
      }
      await tx.objectStore('files').delete(fileRange(item.localKey))
      await tx.objectStore('trash').delete(item.localKey)
      await tx.done
    }
    return doc
  }
  return navigator.locks
    ? navigator.locks.request('journal-editor:' + target, { ifAvailable: true }, (lock) => {
        if (!lock) throw localError('closeEditingTab')
        return action()
      })
    : action()
}

async function clearDraft(db: IDBPDatabase<Schema>, key: string) {
  const tx = db.transaction(['files', 'drafts'], 'readwrite')
  await Promise.all([
    tx.objectStore('drafts').delete(key),
    tx.objectStore('files').delete(IDBKeyRange.bound([key, ''], [key, '\uffff'])),
    tx.done,
  ])
}

// Resume drafts left in the list or in a previously closed tab after reconnecting.
export async function syncPending(account: string) {
  if (!navigator.onLine || !navigator.locks) return false
  const db = await connect()
  let updated = false
  for (const key of await db.getAllKeys('drafts')) {
    const [owner, slot] = JSON.parse(key)
    if (owner !== account || location.hash === (slot === 'new' ? '#/new' : '#/edit/' + slot)) continue
    await navigator.locks.request('journal-editor:' + key, { ifAvailable: true }, async (lock) => {
      if (!lock) return
      const draft = await db.get('drafts', key)
      if (!draft || draft.seq === draft.ack.seq) return
      const session = await openDraft(key)
      try {
        await session.flush()
        if (!session.pending) {
          await session.clear()
          updated = true
        }
      } catch {
        /* Keep unsynced work for the next connection or editor session. */
      } finally {
        session.dispose()
      }
    })
  }
  return updated
}
