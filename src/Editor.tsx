import { count, LanguagePicker, locale, notice, t, useLanguage, type Notice } from './i18n'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import CodeMirror from '@uiw/react-codemirror'
import { markdown } from '@codemirror/lang-markdown'
import { EditorState, Prec } from '@codemirror/state'
import { editorPhrases } from './messages'
import { EditorView } from '@codemirror/view'
import {
  Bold,
  Heading2,
  Italic,
  List,
  Quote,
  ImagePlus,
  Eye,
  PenLine,
  X,
  Check,
  ChevronLeft,
  Trash2,
} from 'lucide-react'
import { clean, day, message, type Book, type Item } from './shared'
import { touchMedia } from './touchMedia'
import { openDraft, type DraftSession } from './drafts'
import { EntryDetails } from './EntryDetails'
import type { Place } from '../server/places.ts'
import { Body } from './Body'
import {
  inlineAssets,
  assetLabel,
  assetLanguage,
  localAsset,
  place,
  dragType,
  type Asset,
} from './InlineMedia'
import { references } from '../server/moments.ts'
type EditorProps = {
  account: string
  books: Book[]
  item?: Item
  entryId?: number
  book?: number
  date?: string
  close: () => void
  deleted: (refreshList: boolean) => void
  saved: (id: number) => Promise<void>
}
export default function Editor(props: EditorProps) {
  const slot = props.entryId ?? props.item?.id ?? 'new'
  const key = JSON.stringify([props.account, slot])
  const [session, ready] = useState<DraftSession>()
  const [problem, fail] = useState<Notice>()
  useEffect(() => {
    let live = true
    let owned: DraftSession | undefined
    let release!: () => void
    const untilClosed = new Promise<void>((r) => {
      release = r
    })
    async function start() {
      if (!live) return
      owned = await openDraft(key, props.item)
      if (!live) {
        owned.dispose()
        return
      }
      if (props.entryId && !props.item && !owned.fields) {
        fail(notice('missingDraft'))
        owned.dispose()
        return
      }
      ready(owned)
      await untilClosed
    }
    const task = navigator.locks
      ? navigator.locks.request('journal-editor:' + key, { ifAvailable: true }, (lock) => {
          if (!lock) {
            if (live) fail(notice('editingElsewhere'))
            return
          }
          return start()
        })
      : start()
    void task.catch(() => {
      if (live) fail(notice('draftStorageUnavailable'))
    })
    return () => {
      live = false
      owned?.dispose()
      release()
    }
  }, [key])
  if (!session)
    return (
      <div className="loading startup">
        <LanguagePicker />
        {problem?.text() || t('openingEditor')}
        {problem && <button onClick={props.close}>{t('back')}</button>}
      </div>
    )
  return <Writing {...props} session={session} item={session.original} />
}
function Writing({
  books,
  item,
  book,
  date,
  close,
  saved,
  deleted,
  account,
  entryId,
  session,
}: EditorProps & { session: DraftSession }) {
  const [initial] = useState(session.fields)
  const [text, write] = useState(initial?.text ?? item?.text ?? ''),
    [preview, show] = useState(false)
  const [registryMap] = useState(() => {
    const assets = initial?.media ?? item?.media ?? []
    return new Map(
      assets.map((m) => {
        const file = session.files.get(m.identifier)
        if (!file) return [m.identifier, m]
        const src = URL.createObjectURL(file)
        return [m.identifier, { ...m, src, thumb: m.kind === 'photos' ? src : undefined }]
      }),
    )
  })
  const registry = useRef(registryMap),
    uploads = useRef(session.files)
  const [removed, exclude] = useState(new Set<string>())
  const [batchPhoto, setBatchPhoto] = useState(initial?.batchPhoto)
  const [selectedBook, setBook] = useState(initial?.book ?? item?.book ?? book ?? books[0]?.id)
  const [tags, setTags] = useState(initial?.tags ?? item?.tags.join(', ') ?? '')
  const [, render] = useState(0)
  const [moving, move] = useState<string>()
  const positions = useMemo(() => new Set(references(text).map((r) => r.id)), [text])
  const media = [...registry.current.values()].filter(
    (m) => !removed.has(m.identifier) || positions.has(m.identifier),
  )
  const loose = media.filter((m) => !positions.has(m.identifier))
  const files = media.filter((m) => uploads.current.has(m.identifier))
  const [busy, wait] = useState(false),
    [error, set] = useState<Notice>()
  const editor = useRef<EditorView | null>(null),
    form = useRef<HTMLFormElement>(null)
  const dirty = useRef(false)
  const [cancel, ask] = useState(false)
  const [now] = useState(() => new Date())
  const [zone, setZone] = useState(
    () =>
      initial?.zone || item?.zone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai',
  )
  const [location, setLocation] = useState<Place | null | undefined>(initial?.location)
  const [created, setCreated] = useState(
    () => initial?.date || item?.date || (date || day(now)) + 'T' + now.toTimeString().slice(0, 8),
  )
  function removeAsset(id: string) {
    const v = editor.current
    if (!v) return
    const changes = references(v.state.doc.toString())
      .filter((r) => r.id === id)
      .map(({ from, to }) => ({ from, to }))
    if (changes.length) v.dispatch({ changes, userEvent: 'delete.media' })
    exclude((old) => new Set(old).add(id))
    dirty.current = true
    move(undefined)
    v.focus()
  }
  const { language } = useLanguage()
  const baseExtensions = useMemo(
    () => [
      markdown(),
      EditorView.lineWrapping,
      touchMedia(reposition),
      inlineAssets({
        find: (id) => registry.current.get(id),
        move,
        remove: removeAsset,
      }),
    ],
    [],
  )
  const extensions = useMemo(
    () => [
      ...baseExtensions,
      assetLanguage.of(language),
      EditorState.phrases.of(language === 'zh' ? editorPhrases : {}),
      Prec.high(
        EditorView.contentAttributes.of({
          lang: locale(),
          spellcheck: 'true',
          'aria-label': t('entryText'),
        }),
      ),
    ],
    [baseExtensions, language],
  )
  useEffect(
    () => () => {
      for (const id of uploads.current.keys()) {
        const src = registry.current.get(id)?.src
        if (src) URL.revokeObjectURL(src)
      }
    },
    [],
  )
  function insert(files: File[], at?: number) {
    const v = editor.current
    if (!v || !files.length || busy) return
    const assets = files.map((file) => {
      const m = localAsset(file)
      registry.current.set(m.identifier, m)
      uploads.current.set(m.identifier, file)
      return m
    })
    // A picker selection, paste or drop is one batch, independent of the
    // existing attachments and their current order in the text.
    const first = assets.find((m) => m.kind === 'photos')
    if (first) setBatchPhoto(first.identifier)
    place(v, assets, at)
    dirty.current = true
    move(undefined)
  }
  function reposition(id: string, at?: number) {
    const v = editor.current,
      m = registry.current.get(id)
    if (!v || !m || busy) return
    place(v, [m], at)
    move(undefined)
  }
  useLayoutEffect(() => {
    if (!dirty.current) return
    session.change({ text, date: created, zone, location, book: selectedBook, tags, media, batchPhoto })
  }, [text, created, zone, location, selectedBook, tags, removed, batchPhoto])
  useEffect(() => {
    session.notify = () => render((n) => n + 1)
    const reconnect = () => session.schedule()
    window.addEventListener('online', reconnect)
    reconnect()
    return () => {
      session.notify = () => {}
      window.removeEventListener('online', reconnect)
    }
  }, [session])
  useEffect(() => {
    // Only this previously authenticated tab can resume its active editor offline.
    sessionStorage.setItem(
      'journal-open-editor',
      JSON.stringify({ account, books, entryId: entryId ?? item?.id, hash: window.location.hash }),
    )
  }, [account, books, entryId, item?.id])
  async function finish(keepDraft = false) {
    try {
      if (keepDraft || session.pending) await session.durable()
      if (!keepDraft) await session.clear()
      sessionStorage.removeItem('journal-open-editor')
      if (session.ack.id && session.seq) await saved(session.ack.id)
      else close()
      if (keepDraft) setTimeout(() => window.dispatchEvent(new Event('journal-draft-closed')), 0)
    } catch (e) {
      set(message(e))
    }
  }
  function leave() {
    if (busy) return
    if (session.pending) ask(true)
    else void finish()
  }
  useEffect(() => {
    function handleBack() {
      if (busy || session.pending) {
        history.pushState({ writing: true }, '', item ? '#/edit/' + item.id : '#/new')
        if (!busy) ask(true)
      } else void finish()
    }
    function outside(e: MouseEvent) {
      if (e.target instanceof Element && e.target.closest('.yarl__root')) return
      if (e.target instanceof Node && !form.current?.contains(e.target)) {
        e.stopPropagation()
        e.preventDefault()
        leave()
      }
    }
    window.addEventListener('popstate', handleBack)
    document.addEventListener('click', outside, true)
    return () => {
      window.removeEventListener('popstate', handleBack)
      document.removeEventListener('click', outside, true)
    }
  }, [busy, close, item])
  function format(prefix: string, suffix = '') {
    const v = editor.current
    if (!v) return
    const { from, to } = v.state.selection.main
    v.dispatch({
      changes: { from, to, insert: prefix + v.state.sliceDoc(from, to) + suffix },
      selection: { anchor: from + prefix.length, head: to + prefix.length },
    })
    v.focus()
  }
  async function remove() {
    if (busy || !confirm(t('confirmTrashEntry'))) return
    wait(true)
    try {
      const refreshList = await session.remove({
        text,
        date: created,
        zone,
        location,
        book: selectedBook,
        tags,
        media,
        batchPhoto,
      })
      sessionStorage.removeItem('journal-open-editor')
      deleted(refreshList)
    } catch (e) {
      set(message(e))
    } finally {
      wait(false)
    }
  }
  async function save() {
    if (busy || !form.current?.reportValidity()) return
    wait(true)
    try {
      await session.flush()
      if (!session.pending) await finish()
    } catch (e) {
      set(message(e))
    } finally {
      wait(false)
    }
  }
  return (
    <div className={item ? 'writer inlineWriter' : 'writer newPage'}>
      <form
        aria-busy={busy}
        inert={busy}
        className="writing"
        ref={form}
        onChange={() => (dirty.current = true)}
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 's') {
            e.preventDefault()
            void save()
          }
        }}
      >
        <header>
          <button type="button" title={t('back')} onClick={leave}>
            <ChevronLeft />
            {t('back')}
          </button>
          <div className="writerTitle">
            <h2>{item ? t('editEntry') : t('newEntry')}</h2>
            <small role="status" className="saveStatus">
              {session.status?.text()}
            </small>
          </div>
          <div className="writerActions">
            <LanguagePicker />
            <button
              type="button"
              title={t('deleteEntry')}
              aria-label={t('deleteEntry')}
              disabled={busy}
              onClick={remove}
            >
              <Trash2 />
            </button>
            <button disabled={busy || (!item && !clean(text) && !media.length)} className="primary">
              <Check />
              {t('save')}
            </button>
          </div>
        </header>
        {session.conflict && (
          <div className="discard" role="status">
            {t('draftConflict')}
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                wait(true)
                try {
                  await session.saveCopy()
                  if (!session.pending) await finish()
                } catch (e) {
                  set(message(e))
                } finally {
                  wait(false)
                }
              }}
            >
              {t('saveAsNewEntry')}
            </button>
          </div>
        )}
        {cancel && (
          <div className="discard" role="status">
            {t('editsNotSynced')}
            <button type="button" onClick={() => ask(false)}>
              {t('keepEditing')}
            </button>
            <button type="button" className="danger" onClick={() => void finish(true)}>
              {t('keepDraftAndBack')}
            </button>
          </div>
        )}
        <div className="paper">
          <div className="fields">
            <select
              name="book"
              value={selectedBook}
              onChange={(e) => {
                dirty.current = true
                setBook(+e.target.value)
              }}
              aria-label={t('notebook')}
            >
              {books.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <input
              type="datetime-local"
              aria-label={t('localDateTime')}
              lang={locale()}
              name="date"
              required
              step="1"
              value={created}
              onChange={(e) => {
                dirty.current = true
                setCreated(e.currentTarget.value)
              }}
              title={zone}
            />
          </div>
          <EntryDetails
            item={item}
            resume={!!initial}
            savedPhoto={media.find(
              (m) => m.kind === 'photos' && m.src && !uploads.current.has(m.identifier),
            )}
            zone={zone}
            photoId={files.some((m) => m.identifier === batchPhoto) ? batchPhoto : undefined}
            uploads={uploads.current}
            location={location}
            change={(value, manual) => {
              setLocation(value)
              if (manual) dirty.current = true
            }}
            setTime={({ date, zone }) => {
              setCreated(date)
              setZone(zone)
              dirty.current = true
            }}
          />
          <div className="format">
            {!preview &&
              (
                [
                  [t('heading'), Heading2, '## '],
                  [t('bold'), Bold, '**', '**'],
                  [t('italic'), Italic, '*', '*'],
                  [t('list'), List, '- '],
                  [t('quote'), Quote, '> '],
                ] as const
              ).map(([title, Icon, p, s]) => (
                <button type="button" key={p} title={title} onClick={() => format(p, s)}>
                  <Icon />
                </button>
              ))}
            <button className="end" type="button" onClick={() => show(!preview)}>
              {preview ? (
                <>
                  <PenLine />
                  {t('edit')}
                </>
              ) : (
                <>
                  <Eye />
                  {t('preview')}
                </>
              )}
            </button>
          </div>
          {moving && !preview && (
            <div className="moveBar">
              <span>{t('chooseNewPosition')}</span>
              <button type="button" onClick={() => move(undefined)}>
                {t('cancel')}
              </button>
              <button
                type="button"
                className="primary"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => reposition(moving)}
              >
                {t('moveToCursor')}
              </button>
            </div>
          )}
          <div
            className="draft"
            onPasteCapture={(e) => {
              if (preview || !e.clipboardData.files.length) return
              e.preventDefault()
              e.stopPropagation()
              insert(Array.from(e.clipboardData.files))
            }}
            onDragOverCapture={(e) => {
              if (
                !preview &&
                (e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes(dragType))
              ) {
                e.preventDefault()
                e.stopPropagation()
                e.dataTransfer.dropEffect = e.dataTransfer.types.includes('Files') ? 'copy' : 'move'
              }
            }}
            onDropCapture={(e) => {
              const id = e.dataTransfer.getData(dragType)
              if (!id && !e.dataTransfer.files.length) return
              e.preventDefault()
              e.stopPropagation()
              if (preview) return
              const at = editor.current?.posAtCoords({ x: e.clientX, y: e.clientY }, false)
              if (id) reposition(id, at)
              else insert(Array.from(e.dataTransfer.files), at)
            }}
          >
            {preview && (
              <div className="preview">
                <Body text={text} media={media} entryId={item?.id} />
              </div>
            )}
            <div className="code" hidden={preview}>
              <CodeMirror
                value={text}
                height="100%"
                autoFocus
                extensions={extensions}
                onCreateEditor={(v) => (editor.current = v)}
                basicSetup={{ lineNumbers: false, foldGutter: false, highlightActiveLine: false }}
                placeholder={t('editorPlaceholder')}
                onChange={(value) => {
                  dirty.current = true
                  write(value)
                }}
              />
            </div>
          </div>
          {!preview && loose.length > 0 && (
            <div className="attachments">
              <small>{t('endAttachments')}</small>
              {loose.map((m) => (
                <div key={m.identifier} className="loose">
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => reposition(m.identifier)}
                  >
                    {m.thumb && <img src={m.thumb} alt="" />}
                    {t('insertAsset', { kind: assetLabel(m.kind) })}
                  </button>
                  <button
                    type="button"
                    title={t('removeAttachment')}
                    onClick={() => removeAsset(m.identifier)}
                  >
                    <X />
                  </button>
                </div>
              ))}
            </div>
          )}
          <input
            name="tags"
            value={tags}
            onChange={(e) => {
              dirty.current = true
              setTags(e.target.value)
            }}
            placeholder={t('tagsPlaceholder')}
          />
          {error && <div className="error">{error.text()}</div>}
          <footer>
            {!preview && (
              <label className="pick">
                <ImagePlus />
                {t('insertMedia')}
                <input
                  hidden
                  type="file"
                  multiple
                  accept="image/*,audio/*,video/*,.pdf"
                  onChange={(e) => {
                    insert(Array.from(e.target.files || []))
                    e.target.value = ''
                  }}
                />
              </label>
            )}
            <small>
              {!preview && positions.size > 0 && <span className="touchHint">{t('touchHint')} </span>}
              {count('oneCharacter', 'manyCharacters', clean(text).length)} ·{' '}
              {media.length ? count('oneMedia', 'manyMedia', media.length) : 'Markdown'}
            </small>
          </footer>
        </div>
      </form>
    </div>
  )
}
