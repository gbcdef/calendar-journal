import { initializeLanguage, LanguagePicker, notice, t, useLanguage, type Notice } from './i18n'
import {
  Component,
  type ReactNode,
  useState,
  useEffect,
  lazy,
  Suspense,
  useRef,
  useMemo,
  useCallback,
} from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowDownWideNarrow,
  ArrowUpWideNarrow,
  Book,
  BookOpen,
  CalendarDays,
  ChevronLeft,
  ChevronUp,
  ChevronDown,
  Ellipsis,
  Images,
  Route,
  Import,
  PanelLeft,
  PenLine,
  Pin,
  Plus,
  Search,
  Settings as Cog,
  SquarePen,
  Star,
  Trash2,
  X,
} from 'lucide-react'
import {
  api,
  message,
  day,
  type Summary,
  displayDate,
  Mark,
  Login,
  type Book as Notebook,
  type State,
  type Item,
} from './shared'
import type { Position } from './Calendar'
import { Library } from './Library'
import { Timeline } from './Timeline'
import { EntryArticle } from './EntryArticle'
const Calendar = lazy(() => import('./Calendar'))
const Mini = lazy(() => import('./Calendar').then((m) => ({ default: m.Mini })))
class CalendarPanel extends Component<{ children: ReactNode; fallback?: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (this.state.failed) return <button onClick={() => location.reload()}>{t('reloadCalendar')}</button>
    return <Suspense fallback={this.props.fallback ?? null}>{this.props.children}</Suspense>
  }
}
import { BookDialog, ImportDialog, Settings } from './Dialogs'
import './style.css'
const Trash = lazy(() => import('./Trash'))
const Editor = lazy(() => import('./Editor'))
const TravelLibrary = lazy(() => import('./TravelLibrary'))
const isTravel = () => /^#\/trips(?:\/|$)/.test(location.hash)
type Mode = 'list' | 'calendar' | 'media' | 'trips'
type Popup = 'settings' | 'import' | 'book' | 'trash'
const monthOf = (d?: string) => (d ? new Date(d.slice(0, 7) + '-01T12:00') : new Date())
function App() {
  useLanguage()
  const [state, set] = useState<State | null>(),
    [error, alert] = useState<Notice>()
  const [offline, resume] = useState<{
    account: string
    books: Notebook[]
    entryId?: number
    hash: string
  }>()
  async function refresh() {
    set(await api<State>('index'))
  }
  useEffect(() => {
    const expired = () => {
      sessionStorage.removeItem('journal-open-editor')
      resume(undefined)
      set(null)
    }
    window.addEventListener('expired', expired)
    refresh().catch((e) => {
      if (e?.status !== 401) {
        alert(message(e))
        if (e instanceof TypeError || !navigator.onLine) {
          try {
            const last = JSON.parse(sessionStorage.getItem('journal-open-editor') || 'null')
            if (last && last.hash === location.hash && /^#\/(new$|edit\/\d+$)/.test(last.hash))
              resume(last)
          } catch {
            /* No recoverable editor in this tab. */
          }
        }
      }
    })
    return () => window.removeEventListener('expired', expired)
  }, [])
  if (state === undefined && offline) {
    const back = () => {
      sessionStorage.removeItem('journal-open-editor')
      location.replace(location.pathname + location.search)
    }
    return (
      <Suspense fallback={<div className="loading">{t('restoringLocalDraft')}</div>}>
        <main className="composePage">
          <Editor
            account={offline.account}
            books={offline.books}
            entryId={offline.entryId}
            close={back}
            deleted={back}
            saved={async () => back()}
          />
        </main>
      </Suspense>
    )
  }
  if (state === undefined)
    return (
      <div className="loading startup">
        <LanguagePicker />
        {error ? (
          <>
            <Mark />
            {t('connectionFailed')}
            <button className="primary" onClick={() => location.reload()}>
              {t('reconnect')}
            </button>
          </>
        ) : (
          t('openingJournal')
        )}
      </div>
    )
  if (!state) return <Login reload={refresh} />
  return (
    <Journal
      state={state}
      refresh={refresh}
      logout={async () => {
        await api('logout', {})
        sessionStorage.removeItem('journal-open-editor')
        set(null)
      }}
    />
  )
}
function Journal({
  state,
  refresh,
  logout,
}: {
  state: State
  refresh: () => Promise<void>
  logout: () => void
}) {
  const { entries, books, user } = state
  useEffect(() => {
    let live = true
    async function resume() {
      try {
        const { syncPending, localTrash } = await import('./drafts')
        await localTrash(user.name)
        if (live && (await syncPending(user.name)) && live) await refresh()
      } catch {
        /* Foreground editing also retries when the connection returns. */
      }
    }
    void resume()
    window.addEventListener('online', resume)
    window.addEventListener('journal-draft-closed', resume)
    return () => {
      live = false
      window.removeEventListener('online', resume)
      window.removeEventListener('journal-draft-closed', resume)
    }
  }, [user.name])
  const [mode, view] = useState<Mode>(isTravel() ? 'trips' : 'list'),
    [bid, book] = useState<number>(),
    [star, stars] = useState(false)
  const [query, search] = useState(''),
    [date, filter] = useState(''),
    [asc, sort] = useState(false)
  const [selected, select] = useState<number>(),
    [month, change] = useState(monthOf(entries[0]?.date))
  const [dialog, open] = useState<Popup>(),
    [editing, edit] = useState<Item | 'new' | undefined>(() =>
      location.hash === '#/new' && books.length ? 'new' : undefined,
    ),
    [notebook, rename] = useState<Notebook>()
  const [drawer, menu] = useState(false),
    [reading, read] = useState(false),
    [collapsed, collapse] = useState(false)
  const [error, warn] = useState<Notice>(),
    [deleting, setDeleting] = useState(false)
  const [back, origin] = useState<Mode>('list')
  const pending = useRef<number | null>(null)
  useEffect(() => {
    if (pending.current !== null) {
      const target = entries.find((e) => e.id === pending.current) ?? entries[0]
      if (target) {
        change(monthOf(target.date))
        select(target.id)
        if (bid && target.book !== bid) book(target.book)
        if (date && !target.date.startsWith(date)) filter('')
      }
      pending.current = null
    }
  }, [entries])
  const list = useRef<HTMLDivElement>(null)
  const current = books.find((b) => b.id === bid)
  const title = current?.name || (star ? t('starredEntries') : t('allEntries'))
  const position = useRef<Position | null>(null)
  const [mobile, narrow] = useState(() => matchMedia('(max-width:740px)').matches)
  const [matches, match] = useState<Set<number>>()
  const [detail, load] = useState<{ item: Item; requested: number }>()
  const [retry, again] = useState(0)
  const [failed, failure] = useState<Notice>()
  useEffect(() => {
    const mq = matchMedia('(max-width:740px)')
    const onResize = () => narrow(mq.matches)
    mq.addEventListener('change', onResize)
    return () => mq.removeEventListener('change', onResize)
  }, [])
  useEffect(() => {
    if (!query.trim()) {
      match(undefined)
      return
    }
    let live = true
    const timer = setTimeout(() => {
      api<number[]>('search', { q: query.trim() })
        .then((ids) => {
          if (live) match(new Set(ids))
        })
        .catch((e) => {
          if (live) warn(message(e))
        })
    }, 170)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [query, entries])
  const source = useMemo(
    () =>
      entries.filter(
        (e) =>
          (!current || current.id === e.book) &&
          (!star || e.star) &&
          (!query.trim() || !matches || matches.has(e.id)),
      ),
    [entries, current, star, matches, query],
  )
  const results = useMemo(
    () =>
      source
        .filter((e) => !date || e.date.startsWith(date))
        .sort((a, b) => Number(b.pin) - Number(a.pin) || (asc ? 1 : -1) * a.date.localeCompare(b.date)),
    [source, date, asc],
  )
  const focus = results.find((e) => e.id === selected) || results[0]
  const index = results.indexOf(focus)
  const visible = mode === 'list' && (!mobile || reading) && editing !== 'new'
  const active =
    visible && detail && detail.item.id === focus?.id && detail.requested === focus.rev
      ? detail.item
      : undefined
  const activeBook = books.find((b) => b.id === focus?.book)
  useEffect(() => {
    if (!visible || !focus || active) return
    let live = true
    failure(undefined)
    api<Item>('entries/' + focus.id)
      .then((item) => {
        if (live) load({ item, requested: focus.rev })
      })
      .catch((e) => {
        if (live) failure(message(e))
      })
    return () => {
      live = false
    }
  }, [focus?.id, focus?.rev, visible, retry, active])
  useEffect(() => {
    if (!active || editing || !location.hash.startsWith('#/edit/')) return
    if (location.hash === '#/edit/' + active.id) edit(active)
  }, [active, editing])
  useEffect(() => {
    const m = location.hash.match(/^#\/edit\/(\d+)$/)
    if (!m) return
    if (entries.some((e) => e.id === +m[1])) {
      select(+m[1])
      read(true)
    } else {
      history.replaceState(null, '', location.pathname + location.search)
    }
  }, [])
  const args = { state, refresh, close: () => open(undefined) }
  useEffect(() => {
    if (!error) return
    const timer = setTimeout(() => warn(undefined), 5000)
    return () => clearTimeout(timer)
  }, [error])
  useEffect(() => {
    function navigate() {
      if (isTravel()) reset('trips')
      else if (mode === 'trips') reset()
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [mode, entries])
  useEffect(() => {
    if (mode !== 'trips' && isTravel())
      history.replaceState(null, '', location.pathname + location.search)
  }, [mode])
  function reset(next: Mode = 'list', id?: number, fav = false) {
    position.current = null
    view(next)
    book(id)
    stars(fav)
    search('')
    filter('')
    select(undefined)
    read(false)
    menu(false)
    origin('list')
    const first = entries.find((e) => (!id || e.book === id) && (!fav || e.star))
    change(monthOf(first?.date))
    list.current?.scrollTo(0, 0)
  }
  function pick(e?: Summary) {
    if (!e) return
    select(e.id)
    change(monthOf(e.date))
    read(true)
    view('list')
  }
  function choose(s: string) {
    const matching = source.filter((e) => e.date.startsWith(s))
    filter(s)
    select(matching[0]?.id)
    view('list')
    menu(false)
    origin(mode)
    read(matching.length === 1)
  }
  function create(item?: Item) {
    if (!books.length) {
      rename(undefined)
      open('book')
      return
    }
    history.pushState({ writing: true }, '', item ? '#/edit/' + item.id : '#/new')
    edit(item || 'new')
  }
  async function patch(changes: object) {
    if (!active) return
    try {
      await api('entries/' + active.id, { rev: active.rev, ...changes }, 'PATCH')
      await refresh()
    } catch (e) {
      warn(message(e))
    }
  }
  async function remove() {
    if (!active || deleting || !confirm(t('confirmTrashEntry'))) return
    setDeleting(true)
    try {
      await api('trash/move/' + crypto.randomUUID(), {
        account: user.name,
        id: active.id,
        rev: active.rev,
      })
      await refresh()
      read(false)
    } catch (e) {
      warn(message(e))
    } finally {
      setDeleting(false)
    }
  }
  function toggle() {
    if (matchMedia('(max-width: 1000px)').matches) menu(!drawer)
    else collapse(!collapsed)
  }
  function backTo() {
    if (back === 'media' || back === 'calendar') view(back)
    filter('')
    read(false)
    origin('list')
  }
  const controls = (
    <>
      <button className="toggle" title={t('sidebar')} onClick={toggle}>
        <PanelLeft />
      </button>
    </>
  )
  const add = (
    <button className="primary compose" title={t('newEntry')} onClick={() => create()}>
      <SquarePen />
    </button>
  )
  const finish = useCallback(() => {
    if (location.hash.startsWith('#/edit/') || location.hash === '#/new')
      history.replaceState(null, '', location.pathname + location.search)
    edit(undefined)
  }, [])
  const writer = editing && (
    <Suspense fallback={<div className="loading">{t('openingEditor')}</div>}>
      <Editor
        key={String(editing === 'new' ? editing : editing.id)}
        account={user.name}
        books={books}
        item={editing === 'new' ? undefined : editing}
        book={bid}
        date={date}
        close={finish}
        deleted={(refreshList) => {
          finish()
          select(undefined)
          read(false)
          if (refreshList) void refresh().catch(() => warn(notice('trashRefreshFailed')))
        }}
        saved={async (id) => {
          const added = editing === 'new'
          pending.current = id
          try {
            await refresh()
          } catch {
            pending.current = null
            warn(notice('saveRefreshFailed'))
            finish()
            return
          }
          if (added) reset()
          select(id)
          read(true)
          finish()
        }}
      />
    </Suspense>
  )
  if (editing === 'new') return <main className="composePage">{writer}</main>
  return (
    <main
      className={
        'app ' +
        (drawer ? 'drawer ' : '') +
        (collapsed ? 'collapsed ' : '') +
        (reading ? 'reading ' : '') +
        (mode !== 'list' ? 'expanded' : '')
      }
    >
      {drawer && <button className="scrim" aria-label={t('closeMenu')} onClick={() => menu(false)} />}
      <aside>
        <div className="brand">
          <Mark />
          {t('appName')}
          <button title={t('closeMenu')} onClick={() => menu(false)}>
            <X />
          </button>
        </div>
        <div className="sidebarScroll">
          <LanguagePicker />
          <nav>
            <button className={mode === 'list' && !current && !star ? 'on' : ''} onClick={() => reset()}>
              <BookOpen />
              {t('allEntries')}
              <small>{entries.length}</small>
            </button>
            <button
              className={mode === 'calendar' ? 'on' : ''}
              onClick={() => {
                view('calendar')
                menu(false)
                filter('')
                read(false)
              }}
            >
              <CalendarDays />
              {t('calendar')}
            </button>
            <button
              className={mode === 'media' ? 'on' : ''}
              onClick={() => {
                view('media')
                menu(false)
                filter('')
                read(false)
              }}
            >
              <Images />
              {t('mediaLibrary')}
            </button>
            <button
              className={mode === 'trips' ? 'on' : ''}
              onClick={() => {
                menu(false)
                location.hash = '/trips'
              }}
            >
              <Route />
              {t('trips')}
            </button>
            <button
              className={star && mode === 'list' ? 'on' : ''}
              onClick={() => reset('list', undefined, true)}
            >
              <Star className="gold" />
              {t('starredEntries')}
              <small>{entries.filter((e) => e.star).length}</small>
            </button>
          </nav>
          <div className="subhead">
            {t('notebook')}
            <button
              title={t('newNotebook')}
              onClick={() => {
                rename(undefined)
                open('book')
              }}
            >
              <Plus />
            </button>
          </div>
          <nav className="books">
            {books.map((b) => (
              <div key={b.id} className="bookline">
                <button
                  className={current?.id === b.id ? 'on' : ''}
                  onClick={() => {
                    reset(mode === 'trips' ? 'list' : mode, b.id)
                  }}
                >
                  <Book color={b.color} fill={b.color} strokeWidth={1.7} />
                  <span>{b.name}</span>
                  <small>{entries.filter((e) => e.book === b.id).length}</small>
                </button>
                <button
                  title={t('editNotebookNamed', { name: b.name })}
                  onClick={() => {
                    rename(b)
                    open('book')
                  }}
                >
                  <Ellipsis />
                </button>
              </div>
            ))}
          </nav>
          <div className="spacer" />
          {mode === 'list' && (!mobile || drawer) && (
            <CalendarPanel>
              <Mini
                items={source}
                month={month}
                change={change}
                selected={date || focus?.date}
                choose={choose}
              />
            </CalendarPanel>
          )}
          <button
            className="import"
            onClick={() => {
              menu(false)
              open('import')
            }}
          >
            <Import />
            {t('importDayOne')}
          </button>
          <button
            className="account"
            onClick={() => {
              menu(false)
              open('settings')
            }}
          >
            <span>{user.name[0].toUpperCase()}</span>
            {user.name}
            <Cog />
          </button>
        </div>
        <div className="sidebarFooter">
          <button
            onClick={() => {
              menu(false)
              open('trash')
            }}
          >
            <Trash2 />
            {t('trash')}
          </button>
        </div>
      </aside>
      {mode === 'list' ? (
        <>
          <section className="timeline">
            <header>
              {controls}
              <h2>{date ? displayDate(date) : title}</h2>
              {add}
            </header>
            <div className="search">
              <Search />
              <input
                aria-label={t('search')}
                placeholder={t('entrySearchPlaceholder')}
                maxLength={1024}
                value={query}
                onChange={(e) => {
                  search(e.target.value)
                  select(undefined)
                  filter('')
                  list.current?.scrollTo(0, 0)
                }}
              />
              {query ? (
                <button title={t('clearSearch')} onClick={() => search('')}>
                  <X />
                </button>
              ) : (
                <button title={asc ? t('newestFirst') : t('oldestFirst')} onClick={() => sort(!asc)}>
                  {asc ? <ArrowUpWideNarrow /> : <ArrowDownWideNarrow />}
                </button>
              )}
            </div>
            {(date || back === 'media') && (
              <button className="return" onClick={backTo}>
                <ChevronLeft />
                {back === 'calendar'
                  ? t('backToCalendar')
                  : back === 'media'
                    ? t('backToMedia')
                    : t('clearDate')}
              </button>
            )}

            {results.length > 0 && (
              <Timeline results={results} books={books} active={focus?.id} pick={pick} list={list} />
            )}
            {!results.length && (
              <div className="empty">
                <BookOpen />
                {query ? t('noSearchResults') : date ? t('noEntriesOnDate') : t('noEntries')}
                <button className="primary" onClick={() => create()}>
                  {books.length ? t('writeEntry') : t('newNotebook')}
                </button>
              </div>
            )}
          </section>
          <section className="reader">
            {writer ||
              (active ? (
                <>
                  <header>
                    <button className="mobileBack" title={t('backToList')} onClick={() => read(false)}>
                      <ChevronLeft />
                    </button>
                    <span className="bookTitle" style={{ color: activeBook?.color }}>
                      <Book size={17} />
                      {activeBook?.name}
                    </span>
                    <div className="actions">
                      <button
                        title={t('previousEntry')}
                        disabled={index < 1}
                        onClick={() => pick(results[index - 1])}
                      >
                        <ChevronUp />
                      </button>
                      <button
                        title={t('nextEntry')}
                        disabled={index === results.length - 1}
                        onClick={() => pick(results[index + 1])}
                      >
                        <ChevronDown />
                      </button>
                      <span />
                      <button
                        className={active.star ? 'gold' : ''}
                        title={t('starEntry')}
                        onClick={() => patch({ star: !active.star })}
                      >
                        <Star fill={active.star ? 'currentColor' : 'none'} />
                      </button>
                      <button title={t('editEntry')} onClick={() => create(active)}>
                        <PenLine />
                      </button>
                      <button
                        title={active.pin ? t('unpinEntry') : t('pinEntry')}
                        aria-pressed={active.pin}
                        onClick={() => patch({ pin: !active.pin })}
                      >
                        <Pin fill={active.pin ? 'currentColor' : 'none'} />
                      </button>
                      <button title={t('deleteEntry')} disabled={deleting} onClick={remove}>
                        <Trash2 />
                      </button>
                    </div>
                  </header>
                  <div className="scroll" key={active.id}>
                    <EntryArticle
                      item={active}
                      onTag={(tag) => {
                        search(tag)
                        filter('')
                        read(false)
                      }}
                    />
                  </div>
                </>
              ) : focus ? (
                <div className="loading">
                  {failed ? (
                    <button onClick={() => again(retry + 1)}>
                      {t('retryError', { error: failed.text() })}
                    </button>
                  ) : (
                    t('loading')
                  )}
                </div>
              ) : (
                <div className="empty">
                  <button title={t('backToList')} onClick={() => read(false)}>
                    <ChevronLeft />
                    {t('backToList')}
                  </button>
                  <BookOpen />
                  {t('chooseEntry')}
                </div>
              ))}
          </section>
        </>
      ) : mode === 'trips' ? (
        <Suspense fallback={<div className="loading">{t('openingTrips')}</div>}>
          <TravelLibrary controls={controls} />
        </Suspense>
      ) : (
        <section className="overview">
          <header>
            {controls}
            <h2>{mode === 'media' ? t('mediaLibrary') : t('calendar')}</h2>
            <select
              aria-label={t('chooseNotebook')}
              value={current?.id || (star ? 'star' : 'all')}
              onChange={(e) =>
                reset(mode, Number(e.target.value) || undefined, e.target.value === 'star')
              }
            >
              <option value="all">{t('allEntries')}</option>
              <option value="star">{t('starredEntries')}</option>
              {books.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>

            {add}
          </header>
          {query && (
            <button className="return" onClick={() => search('')}>
              {t('searchQuery', { query })}
              <X />
            </button>
          )}
          {mode === 'calendar' ? (
            <CalendarPanel fallback={<div className="loading">{t('openingCalendar')}</div>}>
              <Calendar
                key={String(bid) + '-' + star}
                items={source}
                month={month}
                position={position}
                choose={choose}
              />
            </CalendarPanel>
          ) : (
            <Library
              source={source}
              pick={(e) => {
                origin('media')
                pick(e)
              }}
            />
          )}
        </section>
      )}
      {dialog === 'trash' && (
        <Suspense fallback={null}>
          <Trash
            account={user.name}
            close={() => open(undefined)}
            refresh={refresh}
            resume={(item) => {
              open(undefined)
              if (item) {
                view('list')
                select(item.id)
                read(true)
              }
              create(item)
            }}
          />
        </Suspense>
      )}
      {dialog === 'book' && <BookDialog {...args} book={notebook} />}
      {dialog === 'settings' && <Settings {...args} logout={logout} />}
      {dialog === 'import' && (
        <ImportDialog
          {...args}
          refresh={async () => {
            pending.current = 0
            await refresh()
            reset()
          }}
        />
      )}
      {error && <div className="toast">{error.text()}</div>}
    </main>
  )
}
initializeLanguage()
createRoot(document.getElementById('root')!).render(<App />)
