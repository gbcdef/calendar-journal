import { apiError, errorNotice, LanguagePicker, language, locale, t, type Notice } from './i18n'
import { withoutMedia } from '../server/moments.ts'
import { useState, type ReactNode, type FormEvent } from 'react'
import { X, BookOpen, LockKeyhole, UserRound, ArrowRight } from 'lucide-react'
import type { view, books, journalIndex, snippets } from '../server/model.ts'
export type Item = ReturnType<typeof view>
export type Book = ReturnType<typeof books>[number]
export type Summary = ReturnType<typeof journalIndex>[number]
export type Snippet = ReturnType<typeof snippets>[number]
export function thumb(e: Summary, index = e.attachments.search(/[pv]/)) {
  if (index < 0 || !['p', 'v'].includes(e.attachments[index])) return undefined
  return '/api/calendar-journal/media/' + e.id + '/' + index + '?v=' + e.rev + '&preview=small'
}
export type State = {
  user: { name: string; admin: boolean }
  entries: Summary[]
  books: Book[]
  colors: string[]
}
export const message = errorNotice
export async function api<T = unknown>(
  route: string,
  data?: object,
  method = data ? 'POST' : 'GET',
  signal?: AbortSignal,
): Promise<T> {
  const form = data instanceof FormData
  const res = await fetch('/api/calendar-journal/' + route, {
    method,
    signal,
    keepalive: route === 'logout',
    headers: {
      'Accept-Language': language(),
      'X-Journal': '1',
      ...(data && !form ? { 'Content-Type': 'application/json' } : {}),
    },
    body: form ? data : JSON.stringify(data),
  })
  if (res.status === 204) return undefined as T
  const value = await res.json()
  if (!res.ok) {
    if (res.status === 401 && route !== 'login') window.dispatchEvent(new Event('expired'))
    throw apiError(res.status, res.headers.get('X-Journal-Message'), value.error)
  }
  return value
}
export const clean = (text: string) => withoutMedia(text).trim()
export const plain = (text: string) =>
  clean(text)
    .replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_‘{|}~])/g, '$1')
    .replace(/^#{1,6}\s*|[*_\x60~]/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
export const day = (date: Date) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
const localDay = (date: string) => new Date(date.slice(0, 10) + 'T12:00')
export const displayDate = (date: string) =>
  localDay(date).toLocaleDateString(locale(), { year: 'numeric', month: 'long', day: 'numeric' })
export const displayMonth = (date: string) =>
  localDay(date).toLocaleDateString(locale(), { year: 'numeric', month: 'long' })
export const displayTime = (date: string) =>
  new Date('2000-01-01T' + date.slice(11, 16)).toLocaleTimeString(locale(), {
    hour: 'numeric',
    minute: '2-digit',
    hour12: language() === 'en',
  })
export const week = (date: string, width: 'long' | 'short' | 'narrow' = 'long') =>
  localDay(date).toLocaleDateString(locale(), { weekday: width })
export function Mark() {
  return (
    <span className="mark">
      <BookOpen size={23} strokeWidth={2.25} />
    </span>
  )
}
export function Modal({
  title,
  close,
  children,
  wide = false,
  className = '',
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
  className?: string
}) {
  return (
    <div className="veil">
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={['modal', wide && 'wide', className].filter(Boolean).join(' ')}
      >
        <header>
          <h2>{title}</h2>
          <button title={t('close')} onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </section>
    </div>
  )
}
export function Login({ reload }: { reload: () => Promise<void> }) {
  const [error, set] = useState<Notice>(),
    [busy, wait] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    wait(true)
    try {
      await api('login', Object.fromEntries(new FormData(e.currentTarget)))
      await reload()
    } catch (e) {
      set(message(e))
    } finally {
      wait(false)
    }
  }
  return (
    <div className="login">
      <div className="loginBox">
        <div className="cover">
          <div className="brand">
            <Mark />
            {t('appName')}
          </div>
          <div className="coverText">
            <h1>
              {t('marketingLine1')}
              <br />
              {t('marketingLine2')}
            </h1>
          </div>
          <svg
            className="land"
            viewBox="0 0 500 440"
            preserveAspectRatio="xMidYMax slice"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="water" x2="0" y2="1">
                <stop stopColor="#d8f0fa" />
                <stop offset="1" stopColor="#5599d6" />
              </linearGradient>
              <linearGradient id="rock" x2="0.3" y2="1">
                <stop stopColor="#60a5dd" />
                <stop offset="1" stopColor="#205998" />
              </linearGradient>
              <g id="fir">
                <path d="M0 0l-5 17h2l-6 14h4l-7 15h24L5 31h4L3 17h2z" />
              </g>
            </defs>
            <circle cx="347" cy="135" r="49" fill="#fff7df" />
            <path
              d="M0 198L100 169 132 177 240 121 254 125 273 114 385 180 478 132 500 140V292H0"
              fill="#b2d5ec"
            />
            <path
              d="M0 185L40 201 80 191 168 222 252 183 293 189 401 143 434 156 500 121V260H0"
              fill="#87bce5"
            />
            <path d="M0 139L87 163 105 182 139 190 202 229 305 252H0" fill="#568fc9" />
            <path d="M500 161L401 206 358 214 282 244 240 253H500" fill="#407fbc" />
            <path d="M0 251H500V440H0Z" fill="url(#water)" />
            <path
              d="M303 256h80m-64 6h54m-88 7h73m-49 10h80m-95 10h33m3 9h34m-81 12h64m-15 15h43M84 282h92m-42 13h65m215-19h68M161 355h118m-45 29h96"
              stroke="white"
              opacity=".65"
              strokeWidth="2"
            />
            <path d="M0 215Q106 237 193 276L0 295M500 252L359 286 500 300" fill="#3774ae" />
            <path d="M0 258Q72 281 137 330L224 368 329 395 500 364V440H0" fill="url(#rock)" />
            {[...Array(24)].map((_, i) => (
              <use
                key={i}
                href="#fir"
                transform={
                  'translate(' +
                  i * 8 +
                  ' ' +
                  (216 + i * 5 - Math.sin(i * 13) * 23) +
                  ') scale(' +
                  (2.4 - i * 0.07) +
                  ')'
                }
                fill="#21558d"
              />
            ))}
            <path d="M0 310Q100 346 207 389T500 422V440H0" fill="#174779" />
            <path
              transform="translate(53 -3)"
              d="M218 75q10-1 15 6 4-11 17-13m-59 24q6-1 11 4 4-8 12-9m41-33q6-1 10 3 3-6 11-8"
              fill="none"
              stroke="#35648a"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        </div>
        <form onSubmit={submit}>
          <LanguagePicker />
          <div className="mobileBrand brand">
            <Mark />
            {t('appName')}
          </div>
          <h1>{t('welcome')}</h1>
          <p>{t('signInHelp')}</p>
          <label>
            {t('username')}
            <div className="input">
              <UserRound />
              <input name="name" required placeholder={t('enterUsername')} autoComplete="username" />
            </div>
          </label>
          <label>
            {t('password')}
            <div className="input">
              <LockKeyhole />
              <input
                name="password"
                required
                type="password"
                placeholder={t('enterPassword')}
                autoComplete="current-password"
              />
            </div>
          </label>
          {error && <p className="error">{error.text()}</p>}
          <button className="primary" disabled={busy}>
            {busy ? t('signingIn') : t('signIn')} <ArrowRight />
          </button>
          <small>{t('forgotPassword')}</small>
        </form>
      </div>
    </div>
  )
}
