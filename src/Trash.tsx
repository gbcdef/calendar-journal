import { useEffect, useState } from 'react'
import { ChevronLeft } from 'lucide-react'
import { api, message, Modal, plain, type Item } from './shared'
import { actOnTrash, localTrash, readTrashedDraft, type TrashItem } from './drafts'
import { EntryArticle, type ArticleItem } from './EntryArticle'

export default function Trash({
  account,
  close,
  refresh,
  resume,
}: {
  account: string
  close: () => void
  refresh: () => Promise<void>
  resume: (item?: Item) => void
}) {
  const [items, setItems] = useState<TrashItem[]>([])
  const [selection, select] = useState<TrashItem>()
  const [busy, wait] = useState(true),
    [error, fail] = useState('')
  async function load() {
    const local = await localTrash(account)
    try {
      const server = await api<TrashItem[]>('trash')
      const rows = server.map((row) => ({ ...row, ...local.find((d) => d.id === row.id) }))
      setItems(
        [
          ...rows,
          ...local
            .filter((d) => !d.id || !server.some((s) => s.id === d.id))
            .map((d) => ({ ...d, id: undefined })),
        ].sort((a, b) => b.deletedAt - a.deletedAt),
      )
    } catch (e) {
      setItems(local.filter((d) => !d.id))
      throw e
    }
  }
  useEffect(() => {
    void load()
      .catch((e) => fail(message(e)))
      .finally(() => wait(false))
  }, [account])
  async function change(item: TrashItem, restore: boolean) {
    if (busy || (!restore && !confirm('永久删除这篇日记？删除后无法恢复。'))) return
    wait(true)
    fail('')
    try {
      const doc = await actOnTrash(account, item, restore)
      if (restore && item.localKey) {
        if (doc) await refresh()
        resume(doc)
        return
      }
      await load()
      if (restore) await refresh()
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
    }
  }
  return (
    <Modal title="垃圾箱" close={close} className="trashDialog" wide={!!selection}>
      <div className="trashList" hidden={!!selection}>
        <p>日记移入垃圾箱后保留 30 天。</p>
        {error && <p role="alert">{error}</p>}
        {!items.length && !error && <p>{busy ? '正在读取…' : '垃圾箱为空'}</p>}
        {items.map((item) => (
          <section className="trashRow" key={item.localKey ?? item.id}>
            <button className="trashEntry" disabled={busy} onClick={() => select(item)}>
              <strong>{plain(item.text ?? '').slice(0, 80) || '空白日记'}</strong>
              <small>
                {item.date.slice(0, 10)} ·{' '}
                {new Date(item.deletedAt + 30 * 86400000).toLocaleDateString('zh-CN')} 到期
              </small>
            </button>
            <div>
              <button disabled={busy} onClick={() => change(item, true)}>
                恢复
              </button>
              <button className="danger" disabled={busy} onClick={() => change(item, false)}>
                永久删除
              </button>
            </div>
          </section>
        ))}
      </div>
      {selection && (
        <>
          <div className="trashBack">
            <button onClick={() => select(undefined)}>
              <ChevronLeft /> 返回垃圾箱
            </button>
            <span>只读</span>
          </div>
          <TrashReader account={account} selected={selection} />
        </>
      )}
    </Modal>
  )
}

function TrashReader({ account, selected }: { account: string; selected: TrashItem }) {
  const [doc, load] = useState<ArticleItem>()
  const [error, fail] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    const urls: string[] = []
    async function read() {
      const server = selected.id
        ? await api<Item>('trash/' + selected.id, undefined, 'GET', controller.signal)
        : undefined
      const local = selected.localKey ? await readTrashedDraft(account, selected.localKey) : undefined
      if (controller.signal.aborted) return
      if (!local) {
        load(server)
        return
      }
      const { fields, files } = local
      const media = fields.media.map((item) => {
        const file = files.get(item.identifier)
        if (!file)
          return (
            server?.media.find((asset) => asset.identifier === item.identifier) ?? {
              ...item,
              src: undefined,
              thumb: undefined,
            }
          )
        const src = URL.createObjectURL(file)
        urls.push(src)
        return { ...item, src, thumb: item.kind === 'photos' ? src : undefined }
      })
      const place = fields.location
      load({
        id: server?.id ?? 0,
        date: fields.date,
        zone: fields.zone,
        text: fields.text,
        tags: fields.tags
          .split(/[,，]/)
          .map((tag) => tag.trim())
          .filter(Boolean),
        place: place === undefined ? server?.place : place?.placeName,
        address: place === undefined ? server?.address : place?.address,
        temperature: server?.temperature,
        weather: server?.weather,
        media,
      })
    }
    void read().catch((e) => {
      if (!controller.signal.aborted) fail(message(e))
    })
    return () => {
      controller.abort()
      urls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [account, selected])
  return (
    <div className="trashReading">
      {doc ? (
        <EntryArticle item={doc} />
      ) : (
        <p role={error ? 'alert' : 'status'}>{error || '正在读取…'}</p>
      )}
    </div>
  )
}
