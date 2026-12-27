import { useSyncExternalStore } from 'react'
import { Languages } from 'lucide-react'
import { preferredLanguage, type Language } from '../server/locale.ts'
import { isServerMessage, serverText } from '../server/messages.ts'
import { messages } from './messages'

export type Preference = Language | 'system'
type Key = keyof typeof messages
type Values = Record<string, string | number>

const storageKey = 'journal-language'
const readPreference = (): Preference => {
  try {
    const stored = localStorage.getItem(storageKey)
    if (stored === 'zh' || stored === 'en') return stored
  } catch {
    // A restricted browser can still use the selector for the current tab.
  }
  return 'system'
}
const effective = (preference: Preference): Language =>
  preference === 'system'
    ? preferredLanguage(navigator.languages ? navigator.languages[0] : navigator.language)
    : preference
let state = { preference: readPreference(), language: 'en' as Language }
const subscribers = new Set<() => void>()
const subscribe = (notify: () => void) => {
  subscribers.add(notify)
  return () => subscribers.delete(notify)
}
const snapshot = () => state
export const useLanguage = () => useSyncExternalStore(subscribe, snapshot)
export const language = () => state.language
export const locale = () => (language() === 'zh' ? 'zh-CN' : 'en-US')

export function t(key: Key, values: Values = {}) {
  return messages[key][language() === 'zh' ? 0 : 1].replace(/\{(\w+)\}/g, (_, name: string) =>
    String(values[name] ?? ''),
  )
}

export function count(one: Key, many: Key, value: number) {
  return t(value === 1 ? one : many, { count: new Intl.NumberFormat(locale()).format(value) })
}

function updateDocument() {
  document.documentElement.lang = language() === 'zh' ? 'zh-Hans' : 'en'
  document.title = t('appName')
  document.querySelector('meta[name=apple-mobile-web-app-title]')?.setAttribute('content', t('appName'))
  if (import.meta.env.PROD) {
    let manifest = document.querySelector<HTMLLinkElement>('link[rel=manifest]')
    if (!manifest) {
      manifest = document.createElement('link')
      manifest.rel = 'manifest'
      document.head.append(manifest)
    }
    manifest.href = '/journal-' + language() + '.webmanifest'
  }
}

function update(preference: Preference) {
  const next = effective(preference)
  if (state.preference === preference && state.language === next) return
  state = { preference, language: next }
  updateDocument()
  for (const notify of subscribers) notify()
}

export function initializeLanguage() {
  state = { preference: state.preference, language: effective(state.preference) }
  updateDocument()
  window.addEventListener('languagechange', () => update(state.preference))
  window.addEventListener('storage', (event) => {
    if (event.key === storageKey || event.key === null) update(readPreference())
  })
}

export function LanguagePicker() {
  const { preference } = useLanguage()
  return (
    <label className="languagePicker">
      <Languages aria-hidden="true" />
      <select
        aria-label={t('language')}
        value={preference}
        onChange={(event) => {
          event.stopPropagation()
          const value = event.currentTarget.value as Preference
          try {
            localStorage.setItem(storageKey, value)
          } catch {
            /* Keep the in-memory choice. */
          }
          update(value)
        }}
      >
        <option value="system">{t('systemLanguage')}</option>
        <option value="zh" lang="zh-Hans">
          中文
        </option>
        <option value="en" lang="en">
          English
        </option>
      </select>
    </label>
  )
}

// Statuses stay as functions until render so asynchronous work survives a language change.
export type Notice = { text: () => string }
export const notice = (key: Key, values?: Values): Notice => ({ text: () => t(key, values) })
class DisplayError extends Error {
  readonly status?: number
  constructor(text: () => string, status?: number) {
    super()
    this.status = status
    Object.defineProperty(this, 'message', { get: text })
  }
}

export function errorNotice(error: unknown): Notice {
  if (error instanceof TypeError) return notice('connectionFailed')
  return error instanceof DisplayError ? { text: () => error.message } : notice('actionIncomplete')
}

export function localError(key: Key) {
  return new DisplayError(() => t(key))
}

export function apiError(status: number, key: string | null, fallback: unknown) {
  return new DisplayError(() => {
    if (key && isServerMessage(key)) return serverText(key, language())
    if (status === 429) return t('rateLimited')
    return typeof fallback === 'string' ? fallback : t('actionFailed')
  }, status)
}
