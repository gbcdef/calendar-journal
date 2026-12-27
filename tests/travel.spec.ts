import { test, expect } from '@playwright/test'
import { journal, sample } from './travel-fixture.ts'
import { pathToFileURL } from 'node:url'
test.use({ locale: 'zh-CN', launchOptions: { executablePath: process.env.CHROMIUM }, serviceWorkers: 'block' })
test('GPX library, playback, mobile controls, downloads and editing', async ({ page }) => {
  const app = await journal()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('https://**/*', (r) => r.abort())
  async function capture(name: string) {
    if (process.env.TRIP_SHOTS)
      await page.screenshot({ path: process.env.TRIP_SHOTS + '/' + name + '.png' })
  }
  try {
    await page.goto(app.base)
    await page.fill('[name=name]', 'admin')
    await page.fill('[name=password]', app.password)
    await page.click('.login .primary')
    await page.locator('nav button:nth-child(4)').click()
    await expect(page.locator('.firstTrip')).toBeVisible()
    await capture('empty')
    await page.getByText('导入 GPX').click()
    await page.fill('[name=title]', '春日散步')
    await page.setInputFiles(
      '.tripDrop input',
      [1, 3].map((i) => ({
        name: '散步' + i + '.gpx',
        mimeType: 'application/gpx+xml',
        buffer: Buffer.from(sample(i)),
      })),
    )
    await page.click('.modal .primary')
    await expect(page.locator('iframe')).toBeVisible()
    const map = page.frameLocator('iframe')
    await expect(map.locator('#total')).toHaveText('0.79')
    await map.locator('#base').click()
    await map.getByText('无底图').click()
    await capture('map')
    await map.getByText('1月1日', { exact: true }).click()
    await map.locator('#modes [data-mode=walking]').click()
    await expect(map.locator('#trips .row')).toHaveCount(2)
    await map.locator('#trips .row').first().click()
    await expect(map.locator('#seek')).toHaveAttribute('max', '40000')
    await map.locator('#seek').press('ArrowRight')
    const position = await map.locator('#seek').inputValue()
    const frameUrl = await page.locator('iframe').getAttribute('src')
    await page.getByRole('combobox', { name: '语言' }).selectOption('en')
    await expect(map.locator('html')).toHaveAttribute('lang', 'en')
    await expect(map.locator('#base')).toHaveAccessibleName('Change basemap')
    await expect(map.locator('#seek')).toHaveValue(position)
    await expect(page.locator('iframe')).toHaveAttribute('src', frameUrl!)
    await page.getByRole('combobox', { name: 'Language' }).selectOption('system')
    await expect(map.locator('html')).toHaveAttribute('lang', 'zh-Hans')
    await map.locator('#toggle').click()
    await expect(map.locator('#toggle')).toHaveAttribute('aria-label', '暂停')
    await map.locator('#toggle').click()
    await map.locator('#reset').click()
    await map.locator('#rate').selectOption('600×')
    await map.locator('#toggle').click()
    await expect(map.locator('#now')).toContainText('切换轨迹段')
    await map.locator('#toggle').click()
    await page.click('[aria-label=旅行文件]')
    const zip = page.waitForEvent('download')
    await page.locator('.bundle').click()
    expect((await zip).suggestedFilename()).toContain('春日散步')
    const html = page.waitForEvent('download')
    await page.getByText('独立网页', { exact: false }).first().click()
    const file = await html
    expect(file.suggestedFilename()).toBe('index.html')
    const standalone = await page.context().newPage()
    const output = app.dir + '/standalone.html'
    await file.saveAs(output)
    await standalone.route('https://**/*', (r) => r.abort())
    await standalone.goto(pathToFileURL(output).href)
    await expect(standalone.locator('#total')).toHaveText('0.79')
    await standalone.getByRole('combobox', { name: '语言' }).selectOption('en')
    await expect(standalone.locator('#base')).toHaveAccessibleName('Change basemap')
    await expect(standalone.locator('html')).toHaveAttribute('lang', 'en')
    await standalone.close()
    await page.keyboard.press('Escape')
    await page.click('[aria-label=所有旅行]')
    await page.fill('[aria-label=按日期查找]', '2026-01-02')
    await expect(page.locator('.tripCard')).toHaveCount(1)
    await page.fill('[aria-label=搜索旅行名称]', '冬天')
    await expect(page.locator('.tripCard')).toHaveCount(0)
    await page.click('[title=清除筛选]')
    await expect
      .poll(() =>
        page.locator('.tripCard img').evaluate((img) => (img as HTMLImageElement).naturalWidth),
      )
      .toBeGreaterThan(0)
    await capture('list')
    await page.setViewportSize({ width: 390, height: 844 })
    await capture('mobile')
    await page.getByText('查看地图').click()
    await page.reload()
    await map.locator('#open').click()
    await expect(map.locator('#trips .row')).toHaveCount(6)
    await map.locator('#trips .row').first().click()
    await map.locator('#base').click()
    await map.getByText('无底图').click()
    await expect(map.locator('#bases')).toBeHidden()
    await expect(map.locator('.leaflet-tile')).toHaveCount(0)
    await capture('mobilemap')
    await page.click('[aria-label=编辑旅行]')
    await page.fill('[name=title]', '改名旅行')
    await page.getByText('移除', { exact: true }).first().click()
    await page.getByText('撤销移除').click()
    await page.getByText('移除', { exact: true }).last().click()
    await page.click('.modal .primary')
    await expect(page.locator('.travel>header')).toContainText('改名旅行')
    await expect(map.locator('#dates button')).toHaveCount(2)
    await page.click('.toggle')
    await page.getByText('媒体库').click()
    await expect(page.locator('iframe')).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    app.close()
  }
})

test('non-Japanese maps load OSM tiles with the journal origin and keep the frame isolated', async ({
  page,
}) => {
  const app = await journal()
  try {
    const tiles: { referer?: string; cookie?: string }[] = []
    await page.route('https://tile.openstreetmap.org/**', async (route) => {
      const headers = await route.request().allHeaders()
      tiles.push({ referer: headers.referer, cookie: headers.cookie })
      await route.fulfill({
        contentType: 'image/png',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
          'base64',
        ),
      })
    })
    await page.goto(app.base + '/#/trips')
    await page.fill('[name=name]', 'admin')
    await page.fill('[name=password]', app.password)
    await page.click('.login .primary')
    await page.getByText('导入 GPX').click()
    await page.setInputFiles('.tripDrop input', {
      name: 'sample.gpx',
      mimeType: 'application/gpx+xml',
      buffer: Buffer.from(sample(1).replaceAll('lat="35"', 'lat="48"')),
    })
    await page.click('.modal .primary')
    const frame = page.frameLocator('iframe')
    await expect(frame.locator('.leaflet-tile-loaded').first()).toBeVisible()
    expect(tiles.length).toBeGreaterThan(0)
    for (const tile of tiles) expect(tile).toEqual({ referer: app.base + '/', cookie: undefined })
    expect(await frame.locator('body').evaluate(() => window.origin)).toBe('null')
    await expect(frame.locator('.leaflet-control-attribution')).toContainText('OpenStreetMap')
    await frame.locator('#base').click()
    await frame.getByText('无底图', { exact: true }).click()
    await expect(frame.locator('.leaflet-tile')).toHaveCount(0)
  } finally {
    app.close()
  }
})
