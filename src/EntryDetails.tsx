import { language, locale, notice, t, type Notice } from './i18n'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { ChevronDown, CalendarClock, LocateFixed, MapPin, Search, X } from 'lucide-react'
import type { Candidate } from '../server/nearby.ts'
import { api, type Item } from './shared'
import type { Place, Point, resolvePlace } from '../server/places.ts'

const findingPosition = notice('findingPosition')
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
  const [status, setStatus] = useState<Notice>()
  const generation = useRef(0)
  const [suggestion, suggest] = useState<PhotoSuggestion>()
  const [readSaved, selectSaved] = useState(false)
  const [photoStatus, inform] = useState<Notice>()
  const candidate = photoId ?? (readSaved ? savedPhoto?.identifier : undefined)
  const [choices, setChoices] = useState<Candidate[]>()
  const [open, toggle] = useState(false)
  const [searching, search] = useState(false)
  const originalZone = useRef(zone)
  function replace(value: Place | null, options?: Candidate[]) {
    toggle(false)
    setChoices(options)
    generation.current++
    setStatus(undefined)
    change(value, true)
  }
  function current(manual: boolean) {
    toggle(false)
    const request = ++generation.current
    if (!navigator.geolocation) return setStatus(notice('geolocationUnsupported'))
    setStatus(findingPosition)
    navigator.geolocation.getCurrentPosition(
      async ({ coords: { latitude, longitude, accuracy } }) => {
        if (request !== generation.current) return
        const point = { latitude, longitude }
        setStatus(undefined)
        setChoices(undefined)
        change({ ...point, placeName: coords(point) }, manual)
        const result = await locate(point, accuracy)
        if (request === generation.current) {
          setChoices(result.choices)
          change(result.place, manual)
        }
      },
      (e) => {
        if (request === generation.current)
          setStatus(notice(e.code === 1 ? 'locationPermission' : 'locationUnavailable'))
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
    inform(undefined)
    if (!candidate) return
    let active = true
    const controller = new AbortController()
    const id = candidate
    async function inspect() {
      let file = uploads.get(id)
      if (!file && savedPhoto?.src && savedPhoto.identifier === id) {
        inform(notice('readingOriginalPhoto'))
        const res = await fetch(savedPhoto.src, {
          headers: { 'Accept-Language': language() },
          signal: controller.signal,
        })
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
      inform(!time && !result && readSaved ? notice('noPhotoDetails') : undefined)
    }
    // An unreadable file never causes a fallback to an older batch.
    void inspect().catch(() => {
      if (active) inform(notice('photoDetailsFailed'))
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
            aria-label={t('chooseNearby')}
            aria-expanded={open}
            title={address || coords(point)}
            onClick={() => toggle(!open)}
          >
            <span>{name || coords(point)}</span>
            <ChevronDown />
          </button>
        ) : (
          <span>{status?.text() || name || (hasPlace ? t('locationRecorded') : t('noLocation'))}</span>
        )}
        <button
          type="button"
          title={t('searchPlaceOrAddress')}
          onClick={() => {
            toggle(false)
            search(true)
          }}
        >
          <Search />
          {t('search')}
        </button>
        <button type="button" onClick={() => current(true)} title={t('getPosition')}>
          <LocateFixed />
          {hasPlace ? t('locateAgain') : t('currentPosition')}
        </button>
        {(hasPlace || status === findingPosition) && (
          <button type="button" title={t('clearLocation')} onClick={() => replace(null)}>
            <X />
          </button>
        )}
      </div>
      {searching && (
        <Suspense fallback={<small>{t('openingPlaceSearch')}</small>}>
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
            {t('readSavedPhoto')}
          </button>
        )}
        {photoStatus && <small>{photoStatus.text()}</small>}
        {suggestion && candidate === suggestion.id && (
          <div className="photoOption">
            <CalendarClock />
            <div>
              <strong>
                {suggestion.time && suggestion.geo
                  ? t('replacePhotoTimeAndPlace')
                  : suggestion.time
                    ? t('replacePhotoTime')
                    : t('replacePhotoPlace')}
              </strong>
              <small>
                {suggestion.time
                  ? new Date(suggestion.time.date + 'Z').toLocaleString(locale(), {
                      timeZone: 'UTC',
                      dateStyle: 'medium',
                      timeStyle: 'medium',
                    }) + (suggestion.time.zone !== zone ? ' · ' + suggestion.time.zone : '')
                  : t('keepEntryTime')}
              </small>
              <small>{suggestion.geo?.place.placeName ?? t('keepEntryPlace')}</small>
            </div>
            <button type="button" onClick={() => suggest(undefined)}>
              {t('keepOriginal')}
            </button>
            <button
              type="button"
              onClick={() => {
                if (suggestion.time) setTime(suggestion.time)
                if (suggestion.geo) replace(suggestion.geo.place, suggestion.geo.choices)
                suggest(undefined)
              }}
            >
              {t('usePhotoDetails')}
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
    <section className="nearby" aria-label={t('nearbyPlaces')}>
      <div className="nearbyTop">
        <small>{original || coords(point)}</small>
        <button type="button" onClick={close}>
          {t('collapse')}
        </button>
      </div>
      <div className="customPlace">
        <input
          aria-label={t('customPlace')}
          placeholder={t('customPlacePlaceholder')}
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
          {t('use')}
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
              {c.kind === 'journal' ? t('journalPlace') : ''}
              {c.inside ? t('insidePlace') : t('distanceMetres', { metres: c.metres })}
            </small>
          </button>
        ))}
        {!options ? (
          <small>{t('findingNearby')}</small>
        ) : (
          !options.length && <small>{t('noNearbyPlaces')}</small>
        )}
      </div>
      <small>
        {t('mapData')}{' '}
        <a
          href="https://www.openstreetmap.org/copyright"
          referrerPolicy="no-referrer"
          target="_blank"
          rel="noreferrer"
        >
          {t('osmContributors')}
        </a>
      </small>
    </section>
  )
}
