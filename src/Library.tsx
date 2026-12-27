import { locale, t } from './i18n'
import { useRef, useState, useMemo, useLayoutEffect } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { Music, Play } from 'lucide-react'
import { displayDate, displayMonth, thumb, type Summary } from './shared'

type Tile = { e: Summary; kind: string; photo?: string }
type MediaRow = { title: string; tiles: Tile[] }
export function Library({ source, pick }: { source: Summary[]; pick: (e: Summary) => void }) {
  const scroll = useRef<HTMLDivElement>(null)
  const [width, set] = useState(0)
  useLayoutEffect(() => {
    const el = scroll.current!
    const observer = new ResizeObserver(() => set(el.clientWidth))
    observer.observe(el)
    set(el.clientWidth)
    return () => observer.disconnect()
  }, [])
  const columns = Math.max(3, Math.floor(width / 160))
  const size = (width - (width > 740 ? 56 : 16) + 5) / columns
  const currentLocale = locale()
  const rows = useMemo(() => {
    const rows: MediaRow[] = []
    let month = ''
    for (const e of source) {
      const key = e.date.slice(0, 7)
      Array.from(e.attachments).forEach((kind, i) => {
        if (kind === '-') return
        if (key !== month || !rows.length || rows[rows.length - 1].tiles.length >= columns) {
          rows.push({ title: key !== month ? displayMonth(e.date) : '', tiles: [] })
          month = key
        }
        rows[rows.length - 1].tiles.push({ e, kind, photo: thumb(e, i) })
      })
    }
    return rows
  }, [source, columns, currentLocale])
  const v = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroll.current,
    estimateSize: (i) => size + (rows[i].title ? 48 : 0),
    overscan: 2,
  })
  useLayoutEffect(() => {
    v.measure()
  }, [size, rows, v])
  return (
    <div className="scroll" ref={scroll}>
      <div className="virtual" style={{ height: v.getTotalSize() }}>
        {v.getVirtualItems().map((r) => (
          <div
            key={r.index}
            className="virtualRow"
            style={{ height: r.size, transform: 'translateY(' + r.start + 'px)' }}
          >
            <div
              className="library"
              style={{
                gridTemplateColumns: 'repeat(' + columns + ',minmax(0,1fr))',
                paddingInline: width > 740 ? 28 : 8,
              }}
            >
              {rows[r.index].title && <h3>{rows[r.index].title}</h3>}
              {rows[r.index].tiles.map(({ e, kind, photo }, i) => (
                <button key={i} title={displayDate(e.date)} onClick={() => pick(e)}>
                  {photo ? (
                    <img src={photo} loading="lazy" decoding="async" alt={displayDate(e.date)} />
                  ) : kind === 'a' ? (
                    <Music />
                  ) : kind === 'V' ? (
                    <Play />
                  ) : (
                    'PDF'
                  )}
                  {kind === 'v' && photo && <Play />}
                  <span>{displayDate(e.date)}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      {!rows.length && <div className="empty">{t('noMedia')}</div>}
    </div>
  )
}
