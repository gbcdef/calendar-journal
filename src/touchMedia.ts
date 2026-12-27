import { ViewPlugin, type EditorView } from '@codemirror/view'

type Target = { at: number; x: number; y: number; width: number; height: number }

// Snap the upper and lower halves of an image to its boundaries. In prose
// the caret follows the finger, so even a long paragraph can be split.
function target(view: EditorView, x: number, y: number, bounds: DOMRect): Target | null {
  const line = document.elementFromPoint(x, y)?.closest('.cm-line')
  const image = line?.querySelector<HTMLElement>('.inlineAsset')
  if (
    image &&
    line &&
    line.querySelectorAll('.inlineAsset').length === 1 &&
    view.contentDOM.contains(image)
  ) {
    const box = image.getBoundingClientRect()
    const above = y < box.top + box.height / 2
    const at = view.posAtDOM(line, 0)
    const row = view.state.doc.lineAt(at)
    if (row.text.startsWith('![') && row.text.endsWith(')'))
      return {
        at: above ? row.from : row.to,
        x: bounds.left,
        y: above ? box.top - 4 : box.bottom + 2,
        width: bounds.width,
        height: 3,
      }
  }
  const at = view.posAtCoords({ x, y }, false)
  const caret = view.coordsAtPos(at)
  if (!caret) return null
  return { at, x: caret.left, y: caret.top, width: 3, height: Math.max(18, caret.bottom - caret.top) }
}

function bind(view: EditorView, drop: (id: string, at: number) => void) {
  const scroller = view.scrollDOM
  const ghost = document.createElement('div')
  const guide = document.createElement('div')
  ghost.className = 'touchGhost'
  guide.className = 'touchGuide'
  let pending: { node: HTMLElement; target: HTMLElement; id: string; start: Touch } | undefined
  let timer = 0,
    frame = 0
  let active = false
  let point: Touch
  let destination: Target | null = null

  function cancel() {
    clearTimeout(timer)
    cancelAnimationFrame(frame)
    if (pending) {
      pending.target.removeEventListener('touchmove', move, true)
      pending.target.removeEventListener('touchend', end, true)
      pending.target.removeEventListener('touchcancel', cancel, true)
      pending.node.classList.remove('touchSource')
      pending.node.draggable = true
    }
    pending = undefined
    active = false
    destination = null
    ghost.remove()
    guide.remove()
  }
  function draw() {
    if (!pending || !active) return
    const x = point.clientX,
      y = point.clientY
    const bounds = scroller.getBoundingClientRect()
    const top = Math.max(bounds.top, window.visualViewport?.offsetTop ?? 0)
    const bottom = Math.min(
      bounds.bottom,
      window.visualViewport
        ? window.visualViewport.height + window.visualViewport.offsetTop
        : window.innerHeight,
    )
    ghost.style.transform = 'translate(' + x + 'px,' + y + 'px)'
    destination = null
    guide.hidden = true
    if (
      x < bounds.left - 10 ||
      x > bounds.right + 10 ||
      y < top - 20 ||
      y > bottom + 20 ||
      bottom - top < 20
    )
      return
    if (Math.hypot(x - pending.start.clientX, y - pending.start.clientY) < 8) return
    const edge = Math.min(48, (bottom - top) / 4)
    const speed = Math.max(0, y - bottom + edge) - Math.max(0, top + edge - y)
    const prev = scroller.scrollTop
    if (speed) scroller.scrollTop += Math.sign(speed) * Math.ceil(Math.abs(speed) / 4)
    destination = target(
      view,
      Math.min(bounds.right - 3, Math.max(bounds.left + 3, x)),
      Math.min(bottom - 4, Math.max(top + 4, y)),
      bounds,
    )
    if (destination) {
      guide.hidden = false
      const { x, y, width, height } = destination
      Object.assign(guide.style, {
        left: x + 'px',
        top: y + 'px',
        width: width + 'px',
        height: height + 'px',
      })
    }
    if (scroller.scrollTop !== prev) frame = requestAnimationFrame(draw)
  }
  function start(e: TouchEvent) {
    cancel()
    if (e.touches.length !== 1 || !(e.target instanceof HTMLElement) || e.target.closest('button'))
      return
    const node = e.target.closest<HTMLElement>('.inlineAsset')
    const id = node?.dataset.asset
    if (!node || !id) return
    node.draggable = false
    // CodeMirror removes distant lines as we scroll. Touch events continue
    // targeting the original element, even after it leaves the DOM.
    const target = e.target
    pending = { node, target, id, start: e.touches[0] }
    target.addEventListener('touchmove', move, { capture: true, passive: false })
    target.addEventListener('touchend', end, { capture: true, passive: false })
    target.addEventListener('touchcancel', cancel, true)
    point = e.touches[0]
    timer = window.setTimeout(() => {
      if (!pending || !node.isConnected) return cancel()
      active = true
      node.classList.add('touchSource')
      ghost.replaceChildren(node.firstElementChild!.cloneNode(true))
      document.body.append(ghost, guide)
      draw()
    }, 400)
  }
  function move(e: TouchEvent) {
    if (!pending) return
    if (e.touches.length !== 1 || !e.cancelable) return cancel()
    point = e.touches[0]
    if (!active) {
      if (Math.hypot(point.clientX - pending.start.clientX, point.clientY - pending.start.clientY) > 8)
        cancel()
      return
    }
    e.preventDefault()
    e.stopPropagation()
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(draw)
  }
  function end(e: TouchEvent) {
    if (!pending || !active) return cancel()
    if (e.cancelable) e.preventDefault()
    e.stopPropagation()
    cancelAnimationFrame(frame)
    point = e.changedTouches[0] ?? point
    draw()
    const id = pending.id,
      at = destination?.at
    cancel()
    if (at !== undefined) drop(id, at)
  }
  function block(e: Event) {
    if (pending) e.preventDefault()
  }
  // Only images get non-passive move listeners. Other swipes use native scrolling.
  scroller.addEventListener('touchstart', start, { capture: true, passive: true })
  scroller.addEventListener('contextmenu', block, true)
  scroller.addEventListener('dragstart', block, true)
  window.addEventListener('blur', cancel)
  return {
    destroy() {
      cancel()
      scroller.removeEventListener('touchstart', start, true)
      scroller.removeEventListener('contextmenu', block, true)
      scroller.removeEventListener('dragstart', block, true)
      window.removeEventListener('blur', cancel)
    },
  }
}
export const touchMedia = (drop: (id: string, at: number) => void) =>
  ViewPlugin.define((view) => bind(view, drop))
