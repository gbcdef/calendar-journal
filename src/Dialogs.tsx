import Install from './Install'
import { useEffect, useState, type FormEvent } from 'react'
import {
  CloudUpload,
  FileArchive,
  Check,
  Trash2,
  LogOut,
  UserPlus,
  KeyRound,
  Download,
} from 'lucide-react'
import { Modal, message, api, type Book, type State } from './shared'

type Props = { state: State; close: () => void; refresh: () => Promise<void> }
export function BookDialog({ book, state, close, refresh }: { book?: Book } & Props) {
  const [color, pick] = useState(book?.color || state.colors[state.books.length % state.colors.length])
  const [error, set] = useState('')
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
    <Modal title={book ? '编辑日记本' : '新建日记本'} close={close}>
      <form onSubmit={save}>
        <label>
          名称
          <input autoFocus name="name" defaultValue={book?.name} required placeholder="日记本名称" />
        </label>
        <div className="swatches">
          {state.colors.map((c) => (
            <button title={c} key={c} style={{ background: c }} type="button" onClick={() => pick(c)}>
              {color === c && <Check />}
            </button>
          ))}
        </div>
        {error && <div className="error">{error}</div>}
        <footer>
          {book && !state.entries.some((e) => e.book === book.id) && (
            <button
              type="button"
              className="danger"
              onClick={async () => {
                if (confirm('删除空日记本？'))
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
              删除
            </button>
          )}
          <button className="primary">保存</button>
        </footer>
      </form>
    </Modal>
  )
}

type Stats = { books: number; added: number; skipped: number; media: number; missing: number }
export function ImportDialog({ close, refresh }: Props) {
  const [busy, wait] = useState(false),
    [result, done] = useState<Stats>(),
    [error, set] = useState('')
  async function upload(file?: File) {
    if (!file || busy) return
    const form = new FormData()
    form.append('zip', file)
    wait(true)
    set('')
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
    <Modal title="导入 Day One" close={() => !busy && close()}>
      {result ? (
        <>
          <div className="success">
            <Check />
            已处理 {result.books} 个日记本
          </div>
          <p>
            新增 {result.added} 篇，跳过重复 {result.skipped} 篇。已关联 {result.media} 项媒体，缺失{' '}
            {result.missing} 项。
          </p>
          <footer>
            <button className="primary" onClick={close}>
              完成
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
                正在上传并导入，请保持页面打开…
              </>
            ) : (
              <>
                <CloudUpload />
                选择或拖入 ZIP 压缩包<small>Day One JSON 导出 · 最大 8 GiB</small>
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
          <p>导入到当前账号。同名日记本会合并，已有 UUID 的日记会跳过，保留本地修改。</p>
          {error && <div className="error">{error}</div>}
        </>
      )}
    </Modal>
  )
}

type Person = { id: number; name: string; admin: number }
export function Settings({ state, close, logout }: Props & { logout: () => void }) {
  const [people, users] = useState<Person[]>([]),
    [mode, edit] = useState<'profile' | 'new' | Person>('profile')
  const [error, set] = useState(''),
    [note, info] = useState('')
  const load = () =>
    api<Person[]>('users')
      .then(users)
      .catch((e) => set(message(e)))
  useEffect(() => {
    if (state.user.admin) void load()
  }, [state.user.admin])
  function page(next: typeof mode) {
    edit(next)
    set('')
    info('')
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const data = Object.fromEntries(new FormData(form))
    set('')
    info('')
    if (data.password !== data.confirm) return set('两次输入的密码不一致')
    try {
      await api(mode === 'new' ? 'users' : 'password', {
        ...data,
        user: typeof mode === 'object' ? mode.id : undefined,
      })
      form.reset()
      page('profile')
      info(mode === 'new' ? '用户已创建' : '密码已更新，其他会话已失效')
      if (state.user.admin) await load()
    } catch (e) {
      set(message(e))
    }
  }
  return (
    <Modal
      title={mode === 'profile' ? '账号设置' : mode === 'new' ? '创建用户' : '重置密码 · ' + mode.name}
      close={close}
    >
      {mode === 'profile' && (
        <>
          <div className="spread">
            <strong>{state.user.name}</strong>
            <button onClick={logout}>
              <LogOut />
              退出登录
            </button>
          </div>
          <Install />
          <a className="export" href="/api/calendar-journal/export" download>
            <Download />
            导出我的 Day One ZIP
          </a>
          <h3>修改密码</h3>
        </>
      )}
      <form key={typeof mode === 'object' ? mode.id : mode} onSubmit={submit}>
        {mode === 'profile' ? (
          <input
            required
            type="password"
            autoComplete="current-password"
            name="current"
            placeholder="当前密码"
          />
        ) : mode === 'new' ? (
          <input required name="name" placeholder="用户名（字母、数字、中文、_.@-）" />
        ) : (
          <p>保存后该用户的所有登录会话都会失效。</p>
        )}
        <input
          name="password"
          required
          type="password"
          autoComplete="new-password"
          minLength={10}
          placeholder="新密码（至少 10 位）"
        />
        <input
          name="confirm"
          required
          type="password"
          autoComplete="new-password"
          minLength={10}
          placeholder="确认新密码"
        />
        {error && <div className="error">{error}</div>}
        {note && <div className="success">{note}</div>}
        <footer>
          {mode !== 'profile' && (
            <button type="button" onClick={() => page('profile')}>
              返回
            </button>
          )}
          <button className="primary">{mode === 'new' ? '创建用户' : '保存密码'}</button>
        </footer>
      </form>
      {mode === 'profile' && state.user.admin && (
        <div className="people">
          <div className="spread">
            <h3>用户管理</h3>
            <button onClick={() => page('new')}>
              <UserPlus />
              创建用户
            </button>
          </div>
          {people.map((p) => (
            <div key={p.id} className="spread">
              {p.name}
              {p.admin ? (
                <small>管理员</small>
              ) : (
                <button onClick={() => page(p)}>
                  <KeyRound />
                  重置密码
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}
