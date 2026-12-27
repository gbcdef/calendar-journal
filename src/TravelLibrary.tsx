import { count, locale, t as translate, type Notice } from './i18n'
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
import { Modal, api, displayDate, message } from './shared'
import type { Travel } from '../server/travel.ts'
import { TripMap } from './TripMap'
import './travel.css'

const root = '/api/calendar-journal/trips/'
const outputs = {
  'merged.gpx': 'mergedTrack',
  'walking.gpx': 'walkingTrack',
  'vehicle.gpx': 'vehicleTrack',
  'index.html': 'standaloneMap',
  'segments.csv': 'tripDetails',
  'routes.kml': 'coloredRoutes',
} as const
const km = (n: number) => n.toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })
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
    <Modal title={translate('tripFiles')} close={close}>
      <div className="tripFiles">
        <p>
          {trip.title} · {count('onePoint', 'manyPoints', trip.counts.points)}
        </p>
        <a className="bundle" href={path + '/archive'} download>
          <FileDown />
          {translate('downloadTripZip')}
        </a>
        <h3>{translate('tripOutputs')}</h3>
        {Object.entries(outputs).map(([name, label]) => (
          <a key={name} download href={path + '/file/processed?name=' + name}>
            {translate(label)}
            <span>{name} ↓</span>
          </a>
        ))}
        <h3>{translate('originalGpx', { files: count('oneFile', 'manyFiles', trip.originals.length) })}</h3>
        {trip.originals.map((f) => (
          <a key={f.name} download href={path + '/file/originals?name=' + encodeURIComponent(f.name)}>
            {f.name}
            <span>{size(f.bytes)} ↓</span>
          </a>
        ))}
        <p>{translate('tripSharingHelp')}</p>
      </div>
    </Modal>
  )
}
function Edit({ trip, close, done }: { trip?: Travel; close: () => void; done: (saved: Saved) => void }) {
  const [added, add] = useState<File[]>([]),
    [removed, mark] = useState<string[]>([])
  const [error, warn] = useState<Notice>(),
    [busy, wait] = useState(false)
  useEscape(close, busy)
  const kept = trip?.originals.filter((f) => !removed.includes(f.name)) || []
  const fileCount = kept.length + added.length
  const bytes = kept.reduce((s, f) => s + f.bytes, 0) + added.reduce((s, f) => s + f.size, 0)
  const names = [...kept, ...added].map((f) => f.name.normalize('NFC').toUpperCase())
  const problem = names.some((n) => !n.endsWith('.GPX'))
    ? translate('chooseGpx')
    : new Set(names).size !== fileCount
      ? translate('duplicateGpxNames')
      : fileCount < 1
        ? translate('keepOneGpx')
        : fileCount > 100
          ? translate('maxGpx')
          : bytes > 32 * 1024 ** 2
            ? translate('maxTripBytes')
            : ''
  function append(files: FileList) {
    const more = Array.from(files)
    add((prev) => prev.concat(more))
    warn(undefined)
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || problem) return
    const form = new FormData(e.currentTarget)
    if (trip) form.append('revision', String(trip.revision))
    for (const name of removed) form.append('remove', name)
    for (const file of added) form.append('files', file)
    wait(true)
    warn(undefined)
    try {
      done(await api<Saved>(trip ? 'trips/' + trip.id + '/edit' : 'trips', form))
    } catch (e) {
      warn(message(e))
      wait(false)
    }
  }
  return (
    <Modal
      title={trip ? translate('editTrip') : translate('importTrip')}
      close={() => {
        if (!busy) close()
      }}
    >
      <form className="tripForm" onSubmit={save}>
        <label>
          {translate('tripName')}
          <input
            name="title"
            defaultValue={trip?.title}
            maxLength={60}
            required={!!trip}
            placeholder={translate('defaultTripName')}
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
          {translate('pickOrDropGpx')}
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
          {translate('tracks')}
          <small>
            {count('oneFile', 'manyFiles', fileCount)}
            {trip && (
              <>
                {' · '}
                {translate('tripFileChanges', { added: added.length, removed: removed.length })}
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
                <small>{translate('addedFile', { size: size(f.size) })}</small>
              </div>
              <button
                type="button"
                title={translate('cancelAddition')}
                disabled={busy}
                onClick={() => {
                  add(added.filter((_, j) => j !== i))
                  warn(undefined)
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
                    warn(undefined)
                  }}
                >
                  {off ? (
                    <>
                      <Undo2 />
                      {translate('undoRemoval')}
                    </>
                  ) : (
                    translate('remove')
                  )}
                </button>
              </div>
            )
          })}
        </div>
        <small>
          {translate('tripLimits')}
          {trip ? translate('reprocessTripHelp') : translate('tripPrivacy')}
        </small>
        {error?.text() || (problem && (trip || fileCount > 0)) ? (
          <div role="alert">{error?.text() || problem}</div>
        ) : null}
        <div className="actions">
          <button type="button" onClick={close} disabled={busy}>
            {translate('cancel')}
          </button>
          <button className="primary" disabled={busy || !!problem}>
            {busy
              ? translate('processingTracks')
              : trip
                ? translate('saveChanges')
                : translate('importAndOpenMap')}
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
      <h2>{translate('firstTrip')}</h2>
      <p>{translate('firstTripHelp')}</p>
      <button className="primary" onClick={start}>
        {translate('chooseTracks')}
        <ArrowRight />
      </button>
    </div>
  )
}
type Dialog = { type: 'edit'; trip?: Travel } | { type: 'files'; trip: Travel }
export default function TravelLibrary({ controls }: { controls: ReactNode }) {
  const [trips, set] = useState<Travel[]>(),
    [error, warn] = useState<Notice>(),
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
            <a href="#/trips" aria-label={translate('allTrips')}>
              <ArrowLeft />
            </a>
            <h2>{active?.title || translate('trips')}</h2>
            {active && (
              <>
                <button aria-label={translate('editTrip')} onClick={() => edit(active)}>
                  <PenLine />
                  <span>{translate('edit')}</span>
                </button>
                <button className="primary" aria-label={translate('tripFiles')} onClick={() => files(active)}>
                  <FolderOpen />
                  <span>{translate('tripFiles')}</span>
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <h2>{translate('trips')}</h2>
            <button className="primary" disabled={!trips} onClick={() => edit()}>
              <Upload />
              {translate('importGpx')}
            </button>
          </>
        )}
      </header>
      {error ? (
        <div className="empty">
          {error.text()}
          <button
            onClick={() => {
              warn(undefined)
              reload(retry + 1)
            }}
          >
            {translate('retry')}
          </button>
        </div>
      ) : !trips ? (
        <div className="loading">{translate('loadingTrips')}</div>
      ) : active ? (
        <>
          {existing === id && (
            <div role="status">
              {translate('reopenedTrip')}
              <button aria-label={translate('dismiss')} onClick={() => duplicate('')}>
                <X />
              </button>
            </div>
          )}
          <TripMap key={id + '-' + active.revision} src={root + id + '/map'} />
        </>
      ) : id ? (
        <div className="empty">
          {translate('tripUnavailable')}
          <a href="#/trips">{translate('allTrips')}</a>
        </div>
      ) : !trips.length ? (
        <FirstTrip start={() => edit()} />
      ) : (
        <div className="tripScroll">
          <div className="tripList">
            <div className="tripTools">
              <div>
                <h2>{translate('myTrips')}</h2>
                <p>
                  {translate('tripDistance', {
                    trips: count('oneTrip', 'manyTrips', trips.length),
                    distance: km(trips.reduce((s, t) => s + t.walking + t.vehicle, 0)),
                  })}
                </p>
              </div>
              <div className="tripFilter">
                <label>
                  <Search size={17} />
                  <input
                    type="search"
                    aria-label={translate('searchTripName')}
                    placeholder={translate('searchTripName')}
                    value={q}
                    onChange={(e) => search(e.target.value)}
                  />
                </label>
                <input
                  type="date"
                  aria-label={translate('filterTripDate')}
                  value={date}
                  onChange={(e) => filter(e.target.value)}
                />
                {(date || q) && (
                  <button
                    title={translate('clearFilters')}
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
            {!shown?.length && <div className="empty">{translate('noMatchingTrips')}</div>}
            {shown?.map((t) => (
              <div className="tripCard" key={t.id}>
                <a href={link(t)} aria-label={translate('openTripMap', { title: t.title })}>
                  <img
                    loading="lazy"
                    alt={translate('trackThumbnail')}
                    src={root + t.id + '/preview?v=' + t.revision}
                  />
                </a>
                <div className="tripInfo">
                  <small>
                    {displayDate(t.start)}
                    {t.end !== t.start && ' — ' + displayDate(t.end)}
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
                      {translate('walkingDistance', { distance: km(t.walking) })}
                    </span>
                    <span>
                      <CarFront />
                      {translate('drivingDistance', { distance: km(t.vehicle) })}
                    </span>
                  </div>
                  <div className="tripLinks">
                    <button onClick={() => files(t)}>
                      <FolderOpen />
                      {count('oneOriginal', 'manyOriginals', t.originals.length)} ·{' '}
                      {count('oneTrackGroup', 'manyTrackGroups', t.groups)}
                    </button>
                    <button onClick={() => edit(t)}>
                      <PenLine />
                      {translate('edit')}
                    </button>
                    <a href={link(t)}>
                      {translate('viewMap')}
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
