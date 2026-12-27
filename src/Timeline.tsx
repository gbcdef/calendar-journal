import { count, t, type Notice } from './i18n'
import { useCallback, useEffect, useMemo, useState, type RefObject } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { Music, Pin, Star } from 'lucide-react'
import {
  api,
  plain,
  displayMonth,
  displayTime,
  week,
  thumb,
  type Summary,
  type Snippet,
  type Book,
  message,
} from './shared'

function title(e: Summary) {
  if (!e.attachments) return t('blankEntry')
  if (/[vV]/.test(e.attachments)) return t('videoEntry')
  if (e.attachments.includes('a')) return t('recordingEntry')
  return t('photoEntry')
}
type Props = {
  results: Summary[]
  books: Book[]
  active?: number
  pick: (e: Summary) => void
  list: RefObject<HTMLDivElement | null>
}
export function Timeline({ results, books, active, pick, list }: Props) {
  const headers = useMemo(
    () =>
      results.map((e, i) => {
        const prev = results[i - 1]
        return !prev || prev.pin !== e.pin || (!e.pin && prev.date.slice(0, 7) !== e.date.slice(0, 7))
      }),
    [results],
  )
  const v = useVirtualizer({
    count: results.length,
    getScrollElement: () => list.current,
    estimateSize: (i) => (headers[i] ? 135 : 99),
    getItemKey: useCallback((i: number) => results[i].id, [results]),
    overscan: 4,
  })
  const [cache, update] = useState(new Map<number, Snippet>())
  const [error, fail] = useState<Notice>(),
    [retry, again] = useState(0)
  const rows = v.getVirtualItems()
  const need = rows
    .map((r) => results[r.index])
    .filter((e) => cache.get(e.id)?.rev !== e.rev)
    .map((e) => e.id)
    .join(',')
  const current = results.findIndex((e) => e.id === active)
  useEffect(() => {
    if (current >= 0 && list.current?.clientHeight) v.scrollToIndex(current, { align: 'auto' })
  }, [current, active, v, list])
  useEffect(() => {
    if (!need) return
    let live = true
    const t = setTimeout(() => {
      api<Snippet[]>('snippets', need.split(',').map(Number))
        .then((items) => {
          if (!live) return
          fail(undefined)
          update((old) => {
            const next = new Map(old)
            for (const item of items) {
              next.delete(item.id)
              next.set(item.id, item)
            }
            while (next.size > 180) next.delete(next.keys().next().value!)
            return next
          })
        })
        .catch((e) => {
          if (live) fail(message(e))
        })
    }, 45)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [need, retry])
  return (
    <div ref={list} className="scroll">
      {error && <button onClick={() => again(retry + 1)}>{t('retryError', { error: error.text() })}</button>}
      <div className="virtual" style={{ height: v.getTotalSize() }}>
        {rows.map((r) => {
          const e = results[r.index],
            b = books.find((b) => b.id === e.book),
            cover = thumb(e),
            snippet = cache.get(e.id)
          const lines = plain(snippet?.text || '').split('\n')
          return (
            <div
              className="virtualRow"
              key={e.id}
              style={{ transform: 'translateY(' + r.start + 'px)', height: r.size }}
            >
              {headers[r.index] && (
                <div className="sectionLabel">{e.pin ? t('pinned') : displayMonth(e.date)}</div>
              )}
              <button className={'row ' + (active === e.id ? 'chosen' : '')} onClick={() => pick(e)}>
                <div className="stamp">
                  <b>{e.date.slice(8, 10)}</b>
                  {week(e.date, 'short')}
                </div>
                <div className={'summary ' + (!snippet ? 'skeleton' : '')}>
                  <strong>{lines[0] || title(e)}</strong>
                  <div>
                    {lines.slice(1).join(' ').trim() ||
                      snippet?.place ||
                      (e.attachments.length
                        ? count('oneMedia', 'manyMedia', e.attachments.length)
                        : displayTime(e.date))}
                  </div>
                  <small>
                    <i style={{ background: b?.color }} />
                    {b?.name}
                    {e.star && <Star className="gold" fill="currentColor" />}
                    {e.pin && <Pin />}
                    {e.attachments.includes('a') && <Music />}
                  </small>
                </div>
                {cover && (
                  <div className="thumb">
                    <img src={cover} alt="" loading="lazy" decoding="async" />
                    {e.attachments.length > 1 && <small>{e.attachments.length}</small>}
                  </div>
                )}
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
