export type Language = 'zh' | 'en'

export function preferredLanguage(primary: string | undefined): Language {
  return /^zh(?:[-_][a-z0-9]{1,8})*$/i.test(primary?.trim() ?? '') ? 'zh' : 'en'
}

export function requestLanguage(header: string | string[] | undefined): Language {
  const value = typeof header === 'string' ? header : header?.[0]
  return preferredLanguage(value?.split(',', 1)[0].split(';', 1)[0])
}

export function nearPlace(name: string, language: Language) {
  return language === 'zh' ? name + '附近' : 'Near ' + name
}
