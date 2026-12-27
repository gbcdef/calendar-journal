import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'

test.use({
  launchOptions: { executablePath: process.env.CHROMIUM },
  viewport: { width: 390, height: 740 },
  hasTouch: true,
  isMobile: true,
})

test('delayed layout, playback drag, pinch and recenter', async ({ page }) => {
  const tracks = [{ mode: 'walking', offset: 0, parts: [[[35, 139, 1000], [35.02, 139.02, 181000]]] }]
  const html = readFileSync('gpx/map/generated.html', 'utf8')
    .replace('{{tracks}}', JSON.stringify(tracks))
    .replace('</head>', '<style id="pending">#map{width:0;height:0}</style></head>')
    .replace('L.control.attribution', 'window.testMap=map; L.control.attribution')
  await page.route('https://**/*', r => r.abort())
  await page.setContent(html)
  await page.evaluate(() => document.querySelector('#pending')!.remove())
  await expect(page.locator('#dates button').first()).toBeVisible()
  const state = () => page.evaluate(() => {
    const map = (window as Window & {testMap?: L.Map}).testMap!
    const a = map.latLngToContainerPoint([35,139])
    const b = map.latLngToContainerPoint([35.02,139.02])
    return {zoom:map.getZoom(), x:a.x,y:a.y, endX:b.x,endY:b.y}
  })
  const initial = await state()
  expect(initial.x).toBeGreaterThan(25)
  expect(initial.y).toBeLessThan(640)
  expect(initial.endX).toBeLessThan(350)
  expect(initial.endY).toBeGreaterThan(90)
  await page.locator('#rate').selectOption('1×')
  await page.locator('#toggle').tap()
  const cdp = await page.context().newCDPSession(page)
  const touch = (type:'touchStart'|'touchMove'|'touchEnd', ...points: number[][]) =>
    cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(([x,y],id)=>({x,y,id}))})
  // Drag the current playhead out of view. The tick must not undo the pan.
  await touch('touchStart',[220,320])
  for(let x=210;x>=95;x-=5) await touch('touchMove',[x,320])
  await touch('touchEnd')
  await expect.poll(async () => (await state()).x).toBeLessThan(0)
  await expect.poll(async () => Number(await page.locator('#seek').inputValue())).toBeGreaterThan(1000)
  const dragged = await state()
  expect(dragged.x).toBeLessThan(0)
  expect(dragged.zoom).toBe(initial.zoom)
  await touch('touchStart',[150,310],[240,310])
  for(let d=5;d<=55;d+=5) await touch('touchMove',[150-d,310],[240+d,310])
  await touch('touchEnd')
  await expect.poll(async () => (await state()).zoom).toBeGreaterThan(initial.zoom)
  await page.locator('#overview').tap()
  await expect.poll(state).toEqual(initial)
})
