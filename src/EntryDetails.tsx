import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { ChevronDown, CalendarClock, LocateFixed, MapPin, Search, X } from 'lucide-react'
import type { Candidate } from '../server/nearby.ts'
import { api, type Item } from './shared'
import type { Place, Point, resolvePlace } from '../server/places.ts'

const PlaceSearch = lazy(() => import('./PlaceSearch'))
const coords = (p: Point) => p.latitude.toFixed(5) + ', ' + p.longitude.toFixed(5)
type Result = { place: Place; zone?: string; choices: Candidate[] }
async function locate(point: Point, accuracy?: number): Promise<Result> {
  const fallback = { ...point, placeName: coords(point) }
  try {
    const info = await api<ReturnType<typeof resolvePlace>>(
      'place',
      { ...point, accuracy },
      'POST',
      AbortSignal.timeout?.(4000),
    )
    const { zone, choices, ...names } = info
    return {
      place: { ...point, ...names, placeName: names.placeName || fallback.placeName },
      zone,
      choices: choices ?? [],
    }
  } catch {
    return { place: fallback, choices: [] }
  }
}
type LocationChange = Place | null | undefined
type Capture = { date: string; zone: string }
type PhotoSuggestion = { id: string; time?: Capture; geo?: Result }

export function EntryDetails({
  item,
  resume,
  savedPhoto,
  zone,
  photoId,
  uploads,
  change,
  location,
  setTime,
}: {
  item?: Item
  resume?: boolean
  savedPhoto?: Item['media'][number]
  zone: string
  photoId?: string
  uploads: Map<string, File>
  change: (value: LocationChange, manual: boolean) => void
  location: LocationChange
  setTime: (time: Capture) => void
}) {
  const [status, setStatus] = useState('')
  const generation = useRef(0)
  const [suggestion, suggest] = useState<PhotoSuggestion>()
  const [readSaved, selectSaved] = useState(false)
  const [photoStatus, inform] = useState('')
  const candidate = photoId ?? (readSaved ? savedPhoto?.identifier : undefined)
  const [choices, setChoices] = useState<Candidate[]>()
  const [open, toggle] = useState(false)
  const [searching, search] = useState(false)
  const originalZone = useRef(zone)
  function replace(value: Place | null, options?: Candidate[]) {
    toggle(false)
    setChoices(options)
    generation.current++
    setStatus('')
    change(value, true)
  }
  function current(manual: boolean) {
    toggle(false)
    const request = ++generation.current
    if (!navigator.geolocation) return setStatus('当前浏览器不支持定位')
    setStatus('正在获取当前位置…')
    navigator.geolocation.getCurrentPosition(
      async ({ coords: { latitude, longitude, accuracy } }) => {
        if (request !== generation.current) return
        const point = { latitude, longitude }
        setStatus('')
        setChoices(undefined)
        change({ ...point, placeName: coords(point) }, manual)
        const result = await locate(point, accuracy)
        if (request === generation.current) {
          setChoices(result.choices)
          change(result.place, manual)
        }
      },
      (e) => {
        if (request === generation.current) setStatus(e.code === 1 ? '定位权限未开启' : '暂时无法定位')
      },
      { timeout: 10000, maximumAge: 0, enableHighAccuracy: true },
    )
  }
  useEffect(() => {
    if (!item && !resume) current(false)
    return () => {
      generation.current++
    }
  }, [])
  useEffect(() => {
    suggest(undefined)
    inform('')
    if (!candidate) return
    let active = true
    const controller = new AbortController()
    const id = candidate
    async function inspect() {
      let file = uploads.get(id)
      if (!file && savedPhoto?.src && savedPhoto.identifier === id) {
        inform('正在读取照片原件…')
        const res = await fetch(savedPhoto.src, { signal: controller.signal })
        if (!res.ok) throw new Error()
        file = new File([await res.blob()], 'original', { type: res.headers.get('content-type') ?? '' })
      }
      if (!file || !active) return
      const { metadata, capture } = await import('./photo')
      if (!active) return
      const meta = await metadata(file)
      if (!active) return
      const result = meta.gps ? await locate(meta.gps) : undefined
      if (!active) return
      const time = capture(meta, originalZone.current, result?.zone)
      if (time || result) suggest({ id, time, geo: result })
      inform(!time && !result && readSaved ? '这张照片未读到拍摄时间或位置' : '')
    }
    // An unreadable file never causes a fallback to an older batch.
    void inspect().catch(() => {
      if (active) inform('照片信息读取失败，可重新选择原图')
    })
    return () => {
      active = false
      controller.abort()
    }
  }, [candidate, savedPhoto?.src, uploads, readSaved])
  const point = location === undefined ? item?.coordinates : location
  const name = location === undefined ? item?.place || (point && coords(point)) : location?.placeName
  const address = location === undefined ? item?.address : location?.address
  const hasPlace = location === undefined ? item?.hasLocation : !!location
  return (
    <>
      <div className="placeField" aria-live="polite">
        <MapPin />
        {point && !status ? (
          <button
            type="button"
            className="placeName"
            aria-label="选择附近地点"
            aria-expanded={open}
            title={address || coords(point)}
            onClick={() => toggle(!open)}
          >
            <span>{name || coords(point)}</span>
            <ChevronDown />
          </button>
        ) : (
          <span>{status || name || (hasPlace ? '已记录位置' : '未设置位置')}</span>
        )}
        <button
          type="button"
          title="搜索地点或地址"
          onClick={() => {
            toggle(false)
            search(true)
          }}
        >
          <Search />
          搜索
        </button>
        <button type="button" onClick={() => current(true)} title="获取当前位置">
          <LocateFixed />
          {hasPlace ? '重新定位' : '当前位置'}
        </button>
        {(hasPlace || status.startsWith('正在')) && (
          <button type="button" title="清除位置" onClick={() => replace(null)}>
            <X />
          </button>
        )}
      </div>
      {searching && (
        <Suspense fallback={<small>正在打开搜索…</small>}>
          <PlaceSearch
            fallback={point}
            close={() => search(false)}
            choose={(place) => {
              search(false)
              replace(place)
            }}
          />
        </Suspense>
      )}
      {open && point && (
        <PlacePicker
          point={point}
          name={name || ''}
          address={address}
          choices={choices}
          choose={replace}
          close={() => toggle(false)}
        />
      )}
      <div className="photoOptions" aria-live="polite">
        {savedPhoto && !photoId && !readSaved && (
          <button type="button" onClick={() => selectSaved(true)}>
            读取已有首张照片的时间和位置
          </button>
        )}
        {photoStatus && <small>{photoStatus}</small>}
        {suggestion && candidate === suggestion.id && (
          <div className="photoOption">
            <CalendarClock />
            <div>
              <strong>
                {suggestion.time && suggestion.geo
                  ? '用照片的拍摄时间和位置替换日记的创建时间和位置？'
                  : suggestion.time
                    ? '用照片的拍摄时间替换日记的创建时间？'
                    : '用照片的拍摄位置替换日记的位置？'}
              </strong>
              <small>
                {suggestion.time
                  ? suggestion.time.date.replace('T', ' ') +
                    (suggestion.time.zone !== zone ? ' · ' + suggestion.time.zone : '')
                  : '未读到拍摄时间，保留日记的创建时间'}
              </small>
              <small>{suggestion.geo?.place.placeName ?? '未读到拍摄位置，保留日记的位置'}</small>
            </div>
            <button type="button" onClick={() => suggest(undefined)}>
              保留原值
            </button>
            <button
              type="button"
              onClick={() => {
                if (suggestion.time) setTime(suggestion.time)
                if (suggestion.geo) replace(suggestion.geo.place, suggestion.geo.choices)
                suggest(undefined)
              }}
            >
              采用照片信息
            </button>
          </div>
        )}
      </div>
    </>
  )
}

function PlacePicker({
  point,
  name,
  address,
  choices,
  choose,
  close,
}: {
  point: Point
  name: string
  address?: string
  choices?: Candidate[]
  choose: (place: Place, options: Candidate[]) => void
  close: () => void
}) {
  const [custom, edit] = useState('')
  const [resolved, update] = useState<Result>()
  const { latitude, longitude } = point
  useEffect(() => {
    let active = true
    if (!choices)
      void locate({ latitude, longitude }).then((result) => {
        if (active) update(result)
      })
    return () => {
      active = false
    }
  }, [latitude, longitude, choices])
  const options = choices ?? resolved?.choices
  const localityName =
    'localityName' in point && typeof point.localityName === 'string'
      ? point.localityName
      : resolved?.place.localityName
  const original = address ?? resolved?.place.address
  function select(value: string, road = false) {
    if (!value.trim()) return
    const address = road ? (localityName ?? '') + value : original
    choose({ latitude, longitude, localityName, address, placeName: value.trim() }, options ?? [])
  }
  return (
    <section className="nearby" aria-label="附近地点">
      <div className="nearbyTop">
        <small>{original || coords(point)}</small>
        <button type="button" onClick={close}>
          收起
        </button>
      </div>
      <div className="customPlace">
        <input
          aria-label="自定义地点"
          placeholder="输入小区、商场或其他地点"
          autoComplete="off"
          maxLength={120}
          value={custom}
          onChange={(e) => edit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              select(custom)
            }
          }}
        />
        <button type="button" disabled={!custom.trim()} onClick={() => select(custom)}>
          使用
        </button>
      </div>
      <div className="placeList">
        {options?.map((c) => (
          <button
            type="button"
            key={c.name}
            aria-pressed={c.name === name}
            onClick={() => select(c.name, c.kind === 'road')}
          >
            <MapPin />
            <span>{c.name}</span>
            <small>
              {c.kind === 'journal' ? '日记 · ' : ''}
              {c.inside ? '范围内' : c.metres + ' 米'}
            </small>
          </button>
        ))}
        {!options ? (
          <small>正在查找附近地点…</small>
        ) : (
          !options.length && <small>暂无附近地点，可自行填写名称</small>
        )}
      </div>
      <small>
        地图数据 ©{' '}
        <a
          href="https://www.openstreetmap.org/copyright"
          referrerPolicy="no-referrer"
          target="_blank"
          rel="noreferrer"
        >
          OpenStreetMap 贡献者
        </a>
      </small>
    </section>
  )
}
