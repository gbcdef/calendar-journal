;(() => {
  const root = new URL('.', document.currentScript.src)
  const pageLanguage = document.documentElement.lang === 'zh-CN' ? 'zh' : 'en'
  const preferenceKey = 'calendar-journal-site-language'
  const modes = ['system', 'zh', 'en']

  function preference() {
    const explicit = new URLSearchParams(location.search).get('lang')
    if (modes.includes(explicit)) return explicit
    try {
      const stored = localStorage.getItem(preferenceKey)
      if (modes.includes(stored)) return stored
    } catch {
      // The switch still works when the browser blocks site storage.
    }
    return 'system'
  }

  function languageFor(mode) {
    if (mode !== 'system') return mode
    const primary = navigator.languages?.length ? navigator.languages[0] : navigator.language
    return /^zh(?:[-_]|$)/i.test(primary || '') ? 'zh' : 'en'
  }

  function redirect(url, mode) {
    const language = languageFor(mode)
    if (language === pageLanguage) return false
    const destination = new URL(language === 'zh' ? './' : './en/', root)
    destination.search = url.search
    destination.hash = url.hash
    document.documentElement.hidden = true
    location.replace(destination)
    return true
  }

  if (redirect(new URL(location.href), preference())) return

  document.addEventListener('DOMContentLoaded', () => {
    const control = document.querySelector('[data-site-language]')
    const input = control.querySelector('select')
    input.value = preference()
    control.hidden = false

    input.addEventListener('change', () => {
      const mode = input.value
      const url = new URL(location.href)
      try {
        localStorage.setItem(preferenceKey, mode)
        url.searchParams.delete('lang')
      } catch {
        url.searchParams.set('lang', mode)
      }
      if (!redirect(url, mode) && url.href !== location.href) {
        history.replaceState(history.state, '', url)
      }
    })

    function applyPreference() {
      const mode = preference()
      if (!redirect(new URL(location.href), mode)) input.value = mode
    }

    window.addEventListener('languagechange', applyPreference)
    window.addEventListener('pageshow', (event) => {
      if (event.persisted) applyPreference()
    })
  })
})()
