/// <reference types="leaflet" />
type Mode = 'walking' | 'vehicle'
type Sample = [number, number, number]
type RawTrack = { mode: Mode; offset: number; parts: Sample[][] }
type Track = RawTrack & {
  id: number
  start: number
  end: number
  day: string
  meters: number
  lines: L.LatLng[][]
}
type Edge = { a: Sample; b: Sample; t: Track; begin: number; dt: number; first: boolean }
type Transfer = {
  i: number
  zoom: number
  start: L.Point
  end: L.Point
  center: L.Point
  follow: boolean
  elapsed: number
}
declare const tracks: RawTrack[]
;(() => {
  function $(id: 'seek'): HTMLInputElement
  function $(id: 'rate'): HTMLSelectElement
  function $(id: 'toggle'): HTMLButtonElement
  function $(id: string): HTMLElement
  function $(id: string) {
    return document.getElementById(id)!
  }
  const strings = {
    pageTitle: ['旅行足迹 · 行程回放', 'Trips · Route playback'],
    title: ['旅行足迹', 'Trips'],
    walking: ['步行', 'Walking'],
    vehicle: ['坐车', 'Driving'],
    details: ['行程明细', 'Route details'],
    reset: ['查看全部', 'Show all'],
    routes: ['行程', 'Routes'],
    tileWarning: [
      '部分底图未能加载，仍可查看轨迹。',
      'Some map tiles could not load. The route is still visible.',
    ],
    collapseTrips: ['收起行程', 'Hide routes'],
    mapLabel: ['旅行轨迹地图', 'Trip route map'],
    expandTrips: ['展开行程', 'Show routes'],
    fitRoute: ['定位到当前行程范围', 'Fit the current route'],
    baseMap: ['切换底图', 'Change basemap'],
    zoomIn: ['放大', 'Zoom in'],
    zoomOut: ['缩小', 'Zoom out'],
    play: ['播放', 'Play'],
    pause: ['暂停', 'Pause'],
    seek: ['轨迹回放进度', 'Playback progress'],
    rate: ['回放倍速', 'Playback speed'],
    language: ['语言', 'Language'],
    system: ['跟随系统', 'System'],
    pale: ['浅色地图', 'Light map'],
    standard: ['标准地图', 'Standard map'],
    aerial: ['卫星与航拍', 'Satellite and aerial'],
    noBasemap: ['无底图', 'No basemap'],
    mapSource: ['出典：国土地理院 · 地理院タイル', 'Tiles by the Geospatial Information Authority of Japan'],
    start: ['起点', 'Start'],
    end: ['终点', 'End'],
    allDates: ['全部日期', 'All dates'],
    modeFilter: ['{mode} {distance} km，点击筛选，再点取消', '{mode} {distance} km. Toggle filter.'],
    selected: ['当前选中 {distance} km', '{distance} km selected'],
    oneGroup: ['{count} 组行程', '{count} route group'],
    groups: ['{count} 组行程', '{count} route groups'],
    localTime: [
      '当地时间 UTC{offset} · 闲逛计入步行，断点不连线',
      'Local time UTC{offset} · Leisure walks count as walking. Gaps are left open.',
    ],
    nextDay: ['次日 ', 'Next day '],
    oneSegment: [
      '第 {number} 组 · {start} – {end} · {count} 个连续段',
      'Group {number} · {start} – {end} · {count} continuous segment',
    ],
    segments: [
      '第 {number} 组 · {start} – {end} · {count} 个连续段',
      'Group {number} · {start} – {end} · {count} continuous segments',
    ],
    crossingGap: ['切换轨迹段 · {time}', 'Crossing gap · {time}'],
  } as const
  type Phrase = keyof typeof strings
  const fromPrimary = (tag?: string) => (/^zh(?:[-_][a-z0-9]{1,8})*$/i.test(tag?.trim() ?? '') ? 'zh' : 'en')
  const systemLanguage = () => fromPrimary(navigator.languages ? navigator.languages[0] : navigator.language)
  const picker = $('language') as HTMLSelectElement
  const requested =
    new URLSearchParams(location.search).get('lang') ?? document.documentElement.dataset.language
  let preference = 'system'
  if (requested == null) {
    try {
      const stored = localStorage.getItem('journal-map-language')
      if (stored === 'zh' || stored === 'en') preference = stored
    } catch {
      /* Storage is optional for standalone and sandboxed maps. */
    }
  }
  let language =
    requested != null
      ? fromPrimary(requested)
      : preference === 'system'
        ? systemLanguage()
        : fromPrimary(preference)
  const text = (key: Phrase, values: Record<string, string | number> = {}) =>
    strings[key][language === 'zh' ? 0 : 1].replace(/\{(\w+)\}/g, (_, variable) => String(values[variable]))
  function dateFormatters(lang: typeof language) {
    const locale = lang === 'zh' ? 'zh-CN' : 'en-US'
    return {
      short: new Intl.DateTimeFormat(locale, { timeZone: 'UTC', month: 'short', day: 'numeric' }),
      medium: new Intl.DateTimeFormat(locale, { timeZone: 'UTC', dateStyle: 'medium' }),
      weekday: new Intl.DateTimeFormat(locale, {
        timeZone: 'UTC',
        month: 'short',
        day: 'numeric',
        weekday: 'short',
      }),
    }
  }
  let dates = dateFormatters(language)
  const formatDate = (value: string, width: keyof typeof dates) =>
    dates[width].format(new Date(value.slice(0, 10) + 'T00:00:00Z'))
  const shortDate = (value: string) => formatDate(value, 'short')
  function translateControls() {
    document.documentElement.lang = language === 'zh' ? 'zh-Hans' : 'en'
    document.title = text('pageTitle')
    document.querySelectorAll<HTMLElement>('[data-text]').forEach((node) => {
      node.textContent = text(node.dataset.text as Phrase)
    })
    document.querySelectorAll<HTMLElement>('[data-label]').forEach((node) => {
      node.setAttribute('aria-label', text(node.dataset.label as Phrase))
    })
    document.querySelectorAll<HTMLElement>('[data-title]').forEach((node) => {
      node.title = text(node.dataset.title as Phrase)
    })
  }
  if (requested == null) {
    picker.value = preference
    picker.hidden = false
  }
  translateControls()
  const colors = { walking: '#008268', vehicle: '#3062d6' }
  const pad = (v: number) => String(v).padStart(2, '0')
  const local = (ms: number, trip: RawTrack) => new Date(ms + trip.offset * 1000).toISOString()
  const clock = (ms: number, trip: RawTrack) => local(ms, trip).slice(11, 19)
  const km = (group: Track[]) => (group.reduce((s, t) => s + t.meters, 0) / 1000).toFixed(2)
  const icon = (name: string) => '<svg><use href="#' + name + '"/></svg>'
  function duration(ms: number) {
    const t = Math.floor(ms / 1000)
    return [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60].map(pad).join(':')
  }
  function button(parent: string, text: string, pressed: boolean, click: () => void) {
    const b = document.createElement('button')
    b.textContent = text
    b.setAttribute('aria-pressed', String(pressed))
    b.onclick = click
    $(parent).append(b)
    return b
  }
  const routes = tracks.map((raw, i): Track => {
    const start = raw.parts[0][0][2]
    const end = raw.parts.at(-1)!.at(-1)![2]
    let meters = 0
    const lines = raw.parts.map((part) => {
      const line = part.map(([lat, lon]) => L.latLng(lat, lon))
      for (let j = 1; j < line.length; j++) meters += line[j - 1].distanceTo(line[j])
      return line
    })
    return { ...raw, id: i, start, end, meters, lines, day: local(start, raw).slice(0, 10) }
  })
  const days = [...new Set(routes.map((t) => t.day))]
  const map = L.map('map', {
    zoomControl: false,
    dragging: true,
    touchZoom: true,
    zoomAnimation: !L.Browser.touch,
    doubleClickZoom: !L.Browser.touch,
    zoomSnap: 0.25,
    wheelPxPerZoomLevel: 100,
    minZoom: 2,
    maxZoom: 19,
    preferCanvas: true,
    attributionControl: false,
  })
  const credits = L.control.attribution({ prefix: false }).addTo(map)
  L.control.scale({ imperial: false, maxWidth: 90 }).addTo(map)
  const japan = routes.every((t) => {
    const [lat, lon] = t.parts[0][0]
    return lat >= 20 && lat <= 46 && lon >= 122 && lon <= 154
  })
  const bases: [Phrase, string][] = japan
    ? [
        ['pale', 'pale'],
        ['standard', 'std'],
        ['aerial', 'seamlessphoto'],
        ['noBasemap', ''],
      ]
    : [
        ['standard', 'osm'],
        ['noBasemap', ''],
      ]
  let style = bases[0][1]
  let layer: L.TileLayer | undefined
  const attribution = () =>
    style === 'osm'
      ? '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      : '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">' +
        text('mapSource') +
        '</a>'
  function baseMenu() {
    $('bases').replaceChildren()
    for (const [key, value] of bases) button('bases', text(key), style === value, () => base(value))
  }
  function base(value: string) {
    if (layer) {
      layer.off('tileerror').off('loading').remove()
      layer = undefined
    }
    style = value
    $('warning').hidden = true
    $('bases').hidden = true
    baseMenu()
    if (!style) return
    const osm = style === 'osm'
    const url = osm
      ? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
      : 'https://cyberjapandata.gsi.go.jp/xyz/' +
        style +
        '/{z}/{x}/{y}.' +
        (style === 'seamlessphoto' ? 'jpg' : 'png')
    layer = L.tileLayer(url, {
      attribution: attribution(),
      className: style,
      maxNativeZoom: osm ? 19 : 18,
      maxZoom: 19,
      keepBuffer: 1,
      updateWhenIdle: true,
    })
    layer.on('tileerror', () => {
      $('warning').hidden = false
    })
    layer.on('loading', () => {
      $('warning').hidden = true
    })
    layer.addTo(map)
  }
  $('base').onclick = () => {
    $('bases').hidden = !$('bases').hidden
  }
  $('plus').onclick = () => map.zoomIn()
  $('minus').onclick = () => map.zoomOut()
  $('open').onclick = () => $('sidebar').classList.add('open')
  const closeMenu = () => $('sidebar').classList.remove('open')
  $('close').onclick = closeMenu
  map.on('click', () => {
    $('bases').hidden = true
    closeMenu()
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeMenu()
      $('bases').hidden = true
    }
  })

  let day = '',
    mode = '',
    selected: Track | null = null,
    visible: Track[],
    active: Track[],
    bounds: L.LatLngBounds
  const paths = L.layerGroup().addTo(map)
  // The Android view may attach before its final bounds are known. Leaflet
  // caches the first size, so a plain invalidateSize after fitBounds is too late.
  let manualView = false
  let touching = false
  const container = $('map')
  function fit() {
    const { clientWidth: width, clientHeight: height } = container
    if (!width || !height || !bounds?.isValid()) return
    map.invalidateSize({ animate: false, pan: false })
    const mobile = innerWidth <= 820
    const x = Math.min(1, width / 220)
    const y = Math.min(1, height / 360)
    map.fitBounds(bounds, {
      paddingTopLeft: [x * (mobile ? 32 : 48), y * (mobile ? 110 : 98)],
      paddingBottomRight: [x * (mobile ? 56 : 66), y * (mobile ? 116 : 146)],
      maxZoom: 18,
      animate: false,
    })
  }
  $('overview').onclick = () => {
    manualView = false
    fit()
  }
  // A drag or pinch gives the user control of the camera. The playhead
  // continues to advance, including across gaps, without fighting the gesture.
  map.on('dragstart', () => { manualView = true })
  let anchor: { x: number; y: number } | undefined
  let suppressTap = false
  container.addEventListener('touchstart', (event) => {
    touching = true
    const finger = event.touches[0]
    anchor = { x: finger.clientX, y: finger.clientY }
    suppressTap = event.touches.length > 1
    if (suppressTap) manualView = true
  }, { passive: true })
  container.addEventListener('touchmove', (event) => {
    if (!anchor || event.touches.length !== 1) return
    const finger = event.touches[0]
    if (Math.hypot(finger.clientX - anchor.x, finger.clientY - anchor.y) > 5) {
      suppressTap = true
      manualView = true
    }
  }, { passive: true })
  function endTouch(event: TouchEvent) {
    touching = event.touches.length > 0
    if (!touching) anchor = undefined
  }
  container.addEventListener('touchend', endTouch)
  container.addEventListener('touchcancel', endTouch)
  // Some WebViews synthesize a click after dragging across a route. Selecting
  // that route would fit a single segment, effectively zooming in on release.
  container.addEventListener('click', (event) => {
    if (!suppressTap) return
    suppressTap = false
    event.preventDefault()
    event.stopImmediatePropagation()
  }, true)
  function choose(t: Track) {
    selected = selected === t ? null : t
    closeMenu()
    refresh()
    if (selected) $('row' + t.id).scrollIntoView({ block: 'nearest' })
  }
  function draw(reframe: boolean) {
    paths.clearLayers()
    if (reframe) {
      manualView = false
      bounds = L.latLngBounds([])
      for (const t of active) for (const line of t.lines) for (const p of line) bounds.extend(p)
      fit()
    }
    // 先画坐车线路，再画步行，防止短距离步行被盖住。
    const ordered = active
      .slice()
      .sort((a, b) => Number(b.mode === 'vehicle') - Number(a.mode === 'vehicle'))
    for (const t of ordered) {
      const color = colors[t.mode]
      const weight = t.mode === 'walking' ? 5.5 : 4.5
      for (const points of t.lines) {
        if (points.length < 2 && t.lines.length > 1) continue
        const single = points.length === 1 || points.every((p) => p.equals(points[0]))
        const line = (style: L.PathOptions) =>
          (single
            ? L.circleMarker(points[0], { radius: 4, ...style })
            : L.polyline(points, { smoothFactor: 0.5, ...style })
          ).addTo(paths)
        line({ color: 'white', opacity: 0.94, weight: weight + 3, interactive: false })
        const path = line({ color, weight, opacity: 0.94, bubblingMouseEvents: false })
        path.bindTooltip(
          text(t.mode) +
            ' · ' +
            shortDate(t.day) +
            ' ' +
            clock(t.start, t).slice(0, 5) +
            ' · ' +
            km([t]) +
            ' km',
          { sticky: true },
        )
        path.on('click', () => choose(t))
      }
    }
    if (active.length === 1) {
      const t = active[0],
        color = colors[t.mode]
      for (const [p, title] of [
        [t.lines[0][0], text('start')],
        [t.lines.at(-1)!.at(-1)!, text('end')],
      ] as const) {
        L.circleMarker(p, { color, radius: 6, weight: 3, fillColor: 'white', fillOpacity: 1 })
          .bindTooltip(title)
          .addTo(paths)
      }
    }
  }
  function refresh(reframe = true) {
    if (reframe) stop()
    const group = routes.filter((t) => !day || t.day === day)
    if (!group.some((t) => t.mode === mode)) mode = ''
    visible = group.filter((t) => !mode || t.mode === mode)
    active = selected ? [selected] : visible
    $('dates').replaceChildren()
    for (const d of ['', ...days]) {
      const b = button('dates', d ? shortDate(d) : text('allDates'), d === day, () => {
        day = d
        selected = null
        refresh()
        $('trips').scrollTop = 0
        closeMenu()
      })
      if (d === day)
        $('dates').scrollLeft = b.offsetLeft - $('dates').clientWidth / 2 + b.offsetWidth / 2
    }
    for (const btn of $('modes').querySelectorAll('button')) {
      const type = btn.dataset.mode as Mode
      const subset = group.filter((t) => t.mode === type)
      btn.querySelector('b')!.textContent = km(subset)
      btn.disabled = !subset.length
      btn.setAttribute('aria-pressed', String(mode === type))
      btn.title = text('modeFilter', { mode: text(type), distance: km(subset) })
      btn.onclick = () => {
        mode = mode === type ? '' : type
        selected = null
        refresh()
        closeMenu()
      }
    }
    const first = group[0],
      last = group.at(-1)!,
      end = local(last.end, last).slice(0, 10)
    const date = (day: string) => formatDate(day, 'medium')
    $('period').textContent = date(first.day) + (first.day === end ? '' : ' — ' + date(end))
    $('total').textContent = km(group)
    $('count').textContent =
      mode || selected
        ? text('selected', { distance: km(active) })
        : text(group.length === 1 ? 'oneGroup' : 'groups', { count: group.length })
    const offset = Math.abs(first.offset)
    $('note').textContent = text('localTime', {
      offset:
        (first.offset >= 0 ? '+' : '−') + pad(Math.floor(offset / 3600)) + ':' + pad((offset / 60) % 60),
    })
    const scroll = $('trips').scrollTop
    $('trips').replaceChildren()
    for (const d of days) {
      const items = visible.filter((t) => t.day === d)
      if (!items.length) continue
      const label = document.createElement('div')
      label.className = 'day'
      label.innerHTML = '<b>' + formatDate(d, 'weekday') + '</b><span>' + km(items) + ' km</span>'
      $('trips').append(label)
      for (const t of items) {
        const b = button('trips', '', selected === t, () => choose(t))
        b.className = 'row'
        b.dataset.mode = t.mode
        b.id = 'row' + t.id
        const next = local(t.end, t).slice(0, 10) !== t.day ? text('nextDay') : ''
        const precision = t.end - t.start < 60000 ? 8 : 5
        b.innerHTML =
          '<span class="icon">' +
          icon(t.mode) +
          '</span><span><b>' +
          text(t.mode) +
          '</b><small>' +
          clock(t.start, t).slice(0, precision) +
          ' – ' +
          next +
          clock(t.end, t).slice(0, precision) +
          '</small></span><span class="length">' +
          km([t]) +
          ' <em>km</em></span>'
        b.title = text(t.parts.length === 1 ? 'oneSegment' : 'segments', {
          number: pad(t.id + 1),
          start: clock(t.start, t),
          end: next + clock(t.end, t),
          count: t.parts.length,
        })
      }
    }
    $('trips').scrollTop = !reframe || selected ? scroll : 0
    draw(reframe)
    if (reframe) initPlayer()
    else {
      if (current) $('row' + current.id).classList.add('current')
      updatePlayerText()
    }
  }
  $('reset').onclick = () => {
    day = ''
    mode = ''
    selected = null
    refresh()
    closeMenu()
  }

  // 进度只累计有记录的时间。跨段时暂停行程时钟，单独用真实时间移动光标。
  const TRANSFER_MS = 500
  const cursor = L.circleMarker([0, 0], {
    weight: 3,
    color: 'white',
    fillOpacity: 1,
    radius: 8,
    interactive: false,
  })
  let edges: Edge[] = [],
    total = 0,
    position = 0,
    frame = 0,
    previous = 0,
    current: Track | null = null,
    edgeIndex = 0,
    transfer: Transfer | null = null
  function initPlayer() {
    cursor.remove()
    edges = []
    total = 0
    current = null
    for (const t of active)
      for (const part of t.parts) {
        let first = true
        for (let i = 1; i < part.length; i++) {
          const a = part[i - 1],
            b = part[i],
            dt = b[2] - a[2]
          if (dt <= 0) continue
          edges.push({ a, b, t, begin: total, dt, first })
          first = false
          total += dt
        }
      }
    $('seek').max = String(total)
    $('toggle').disabled = $('seek').disabled = !total
    $('rate').value = total > 5400000 ? '300×' : total > 900000 ? '60×' : total > 120000 ? '10×' : '1×'
    seek(0, false)
  }
  function edgeAt(ms: number) {
    let lo = 0,
      hi = edges.length
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1
      if (edges[mid].begin <= ms) lo = mid
      else hi = mid
    }
    return lo
  }
  function outside(p: L.LatLng) {
    const xy = map.latLngToContainerPoint(p),
      size = map.getSize()
    return xy.x < 20 || xy.x > size.x - 32 || xy.y < 68 || xy.y > size.y - 104
  }
  function updatePlayerText() {
    if (transfer) {
      const edge = edges[transfer.i]
      $('now').textContent = text('crossingGap', { time: clock(edge.a[2], edge.t) })
      return
    }
    const edge = edges[edgeIndex]
    const t = edge?.t ?? active[0]
    const time = edge ? edge.a[2] + position - edge.begin : t.start
    $('now').textContent = shortDate(local(time, t)) + '  ' + clock(time, t) + ' · ' + text(t.mode)
  }
  function seek(ms: number, move = true, index = edgeAt(ms)) {
    transfer = null
    cursor.setRadius(8)
    position = Math.min(ms, total)
    edgeIndex = index
    const edge = edges[index],
      t = edge ? edge.t : active[0]
    updatePlayerText()
    $('progress').textContent = duration(position) + ' / ' + duration(total)
    $('seek').value = String(position)
    const pct = total ? (100 * position) / total : 0
    $('seek').style.background =
      'linear-gradient(to right,' + colors[t.mode] + ' ' + pct + '%,#dfe6e8 ' + pct + '%)'
    if (!move || !edge) return
    if (t !== current) {
      if (current) $('row' + current.id).classList.remove('current')
      current = t
      const row = $('row' + t.id)
      row.classList.add('current')
      row.scrollIntoView({ block: 'nearest' })
      cursor.setStyle({ fillColor: colors[t.mode] })
    }
    const f = (position - edge.begin) / edge.dt
    const p = L.latLng(edge.a[0] + (edge.b[0] - edge.a[0]) * f, edge.a[1] + (edge.b[1] - edge.a[1]) * f)
    cursor.setLatLng(p).addTo(map).bringToFront()
    if (!touching && !manualView && outside(p)) map.panTo(p, { animate: false })
  }
  function beginTransfer(i: number) {
    const a = edges[i - 1].b,
      b = edges[i].a
    const from = L.latLng(a[0], a[1]),
      to = L.latLng(b[0], b[1])
    const zoom = map.getZoom(),
      start = map.project(from, zoom),
      end = map.project(to, zoom)
    // 大比例尺下，地理距离虽短也可能横跨整个屏幕。
    if (from.distanceTo(to) < 100 && start.distanceTo(end) < 48) return false
    seek(edges[i].begin, true, i - 1)
    const center = map.project(map.getCenter(), zoom)
    transfer = { i, zoom, start, end, center, follow: outside(to), elapsed: 0 }
    updatePlayerText()
    return true
  }
  function advanceTransfer(delta: number) {
    const tr = transfer!
    tr.elapsed += delta
    const f = Math.min(1, tr.elapsed / TRANSFER_MS)
    const eased = f * f * (3 - 2 * f)
    const interpolate = (a: L.Point, b: L.Point) =>
      map.unproject(a.add(b.subtract(a).multiplyBy(eased)), tr.zoom)
    if (tr.follow && !touching && !manualView) map.panTo(interpolate(tr.center, tr.end), { animate: false })
    cursor.setLatLng(interpolate(tr.start, tr.end)).setRadius(8 + 4 * Math.sin(Math.PI * f))
    if (f === 1) seek(position, true, tr.i)
  }
  function stop() {
    cancelAnimationFrame(frame)
    frame = 0
    $('toggle').innerHTML = icon('play')
    $('toggle').setAttribute('aria-label', text('play'))
  }
  function tick(now: number) {
    const delta = Math.max(0, now - previous)
    previous = now
    if (transfer) {
      advanceTransfer(delta)
    } else {
      const next = Math.min(total, position + Math.min(250, delta) * parseInt($('rate').value))
      const last = edgeAt(next)
      // 高倍速下单帧可能跨过多个短段，每次先停在第一个需要过渡的断点。
      for (let i = edgeIndex + 1; i <= last; i++) {
        if (edges[i].first && beginTransfer(i)) break
      }
      if (!transfer) seek(next, true, last)
    }
    if (position >= total) stop()
    else frame = requestAnimationFrame(tick)
  }
  $('toggle').onclick = () => {
    if (frame) return stop()
    if (position >= total) seek(0)
    previous = performance.now()
    $('toggle').innerHTML = icon('pause')
    $('toggle').setAttribute('aria-label', text('pause'))
    frame = requestAnimationFrame(tick)
  }
  $('seek').oninput = () => {
    manualView = false
    seek(Number($('seek').value))
    previous = performance.now()
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop()
  })
  let ready = false
  function updateLanguage(next: typeof language) {
    if (next === language) return
    const oldAttribution = layer?.getAttribution?.()
    language = next
    dates = dateFormatters(next)
    translateControls()
    $('toggle').setAttribute('aria-label', text(frame ? 'pause' : 'play'))
    baseMenu()
    if (layer && oldAttribution) {
      credits.removeAttribution(oldAttribution)
      layer.options.attribution = attribution()
      credits.addAttribution(layer.options.attribution)
    }
    if (ready) refresh(false)
  }
  picker.onchange = () => {
    preference = picker.value
    try {
      localStorage.setItem('journal-map-language', preference)
    } catch {
      /* In-memory choice. */
    }
    updateLanguage(preference === 'system' ? systemLanguage() : fromPrimary(preference))
  }
  window.addEventListener('languagechange', () => {
    if (requested == null && preference === 'system') updateLanguage(systemLanguage())
  })
  window.addEventListener('message', (event) => {
    if (
      parent !== window &&
      event.source === parent &&
      event.origin === location.origin &&
      event.data?.type === 'journal-map-language'
    ) {
      updateLanguage(fromPrimary(event.data.lang))
    }
  })
  const resize = new ResizeObserver(() => {
    if (!container.clientWidth || !container.clientHeight) return
    if (!ready) {
      ready = true
      refresh()
      base(style)
    } else if (manualView || touching || frame) {
      map.invalidateSize({ animate: false })
    } else {
      fit()
    }
  })
  resize.observe(container)
})()
