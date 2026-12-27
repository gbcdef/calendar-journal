import { useState, useEffect, type ReactNode, type FormEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Upload,
  FolderOpen,
  FileDown,
  PenLine,
  Search,
  X,
  Footprints,
  CarFront,
  Undo2,
} from 'lucide-react'
import { Modal, api, message } from './shared'
import type { Travel } from '../server/travel.ts'
import { TripMap } from './TripMap'
import './travel.css'

const root = '/api/calendar-journal/trips/'
const outputs = {
  'merged.gpx': '合并轨迹',
  'walking.gpx': '步行轨迹',
  'vehicle.gpx': '坐车轨迹',
  'index.html': '独立网页',
  'segments.csv': '行程明细',
  'routes.kml': '双色线路',
}
const km = (n: number) => n.toFixed(2)
const size = (n: number) => (n / 1024).toFixed(1) + ' KB'
const link = (t: Travel) => '#/trips/' + t.id
const route = () => location.hash.split('/')[2] || ''
type Saved = { trip: Travel; existing: boolean }
function useEscape(close: () => void, disabled = false) {
  useEffect(() => {
    if (disabled) return
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [close, disabled])
}
function Files({ trip, close }: { trip: Travel; close: () => void }) {
  useEscape(close)
  const path = root + trip.id
  return (
    <Modal title="旅行文件" close={close}>
      <div className="tripFiles">
        <p>
          {trip.title} · {trip.counts.points.toLocaleString()} 个轨迹点
        </p>
        <a className="bundle" href={path + '/archive'} download>
          <FileDown />
          打包下载原件和全部结果 · ZIP
        </a>
        <h3>处理结果</h3>
        {Object.entries(outputs).map(([name, label]) => (
          <a key={name} download href={path + '/file/processed?name=' + name}>
            {label}
            <span>{name} ↓</span>
          </a>
        ))}
        <h3>原始 GPX · {trip.originals.length} 份</h3>
        {trip.originals.map((f) => (
          <a key={f.name} download href={path + '/file/originals?name=' + encodeURIComponent(f.name)}>
            {f.name}
            <span>{size(f.bytes)} ↓</span>
          </a>
        ))}
        <p>独立网页可离线查看和回放。分享文件会同时分享精确位置和记录时间。</p>
      </div>
    </Modal>
  )
}
function Edit({
  trip,
  close,
  done,
}: {
  trip?: Travel
  close: () => void
  done: (saved: Saved) => void
}) {
  const [added, add] = useState<File[]>([]),
    [removed, mark] = useState<string[]>([])
  const [error, warn] = useState(''),
    [busy, wait] = useState(false)
  useEscape(close, busy)
  const kept = trip?.originals.filter((f) => !removed.includes(f.name)) || []
  const count = kept.length + added.length
  const bytes = kept.reduce((s, f) => s + f.bytes, 0) + added.reduce((s, f) => s + f.size, 0)
  const names = [...kept, ...added].map((f) => f.name.normalize('NFC').toUpperCase())
  const problem = names.some((n) => !n.endsWith('.GPX'))
    ? '请选择 GPX 文件'
    : new Set(names).size !== count
      ? '有重名文件，请先移除旧文件或重命名新文件'
      : count < 1
        ? '请至少保留一份 GPX'
        : count > 100
          ? '最多 100 份 GPX'
          : bytes > 32 * 1024 ** 2
            ? '总大小不能超过 32 MiB'
            : ''
  function append(files: FileList) {
    const more = Array.from(files)
    add((prev) => prev.concat(more))
    warn('')
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || problem) return
    const form = new FormData(e.currentTarget)
    if (trip) form.append('revision', String(trip.revision))
    for (const name of removed) form.append('remove', name)
    for (const file of added) form.append('files', file)
    wait(true)
    warn('')
    try {
      done(await api<Saved>(trip ? 'trips/' + trip.id + '/edit' : 'trips', form))
    } catch (e) {
      warn(message(e))
      wait(false)
    }
  }
  return (
    <Modal
      title={trip ? '编辑旅行' : '导入旅行'}
      close={() => {
        if (!busy) close()
      }}
    >
      <form className="tripForm" onSubmit={save}>
        <label>
          旅行名称
          <input
            name="title"
            defaultValue={trip?.title}
            maxLength={60}
            required={!!trip}
            placeholder="选填，默认使用出发日期"
            disabled={busy}
          />
        </label>
        <label
          className="tripDrop"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            if (!busy) append(e.dataTransfer.files)
          }}
        >
          <Upload />
          点击选择或拖入 GPX 文件
          <input
            type="file"
            accept=".gpx"
            multiple
            disabled={busy}
            onChange={(e) => {
              if (e.target.files) append(e.target.files)
              e.target.value = ''
            }}
          />
        </label>
        <div className="spread">
          轨迹文件
          <small>
            {count} 份{' '}
            {trip && (
              <>
                · 新增 {added.length} · 移除 {removed.length}{' '}
              </>
            )}
            · {(bytes / 1024 ** 2).toFixed(2)} MiB
          </small>
        </div>
        <div className="tripInventory">
          {added.map((f, i) => (
            <div key={i}>
              <div>
                {f.name}
                <small>新增 · {size(f.size)}</small>
              </div>
              <button
                type="button"
                title="取消添加"
                disabled={busy}
                onClick={() => {
                  add(added.filter((_, j) => j !== i))
                  warn('')
                }}
              >
                <X />
              </button>
            </div>
          ))}
          {trip?.originals.map((f) => {
            const off = removed.includes(f.name)
            return (
              <div key={f.name}>
                <div className={off ? 'removed' : ''}>
                  {f.name}
                  <small>{size(f.bytes)}</small>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  aria-pressed={off}
                  onClick={() => {
                    mark(off ? removed.filter((n) => n !== f.name) : [...removed, f.name])
                    warn('')
                  }}
                >
                  {off ? (
                    <>
                      <Undo2 />
                      撤销移除
                    </>
                  ) : (
                    '移除'
                  )}
                </button>
              </div>
            )
          })}
        </div>
        <small>
          每趟最多 100 份、32 MiB、12 万个轨迹点。
          {trip
            ? '保存后重新整理轨迹，移除的原件会单独归档。'
            : '原件会完整保留。打开地图时，在线底图服务会收到瓦片范围和 IP。'}
        </small>
        {error || (problem && (trip || count > 0)) ? <div role="alert">{error || problem}</div> : null}
        <div className="actions">
          <button type="button" onClick={close} disabled={busy}>
            取消
          </button>
          <button className="primary" disabled={busy || !!problem}>
            {busy ? '正在整理轨迹…' : trip ? '保存修改' : '导入并查看地图'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
function FirstTrip({ start }: { start: () => void }) {
  return (
    <div className="firstTrip">
      <svg viewBox="0 0 300 154" aria-hidden="true">
        <circle cx="202" cy="43" r="23" fill="#ffdb92" />
        <path fill="#dcedfc" d="M20 121 107 20l54 57 25-22 85 66Z" />
        <path fill="#f5fbff" d="m77 55 30-35 34 36-20-7-10 12-11-15Z" />
        <path fill="#a4d5ff" d="M4 125q75-103 189 1Z" />
        <path fill="#a5e6d7" d="M63 126Q192 54 299 126Z" />
        <path
          fill="none"
          d="M55 115c8-27 64-23 79-4s93 18 87-31"
          stroke="#116eb5"
          strokeWidth="3"
          strokeDasharray="4 7"
          strokeLinecap="round"
        />
        <circle cx="55" cy="115" r="6" fill="white" stroke="#116eb5" strokeWidth="3" />
        <path fill="#1089de" d="M221 84s-17-16-17-27a17 17 0 0 1 34 0c0 11-17 27-17 27Z" />
        <circle cx="221" cy="57" r="6" fill="white" />
      </svg>
      <h2>导入第一趟旅行</h2>
      <p>选择同一趟旅行的 GPX 文件，自动合并轨迹，区分步行和坐车。</p>
      <button className="primary" onClick={start}>
        选择轨迹文件
        <ArrowRight />
      </button>
    </div>
  )
}
type Dialog = { type: 'edit'; trip?: Travel } | { type: 'files'; trip: Travel }
export default function TravelLibrary({ controls }: { controls: ReactNode }) {
  const [trips, set] = useState<Travel[]>(),
    [error, warn] = useState(''),
    [retry, reload] = useState(0)
  const [id, choose] = useState(route),
    [existing, duplicate] = useState('')
  const [dialog, open] = useState<Dialog>(),
    [q, search] = useState(''),
    [date, filter] = useState('')
  useEffect(() => {
    const change = () => {
      choose(route())
      if (!route()) duplicate('')
      open(undefined)
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    api<Travel[]>('trips', undefined, 'GET', controller.signal)
      .then(set)
      .catch((e) => {
        if (!controller.signal.aborted) warn(message(e))
      })
    return () => controller.abort()
  }, [retry])
  const active = trips?.find((t) => t.id === id)
  function done({ trip, existing }: Saved) {
    set((prev) =>
      [trip, ...(prev || []).filter((t) => t.id !== trip.id)].sort(
        (a, b) => b.start.localeCompare(a.start) || b.created.localeCompare(a.created),
      ),
    )
    open(undefined)
    duplicate(existing ? trip.id : '')
    if (!dialog?.trip || id) location.hash = link(trip)
  }
  function edit(trip?: Travel) {
    open({ type: 'edit', trip })
  }
  function files(trip: Travel) {
    open({ type: 'files', trip })
  }
  const close = () => open(undefined)
  const shown = trips?.filter(
    (t) =>
      t.title.toLowerCase().includes(q.trim().toLowerCase()) &&
      (!date || (t.start <= date && date <= t.end)),
  )
  return (
    <section className="overview travel">
      <header>
        {controls}
        {id ? (
          <>
            <a href="#/trips" aria-label="所有旅行">
              <ArrowLeft />
            </a>
            <h2>{active?.title || '旅行足迹'}</h2>
            {active && (
              <>
                <button aria-label="编辑旅行" onClick={() => edit(active)}>
                  <PenLine />
                  <span>编辑</span>
                </button>
                <button className="primary" aria-label="旅行文件" onClick={() => files(active)}>
                  <FolderOpen />
                  <span>旅行文件</span>
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <h2>旅行足迹</h2>
            <button className="primary" disabled={!trips} onClick={() => edit()}>
              <Upload />
              导入 GPX
            </button>
          </>
        )}
      </header>
      {error ? (
        <div className="empty">
          {error}
          <button
            onClick={() => {
              warn('')
              reload(retry + 1)
            }}
          >
            重试
          </button>
        </div>
      ) : !trips ? (
        <div className="loading">正在读取旅行…</div>
      ) : active ? (
        <>
          {existing === id && (
            <div role="status">
              已导入过这批文件，已打开原旅行。
              <button aria-label="知道了" onClick={() => duplicate('')}>
                <X />
              </button>
            </div>
          )}
          <TripMap key={id + '-' + active.revision} src={root + id + '/map'} />
        </>
      ) : id ? (
        <div className="empty">
          旅行不存在或无权查看<a href="#/trips">所有旅行</a>
        </div>
      ) : !trips.length ? (
        <FirstTrip start={() => edit()} />
      ) : (
        <div className="tripScroll">
          <div className="tripList">
            <div className="tripTools">
              <div>
                <h2>我的旅行</h2>
                <p>
                  {trips.length} 趟旅行 · 累计 {km(trips.reduce((s, t) => s + t.walking + t.vehicle, 0))}{' '}
                  km
                </p>
              </div>
              <div className="tripFilter">
                <label>
                  <Search size={17} />
                  <input
                    type="search"
                    aria-label="搜索旅行名称"
                    placeholder="搜索旅行名称"
                    value={q}
                    onChange={(e) => search(e.target.value)}
                  />
                </label>
                <input
                  type="date"
                  aria-label="按日期查找"
                  value={date}
                  onChange={(e) => filter(e.target.value)}
                />
                {(date || q) && (
                  <button
                    title="清除筛选"
                    onClick={() => {
                      filter('')
                      search('')
                    }}
                  >
                    <X />
                  </button>
                )}
              </div>
            </div>
            {!shown?.length && <div className="empty">没有匹配的旅行，请调整名称或日期。</div>}
            {shown?.map((t) => (
              <div className="tripCard" key={t.id}>
                <a href={link(t)} aria-label={'打开' + t.title + '地图'}>
                  <img loading="lazy" alt="轨迹缩略图" src={root + t.id + '/preview?v=' + t.revision} />
                </a>
                <div className="tripInfo">
                  <small>
                    {t.start.replaceAll('-', '.')}
                    {t.end !== t.start && ' — ' + t.end.replaceAll('-', '.')}
                  </small>
                  <h2>
                    <a href={link(t)}>{t.title}</a>
                  </h2>
                  <div className="tripStats">
                    <b>
                      {km(t.walking + t.vehicle)} <small>km</small>
                    </b>
                    <span>
                      <Footprints />
                      步行 {km(t.walking)} km
                    </span>
                    <span>
                      <CarFront />
                      坐车 {km(t.vehicle)} km
                    </span>
                  </div>
                  <div className="tripLinks">
                    <button onClick={() => files(t)}>
                      <FolderOpen />
                      {t.originals.length} 份原件 · {t.groups} 组行程
                    </button>
                    <button onClick={() => edit(t)}>
                      <PenLine />
                      编辑
                    </button>
                    <a href={link(t)}>
                      查看地图
                      <ArrowRight />
                    </a>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {dialog?.type === 'files' && <Files trip={dialog.trip} close={close} />}
      {dialog?.type === 'edit' && <Edit trip={dialog.trip} close={close} done={done} />}
    </section>
  )
}
