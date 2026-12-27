import { language, t } from './i18n'
import { StateField, ChangeSet, Facet } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'
import { marker, references, type MomentAsset } from '../server/moments.ts'
import type { Item } from './shared'
export type Asset = Item['media'][number]
export const dragType = 'application/x-calendar-journal-media'
const mediaKind = { photos: 'photo', videos: 'video', audios: 'audio' } as const
export const assetLabel = (kind: Asset['kind']) => (kind === 'pdfAttachments' ? 'PDF' : t(mediaKind[kind]))
export const assetLanguage = Facet.define<ReturnType<typeof language>, ReturnType<typeof language>>({
  combine: (values) => values[0] ?? 'en',
})

export function localAsset(file: File): Asset {
  const ext = file.name.split('.').pop()?.toLowerCase() || ''
  const kind =
    file.type.startsWith('video/') || ['m4v', 'mov', 'mp4', 'webm'].includes(ext)
      ? 'videos'
      : file.type.startsWith('audio/') || ['m4a', 'aac', 'wav', 'mp3', 'ogg', 'flac'].includes(ext)
        ? 'audios'
        : ext === 'pdf'
          ? 'pdfAttachments'
          : 'photos'
  const src = URL.createObjectURL(file)
  return {
    kind,
    src,
    thumb: kind === 'photos' ? src : undefined,
    width: 4,
    height: 3,
    identifier: Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
      b.toString(16).padStart(2, '0'),
    )
      .join('')
      .toUpperCase(),
  }
}

type Actions = {
  find: (id: string) => Asset | undefined
  move: (id: string) => void
  remove: (id: string) => void
}
class MediaWidget extends WidgetType {
  asset: Asset
  actions: Actions
  uiLanguage: ReturnType<typeof language>
  constructor(asset: Asset, actions: Actions, uiLanguage: ReturnType<typeof language>) {
    super()
    this.asset = asset
    this.actions = actions
    this.uiLanguage = uiLanguage
  }
  eq(other: MediaWidget) {
    return this.asset.identifier === other.asset.identifier && this.uiLanguage === other.uiLanguage
  }
  toDOM() {
    const { asset } = this
    const wrap = document.createElement('span')
    wrap.className = 'inlineAsset'
    wrap.dataset.asset = asset.identifier
    wrap.title = t('dragMedia')
    wrap.contentEditable = 'false'
    wrap.draggable = true
    wrap.ondragstart = (e) => {
      if (!e.dataTransfer) return
      e.dataTransfer.setData(dragType, asset.identifier)
      e.dataTransfer.effectAllowed = 'move'
      e.stopPropagation()
    }
    if (asset.thumb) {
      const img = document.createElement('img')
      img.alt = assetLabel(asset.kind)
      img.loading = 'lazy'
      img.decoding = 'async'
      img.src = asset.thumb.replace('&preview=1', '&preview=small')
      img.draggable = false
      wrap.append(img)
    } else {
      const label = document.createElement('span')
      label.textContent = asset.src
        ? assetLabel(asset.kind)
        : t('missingAsset', { kind: assetLabel(asset.kind) })
      wrap.append(label)
    }
    for (const [action, handler] of [
      ['move', this.actions.move],
      ['remove', this.actions.remove],
    ] as const) {
      const button = document.createElement('button')
      button.type = 'button'
      button.title = t(action === 'move' ? 'moveAsset' : 'removeAsset', { kind: assetLabel(asset.kind) })
      button.textContent = t(action)
      button.onmousedown = (e) => e.preventDefault()
      button.onclick = (e) => {
        e.preventDefault()
        e.stopPropagation()
        handler(asset.identifier)
      }
      wrap.append(button)
    }
    return wrap
  }
}

export function inlineAssets(actions: Actions) {
  function decorate(text: string, uiLanguage: ReturnType<typeof language>) {
    const ranges = references(text).flatMap((r) => {
      const asset = actions.find(r.id)
      return asset
        ? [Decoration.replace({ widget: new MediaWidget(asset, actions, uiLanguage) }).range(r.from, r.to)]
        : []
    })
    return Decoration.set(ranges)
  }
  // A single atomic region keeps cursor movement and deletion outside the hidden URL.
  const field = StateField.define<DecorationSet>({
    create: (state) => decorate(state.doc.toString(), state.facet(assetLanguage)),
    update: (old, tr) => {
      const uiLanguage = tr.state.facet(assetLanguage)
      return tr.docChanged || uiLanguage !== tr.startState.facet(assetLanguage)
        ? decorate(tr.state.doc.toString(), uiLanguage)
        : old
    },
    provide: (f) => EditorView.decorations.from(f),
  })
  return [field, EditorView.atomicRanges.of((view) => view.state.field(field))]
}

export function place(view: EditorView, assets: MomentAsset[], at = view.state.selection.main.head) {
  const doc = view.state.doc.toString()
  const ids = new Set(assets.map((m) => m.identifier))
  const ranges = references(doc)
  const inside = ranges.find((r) => r.from < at && at < r.to)
  if (inside) at = inside.to
  // Apply the move as one undoable transaction. Never erase selected prose when inserting.
  const deletions = ranges.filter((r) => ids.has(r.id)).map(({ from, to }) => ({ from, to }))
  if (
    deletions.length === 1 &&
    assets.length === 1 &&
    (at === deletions[0].from || at === deletions[0].to)
  )
    return
  // Remove the line break belonging to a standalone image when moving it.
  for (const range of deletions) {
    if ((!range.from || doc[range.from - 1] === '\n') && doc[range.to] === '\n') range.to++
  }
  const changes = view.state.changes(deletions)
  const position = changes.mapPos(at)
  const remaining = changes.apply(view.state.doc).toString()
  const before = position && remaining[position - 1] !== '\n' ? '\n' : ''
  const after = remaining[position] === '\n' ? '' : '\n'
  const insert = before + assets.map(marker).join('\n') + after
  view.dispatch({
    changes: changes.compose(
      // The insertion coordinates refer to the document after removing the old position.
      ChangeSet.of({ from: position, insert }, remaining.length),
    ),
    selection: { anchor: position + insert.length + (after ? 0 : 1) },
    scrollIntoView: true,
    userEvent: 'input.media',
  })
  view.focus()
}
