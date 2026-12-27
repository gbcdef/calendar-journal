// Shared by the ZIP-backed data model, editor decorations, preview and reader.
export type MomentAsset = {
  identifier: string
  kind: 'photos' | 'videos' | 'audios' | 'pdfAttachments'
}

export function marker(asset: MomentAsset) {
  const path = { photos: '//', videos: '/video/', audios: '/audio/', pdfAttachments: '/pdf/' }[
    asset.kind
  ]
  return '![](dayone-moment:' + path + asset.identifier + ')'
}

export function references(text: string) {
  const pattern = /!\[[^\]\n]*\]\(dayone-moment:\/{1,2}(?:(?:photo|audio|video|pdf)\/)?([\w-]+)\)/gi
  return Array.from(text.matchAll(pattern), (m) => ({
    from: m.index!,
    to: m.index! + m[0].length,
    id: m[1],
  }))
}
export function withoutMedia(text: string) {
  const refs = references(text)
  if (!refs.length) return text
  let cursor = 0,
    result = ''
  for (const r of refs) {
    result += text.slice(cursor, r.from)
    cursor = r.to
  }
  return result + text.slice(cursor)
}

type Part<T> = { type: 'text'; text: string } | { type: 'media'; items: T[] }
export function layout<T extends MomentAsset>(text: string, media: T[]) {
  const assets = new Map(media.map((m) => [m.identifier, m]))
  const used = new Set<string>()
  const parts: Part<T>[] = []
  function paragraph(value: string) {
    if (value.trim()) parts.push({ type: 'text', text: value })
  }
  function add(asset: T) {
    const last = parts.at(-1)
    if (asset.kind === 'photos' && last?.type === 'media' && last.items[0].kind === 'photos')
      last.items.push(asset)
    else parts.push({ type: 'media', items: [asset] })
    used.add(asset.identifier)
  }
  let cursor = 0
  for (const r of references(text)) {
    const asset = assets.get(r.id)
    if (!asset) continue
    paragraph(text.slice(cursor, r.from))
    add(asset)
    cursor = r.to
  }
  paragraph(text.slice(cursor))
  // Some Day One exports and older clients include media without a text anchor.
  for (const asset of media) if (!used.has(asset.identifier)) add(asset)
  return parts
}
