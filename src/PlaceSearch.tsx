import { notice, t, type Notice } from './i18n'
import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, MapPin, Search, X } from 'lucide-react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { api, message } from './shared'
import type { Place, Point } from '../server/places.ts'
import type { PlaceMatch } from '../server/place-search.ts'
import './place-search.css'

function currentPoint(): Promise<Point | undefined> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(undefined)
    navigator.geolocation.getCurrentPosition(
      ({ coords: { latitude, longitude } }) => resolve({ latitude, longitude }),
      () => resolve(undefined),
      { maximumAge: 300000, timeout: 3000 },
    )
  })
}

function Preview({ item }: { item: PlaceMatch }) {
  const container = useRef<HTMLDivElement>(null)
  const [alternate, useAlternate] = useState(false)
  const [status, setStatus] = useState<Notice | undefined>(() => notice('loadingMap'))
  useEffect(() => {
    const map = L.map(container.current!, {
      minZoom: 2,
      maxZoom: 19,
      attributionControl: false,
    }).setView([item.latitude, item.longitude], item.zoom)
    const layer = (domain: string, maxNativeZoom: number) =>
      L.tileLayer('https://' + domain + '/{z}/{x}/{y}.png', {
        maxZoom: 19,
        maxNativeZoom,
        referrerPolicy: 'origin',
      })
    let current = layer('tile.openstreetmap.org', 19)
    function fallback() {
      clearTimeout(timer)
      current.off().remove()
      useAlternate(true)
      setStatus(notice('loadingBackupMap'))
      current = layer('tile.openstreetmap.de', 18)
        .once('tileload', () => setStatus(undefined))
        .on('tileerror', () => setStatus(notice('incompleteMap')))
        .addTo(map)
    }
    const timer = setTimeout(fallback, 5000)
    current
      .once('tileload', () => {
        clearTimeout(timer)
        setStatus(undefined)
      })
      .once('tileerror', fallback)
      .addTo(map)
    L.circleMarker([item.latitude, item.longitude], {
      radius: 8,
      weight: 3,
      color: '#fff',
      fillColor: '#086bd6',
      fillOpacity: 1,
    }).addTo(map)
    const observer = new ResizeObserver(() => map.invalidateSize({ pan: false }))
    observer.observe(container.current!)
    return () => {
      clearTimeout(timer)
      current.off()
      observer.disconnect()
      map.remove()
    }
  }, [item])
  return (
    <>
      <div ref={container} className="placePreview" aria-label={t('selectedPlaceMap')} />
      <small role="status">
        {status && status.text() + ' · '}
        {item.latitude.toFixed(6)}, {item.longitude.toFixed(6)}
        {alternate && (
          <>
            {' '}
            ·{' '}
            <a href="https://www.openstreetmap.de/" target="_blank" rel="noreferrer">
              FOSSGIS
            </a>{' '}
            <a href="https://creativecommons.org/licenses/by-sa/2.0/" target="_blank" rel="noreferrer">
              CC BY-SA 2.0
            </a>
          </>
        )}
      </small>
    </>
  )
}

export default function PlaceSearch({
  fallback,
  choose,
  close,
}: {
  fallback?: Point | null
  choose: (place: Place) => void
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [query, type] = useState('')
  const [results, show] = useState<PlaceMatch[]>([])
  const [selected, pick] = useState<PlaceMatch>()
  const [status, notify] = useState<Notice>()
  const [busy, wait] = useState(false)
  const active = useRef<AbortController | undefined>(undefined)
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => {
      active.current?.abort()
      element.close()
    }
  }, [])
  async function search() {
    if (busy || !query.trim()) return
    const controller = new AbortController()
    active.current = controller
    wait(true)
    show([])
    notify(notice('findingPosition'))
    try {
      const current = await currentPoint()
      if (controller.signal.aborted) return
      const near =
        current ?? (fallback ? { latitude: fallback.latitude, longitude: fallback.longitude } : undefined)
      notify(notice('searching'))
      const matches = await api<PlaceMatch[]>(
        'place/search',
        { query: query.trim(), near },
        'POST',
        controller.signal,
      )
      if (controller.signal.aborted) return
      show(matches)
      notify(
        !matches.length
          ? notice('placeNotFound')
          : current
            ? notice('nearCurrentResults')
            : near
              ? notice('nearEntryResults')
              : notice('matchingAddressResults'),
      )
    } catch (e) {
      if (!controller.signal.aborted) notify(message(e))
    } finally {
      if (!controller.signal.aborted) wait(false)
    }
  }
  return (
    <dialog
      ref={dialog}
      className="placeSearch"
      aria-label={t('placeSearch')}
      onCancel={close}
      onKeyDown={(e) => e.stopPropagation()}
      onChange={(e) => e.stopPropagation()}
    >
      <div className="placeSearchTitle">
        {selected && (
          <button type="button" aria-label={t('backToPlaceResults')} onClick={() => pick(undefined)}>
            <ChevronLeft />
          </button>
        )}
        <strong>{selected ? t('confirmLocation') : t('placeSearch')}</strong>
        <button type="button" aria-label={t('closePlaceSearch')} onClick={close}>
          <X />
        </button>
      </div>
      {selected ? (
        <>
          <Preview item={selected} />
          <strong>{selected.placeName}</strong>
          <small>{selected.address || selected.region}</small>
          <button
            type="button"
            className="primary"
            onClick={() => {
              const { latitude, longitude, placeName, address, localityName } = selected
              choose({ latitude, longitude, placeName, address, localityName })
            }}
          >
            {t('useLocation')}
          </button>
        </>
      ) : (
        <>
          <div className="placeQuery">
            <input
              autoFocus
              type="search"
              aria-label={t('placeOrAddress')}
              placeholder={t('enterPlaceOrAddress')}
              maxLength={160}
              value={query}
              onChange={(e) => {
                active.current?.abort()
                wait(false)
                type(e.target.value)
                show([])
                notify(undefined)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  void search()
                }
              }}
            />
            <button
              type="button"
              aria-label={t('findAddress')}
              className="primary"
              onClick={search}
              disabled={busy || !query.trim()}
            >
              <Search />
            </button>
          </div>
          {status && <small role="status">{status.text()}</small>}
          <div className="placeResults">
            {results.map((item) => (
              <button
                type="button"
                key={item.placeName + ':' + item.latitude + ',' + item.longitude}
                onClick={() => pick(item)}
              >
                <MapPin />
                <span>
                  <strong>{item.placeName}</strong>
                  <small>{item.address || item.region || item.latitude + ', ' + item.longitude}</small>
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      <small className="placeCredits">
        {t('placeSearchPrivacy')}{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          {t('osmContributors')}
        </a>
      </small>
    </dialog>
  )
}
