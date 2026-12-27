import { count, LanguagePicker, notice, t, type Notice } from './i18n'
import Install from './Install'
import { useEffect, useState, type FormEvent } from 'react'
import { CloudUpload, FileArchive, Check, Trash2, LogOut, UserPlus, KeyRound, Download } from 'lucide-react'
import { Modal, message, api, type Book, type State } from './shared'

type Props = { state: State; close: () => void; refresh: () => Promise<void> }
export function BookDialog({ book, state, close, refresh }: { book?: Book } & Props) {
  const [color, pick] = useState(book?.color || state.colors[state.books.length % state.colors.length])
  const [error, set] = useState<Notice>()
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    try {
      await api('books', { id: book?.id, name: new FormData(e.currentTarget).get('name'), color })
      await refresh()
      close()
    } catch (e) {
      set(message(e))
    }
  }
  return (
    <Modal title={book ? t('editNotebook') : t('newNotebook')} close={close}>
      <form onSubmit={save}>
        <label>
          {t('name')}
          <input autoFocus name="name" defaultValue={book?.name} required placeholder={t('notebookName')} />
        </label>
        <div className="swatches">
          {state.colors.map((c, i) => (
            <button
              aria-label={t('notebookColor', { number: i + 1 })}
              aria-pressed={color === c}
              title={c}
              key={c}
              style={{ background: c }}
              type="button"
              onClick={() => pick(c)}
            >
              {color === c && <Check />}
            </button>
          ))}
        </div>
        {error && <div className="error">{error.text()}</div>}
        <footer>
          {book && !state.entries.some((e) => e.book === book.id) && (
            <button
              type="button"
              className="danger"
              onClick={async () => {
                if (confirm(t('confirmDeleteNotebook')))
                  try {
                    await api('books/' + book.id, undefined, 'DELETE')
                    await refresh()
                    close()
                  } catch (e) {
                    set(message(e))
                  }
              }}
            >
              <Trash2 />
              {t('delete')}
            </button>
          )}
          <button className="primary">{t('save')}</button>
        </footer>
      </form>
    </Modal>
  )
}

type Stats = { books: number; added: number; skipped: number; media: number; missing: number }
export function ImportDialog({ close, refresh }: Props) {
  const [busy, wait] = useState(false),
    [result, done] = useState<Stats>(),
    [error, set] = useState<Notice>()
  async function upload(file?: File) {
    if (!file || busy) return
    const form = new FormData()
    form.append('zip', file)
    wait(true)
    set(undefined)
    try {
      done(await api<Stats>('import', form))
      await refresh()
    } catch (e) {
      set(message(e))
    } finally {
      wait(false)
    }
  }
  return (
    <Modal title={t('importDayOne')} close={() => !busy && close()}>
      {result ? (
        <>
          <div className="success">
            <Check />
            {count('processedOneNotebook', 'processedNotebooks', result.books)}
          </div>
          <p>{t('dayOneImportResult', result)}</p>
          <footer>
            <button className="primary" onClick={close}>
              {t('done')}
            </button>
          </footer>
        </>
      ) : (
        <>
          <label
            className="drop"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              void upload(e.dataTransfer.files[0])
            }}
          >
            {busy ? (
              <>
                <FileArchive />
                {t('importingDayOne')}
              </>
            ) : (
              <>
                <CloudUpload />
                {t('selectDayOneZip')}
                <small>{t('dayOneZipLimit')}</small>
              </>
            )}
            <input
              hidden
              type="file"
              accept=".zip"
              disabled={busy}
              onChange={(e) => upload(e.target.files?.[0])}
            />
          </label>
          <p>{t('dayOneImportHelp')}</p>
          {error && <div className="error">{error.text()}</div>}
        </>
      )}
    </Modal>
  )
}

type Person = { id: number; name: string; admin: number }
export function Settings({ state, close, logout }: Props & { logout: () => void }) {
  const [people, users] = useState<Person[]>([]),
    [mode, edit] = useState<'profile' | 'new' | Person>('profile')
  const [error, set] = useState<Notice>(),
    [note, info] = useState<Notice>()
  const load = () =>
    api<Person[]>('users')
      .then(users)
      .catch((e) => set(message(e)))
  useEffect(() => {
    if (state.user.admin) void load()
  }, [state.user.admin])
  function page(next: typeof mode) {
    edit(next)
    set(undefined)
    info(undefined)
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const data = Object.fromEntries(new FormData(form))
    set(undefined)
    info(undefined)
    if (data.password !== data.confirm) return set(notice('passwordMismatch'))
    try {
      await api(mode === 'new' ? 'users' : 'password', {
        ...data,
        user: typeof mode === 'object' ? mode.id : undefined,
      })
      form.reset()
      page('profile')
      info(notice(mode === 'new' ? 'userCreated' : 'passwordUpdated'))
      if (state.user.admin) await load()
    } catch (e) {
      set(message(e))
    }
  }
  return (
    <Modal
      title={
        mode === 'profile'
          ? t('accountSettings')
          : mode === 'new'
            ? t('createUser')
            : t('resetPasswordFor', { name: mode.name })
      }
      close={close}
    >
      {mode === 'profile' && (
        <>
          <div className="spread">
            <strong>{state.user.name}</strong>
            <button onClick={logout}>
              <LogOut />
              {t('signOut')}
            </button>
          </div>
          <LanguagePicker />
          <Install />
          <a className="export" href="/api/calendar-journal/export" download>
            <Download />
            {t('exportDayOne')}
          </a>
          <h3>{t('changePassword')}</h3>
        </>
      )}
      <form key={typeof mode === 'object' ? mode.id : mode} onSubmit={submit}>
        {mode === 'profile' ? (
          <input
            required
            type="password"
            autoComplete="current-password"
            name="current"
            placeholder={t('currentPassword')}
          />
        ) : mode === 'new' ? (
          <input required name="name" placeholder={t('usernameRules')} />
        ) : (
          <p>{t('resetPasswordHelp')}</p>
        )}
        <input
          name="password"
          required
          type="password"
          autoComplete="new-password"
          minLength={10}
          placeholder={t('newPassword')}
        />
        <input
          name="confirm"
          required
          type="password"
          autoComplete="new-password"
          minLength={10}
          placeholder={t('confirmPassword')}
        />
        {error && <div className="error">{error.text()}</div>}
        {note && <div className="success">{note.text()}</div>}
        <footer>
          {mode !== 'profile' && (
            <button type="button" onClick={() => page('profile')}>
              {t('back')}
            </button>
          )}
          <button className="primary">{mode === 'new' ? t('createUser') : t('savePassword')}</button>
        </footer>
      </form>
      {mode === 'profile' && state.user.admin && (
        <div className="people">
          <div className="spread">
            <h3>{t('manageUsers')}</h3>
            <button onClick={() => page('new')}>
              <UserPlus />
              {t('createUser')}
            </button>
          </div>
          {people.map((p) => (
            <div key={p.id} className="spread">
              {p.name}
              {p.admin ? (
                <small>{t('administrator')}</small>
              ) : (
                <button onClick={() => page(p)}>
                  <KeyRound />
                  {t('resetPassword')}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}
