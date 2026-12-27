import { test, expect } from '@playwright/test'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import sharp from 'sharp'
import { journal } from './travel-fixture.ts'
test.use({ locale: 'zh-CN', launchOptions: { executablePath: process.env.CHROMIUM } })

test('a missing calendar module keeps the mobile menu and desktop list usable', async ({ browser }) => {
  const app = await journal()
  const context = await browser.newContext({
    locale: 'zh-CN',
    serviceWorkers: 'block',
    viewport: { width: 390, height: 844 },
  })
  try {
    const page = await context.newPage()
    const calendarModule = '**/assets/Calendar-*.js'
    await page.route(calendarModule, (route) => route.abort())
    await page.goto(app.base)
    await page.fill('[name=name]', 'admin')
    await page.fill('[name=password]', app.password)
    await page.click('.login .primary')
    await page.click('.timeline .toggle')
    const retry = page.getByRole('button', { name: '日历未能加载，刷新页面重试' })
    await expect(retry).toBeVisible()
    await page.getByRole('button', { name: '日历', exact: true }).click()
    await expect(retry).toBeVisible()
    await page.setViewportSize({ width: 1365, height: 900 })
    await page.reload()
    await expect(retry).toBeVisible()
    await expect(page.locator('.timeline header')).toContainText('全部日记')
    await page.unroute(calendarModule)
    await retry.click()
    await expect(page.locator('.mini .rdp-root')).toBeVisible()
  } finally {
    await context.close()
    app.close()
  }
})
test('write, find, open by date, import and manage users in a fresh database', async ({ page }) => {
  const dir = mkdtempSync(join(tmpdir(), 'cj-ui-'))
  const env = {
    ...process.env,
    DATA_DIR: dir,
    PORT: String(30000 + Math.floor(Math.random() * 10000)),
    HOST: '127.0.0.1',
  }
  const base = 'http://127.0.0.1:' + env.PORT
  const password = execFileSync(process.execPath, ['server/cli.ts', 'init'], {
    env,
    encoding: 'utf8',
  }).trim()
  const server = spawn(process.execPath, ['server/main.ts'], { env, stdio: 'inherit' })
  try {
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(base + '/health')).ok) break
      } catch {}
      await delay(100)
    }
    await page.goto(base)
    await page.fill('[name=name]', 'admin')
    await page.fill('[name=password]', password)
    await page.click('.login .primary')
    await page.click('[title=新建日记本]')
    await page.fill('[name=name]', '旅行')
    await page.click('.modal button.primary')
    await page.click('.compose')
    await expect(page).toHaveURL(/#\/new$/)
    await expect(page.locator('[role=dialog]')).toHaveCount(0)
    await page.locator('.cm-content').fill('# 海边\n\n今天 **晴朗**')
    const image = await sharp({ create: { width: 300, height: 200, channels: 3, background: 'blue' } })
      .png()
      .toBuffer()
    await page.setInputFiles(
      '.pick input',
      Array.from({ length: 5 }, (_, i) => ({ name: i + '.png', mimeType: 'image/png', buffer: image })),
    )
    await page.click('.format .end')
    await expect(page.locator('.preview strong')).toHaveText('晴朗')
    await page.click('.writer button.primary')
    await expect(page.locator('article .prose strong')).toHaveText('晴朗')
    await expect(page.locator('article img')).toHaveCount(5)
    await page.click('[title=编辑日记]')
    await expect(page.locator('.cm-content')).not.toContainText('dayone-moment')
    await page.locator('.cm-content').fill('新的内容')
    await page.click('.reader .writer button.primary')
    await expect(page.locator('.prose')).toContainText('新的内容')
    await page.click('[title=星标]')
    await expect(page.locator('.row .gold')).toHaveCount(1)
    await page.fill('.search input', '没有')
    await expect(page.locator('.row')).toHaveCount(0)
    await page.fill('.search input', '新的')
    await expect(page.locator('.row')).toHaveCount(1)
    await page.click('nav button:nth-child(2)')
    await page.click('.calendar .logged button')
    await expect(page.locator('article img')).toHaveCount(5)
    await page.click('.account')
    const download = page.waitForEvent('download')
    await page.click('.export')
    const file = await (await download).path()
    await page.click('.people .spread button')
    await page.fill('[name=name]', 'newuser')
    await page.fill('[name=password]', 'test-password')
    await page.fill('[name=confirm]', 'test-password')
    await page.click('.modal .primary')
    await expect(page.locator('.people')).toContainText('newuser')
    await page.click('[title=关闭]')
    await page.click('aside .import')
    await page.setInputFiles('.drop input', file)
    await expect(page.locator('.modal')).toContainText('跳过重复 1 篇')
    await page.click('.modal .primary')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.click('.row')
    await expect(page.locator('article')).toBeVisible()
    await page.click('.mobileBack')
    await page.click('.toggle')
    await page.click('aside nav button:nth-child(3)')
    await expect(page.locator('.library img')).toHaveCount(5)
    await page.click('.toggle')
    await page.click('.account')
    await page.getByText('退出登录').click()
    await expect(page.locator('.login')).toBeVisible()
    await page.reload()
    await expect(page.locator('.login')).toBeVisible()
  } finally {
    server.kill()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('mobile cold launch, continuous calendar, safe navigation and private PWA cache', async ({
  page,
  context,
}) => {
  const dir = mkdtempSync(join(tmpdir(), 'cj-mobile-'))
  const env = {
    ...process.env,
    DATA_DIR: dir,
    PORT: String(30000 + Math.floor(Math.random() * 10000)),
    HOST: '127.0.0.1',
  }
  const base = 'http://127.0.0.1:' + env.PORT
  const password = execFileSync(process.execPath, ['server/cli.ts', 'init'], {
    env,
    encoding: 'utf8',
  }).trim()
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
 import {createBook,insert,transaction,db} from './server/model.ts'
 const book=createBook(1,'旅行日记')
 transaction(()=>{
 for(let i=0;i<1800;i++){
 const creationDate=new Date(Date.UTC(2026,10,28-i*3,1,30)).toISOString()
 insert(1,book,{uuid:'id'+i,creationDate,timeZone:'Asia/Shanghai',text:'海边散步 '+i},[])
 }
 })
 db.close()`,
    ],
    { env },
  )
  const server = spawn(process.execPath, ['server/main.ts'], { env, stdio: 'inherit' })
  try {
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(base + '/health')).ok) break
      } catch {}
      await delay(100)
    }
    await page.setViewportSize({ width: 390, height: 844 })
    const requests: string[] = []
    page.on('request', (r) => requests.push(new URL(r.url()).pathname))
    await page.goto(base)
    await page.fill('[name=name]', 'admin')
    await page.fill('[name=password]', password)
    await page.click('.login .primary')
    await expect(page.locator('.row').first()).toContainText('海边散步 0')
    expect(await page.locator('.row').count()).toBeLessThan(20)
    expect(
      requests.some((s) => s.includes('/entries/') || s.endsWith('/state') || s.includes('/Editor-')),
    ).toBe(false)
    await page.locator('.timeline .scroll').evaluate((el) => el.scrollBy(0, 2520))
    await expect(page.locator('.row').first()).not.toContainText('海边散步 0')
    await page.locator('.row').nth(5).click()
    await page.click('[title=编辑日记]')
    await page.locator('.cm-content').fill('未保存')
    await page.goBack()
    await expect(page.locator('.discard')).toBeVisible()
    await page.click('.discard .danger')
    await page.click('.mobileBack')
    await page.click('.toggle')
    await page.click('aside nav button:nth-child(2)')
    const months = page.locator('.months')
    await expect(months.locator('section').first()).toBeAttached()
    const original = await months.evaluate((el) => el.scrollTop)
    await months.evaluate((el) => el.scrollBy(0, -2300))
    await expect.poll(() => months.evaluate((el) => el.scrollTop)).toBeLessThan(original - 2000)
    expect(await months.locator('section').count()).toBeLessThan(9)
    await page.selectOption('[aria-label=年份]', '2016')
    await page.selectOption('[aria-label=月份]', '1')
    const feb = page.locator('[data-month="2016-02"]')
    await expect(feb).toBeInViewport()
    const after = await months.evaluate((el) => el.scrollTop)
    await feb.locator('.logged button').first().click()
    await page.click('.mobileBack')
    await page.click('.return')
    await expect(feb).toBeInViewport()
    await expect.poll(() => months.evaluate((el) => el.scrollTop)).toBeCloseTo(after, 0)
    await page.setViewportSize({ width: 1300, height: 820 })
    await expect(page.locator('.calendar [aria-label=年份]')).toHaveValue('2016')
    await expect(feb).toBeInViewport()
    await page.click('.compose')
    await expect(page.locator('.composePage .writer')).toBeVisible()
    await expect(page.locator('[role=dialog]')).toHaveCount(0)
    await page.click('.writer [title=返回]')
    await expect(feb).toBeInViewport()
    const cache = await page.evaluate(async () => {
      await navigator.serviceWorker.ready
      const paths = await Promise.all(
        (await caches.keys()).map(async (name) =>
          (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname),
        ),
      )
      return paths.flat()
    })
    expect(cache).toContain('/index.html')
    expect(cache.some((s) => s.startsWith('/assets/Calendar-') && s.endsWith('.js'))).toBe(true)
    expect(cache.some((s) => s.startsWith('/api/'))).toBe(false)
    await context.setOffline(true)
    await page.reload()
    await expect(page.getByText('重新连接')).toBeVisible()
    await context.setOffline(false)
  } finally {
    server.kill()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('mobile inline images, grouped preview, move, paste, remove and reopen', async ({ page }) => {
  const dir = mkdtempSync(join(tmpdir(), 'cj-positions-'))
  const env = {
    ...process.env,
    DATA_DIR: dir,
    PORT: String(30000 + Math.floor(Math.random() * 10000)),
    HOST: '127.0.0.1',
  }
  const base = 'http://127.0.0.1:' + env.PORT
  const password = execFileSync(process.execPath, ['server/cli.ts', 'init'], {
    env,
    encoding: 'utf8',
  }).trim()
  const server = spawn(process.execPath, ['server/main.ts'], { env, stdio: 'inherit' })
  try {
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(base + '/health')).ok) break
      } catch {}
      await delay(100)
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(base)
    await page.fill('[name=name]', 'admin')
    await page.fill('[name=password]', password)
    await page.click('.login .primary')
    await page.click('.toggle')
    await page.click('[title=新建日记本]')
    await page.fill('[name=name]', '旅行')
    await page.click('.modal button.primary')
    await page.click('.brand button')
    await page.click('.compose')
    const editor = page.locator('.cm-content')
    await editor.focus()
    await page.keyboard.insertText('第一段文字')
    await page.keyboard.press('Enter')
    await page.keyboard.insertText('第二段文字')
    await page.keyboard.press('Home')
    const image = await sharp({
      create: { width: 300, height: 200, channels: 3, background: '#2288bb' },
    })
      .png()
      .toBuffer()
    await page.setInputFiles('.pick input', [
      { name: 'a.png', mimeType: 'image/png', buffer: image },
      { name: 'b.png', mimeType: 'image/png', buffer: image },
    ])
    await expect(editor.locator('.inlineAsset img')).toHaveCount(2)
    await expect(editor).not.toContainText('dayone-moment')
    await page.click('.format .end')
    const structure = async (selector: string) =>
      page
        .locator(selector + ' .story > div')
        .evaluateAll((nodes) =>
          nodes.map((n) =>
            n.classList.contains('media')
              ? 'media:' + n.querySelectorAll('img').length
              : n.textContent?.trim(),
          ),
        )
    await expect.poll(() => structure('.preview')).toEqual(['第一段文字', 'media:2', '第二段文字'])
    await page.click('.writer button.primary')
    await expect.poll(() => structure('article')).toEqual(['第一段文字', 'media:2', '第二段文字'])
    await page.click('[title=编辑日记]')
    await editor.locator('[title=移动照片]').last().click()
    await editor.locator('.cm-line').filter({ hasText: '第二段文字' }).click()
    await page.keyboard.press('End')
    await page.click('.moveBar .primary')
    await page.click('.format .end')
    await expect
      .poll(() => structure('.preview'))
      .toEqual(['第一段文字', 'media:1', '第二段文字', 'media:1'])
    await page.click('.format .end')
    await editor.locator('.cm-line').filter({ hasText: '第一段文字' }).click()
    await page.keyboard.press('Home')
    await editor.evaluate((el, data) => {
      const dt = new DataTransfer()
      dt.items.add(new File([new Uint8Array(data)], 'pasted.png', { type: 'image/png' }))
      el.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }),
      )
    }, Array.from(image))
    await expect(editor.locator('.inlineAsset img')).toHaveCount(3)
    await editor.locator('[title=移除照片]').first().click()
    await expect(editor.locator('.inlineAsset img')).toHaveCount(2)
    await page.click('.writer button.primary')
    await expect
      .poll(() => structure('article'))
      .toEqual(['第一段文字', 'media:1', '第二段文字', 'media:1'])
    await page.reload()
    await page.click('.row')
    await expect
      .poll(() => structure('article'))
      .toEqual(['第一段文字', 'media:1', '第二段文字', 'media:1'])
    await page.setViewportSize({ width: 1280, height: 880 })
    await page.click('[title=编辑日记]')
    const first = editor.locator('.cm-line').filter({ hasText: '第一段文字' })
    await editor
      .locator('.inlineAsset')
      .last()
      .dragTo(first, { targetPosition: { x: 2, y: 12 } })
    await page.click('.format .end')
    await expect
      .poll(() => structure('.preview'))
      .toEqual(['media:1', '第一段文字', 'media:1', '第二段文字'])
  } finally {
    server.kill()
    rmSync(dir, { recursive: true, force: true })
  }
})

test.describe('phone', () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    permissions: ['geolocation'],
    geolocation: { latitude: 39.91, longitude: 116.41 },
  })
  test('current address, first photo EXIF, combined photo details and long press drag', async ({
    page,
    context,
  }) => {
    const dir = mkdtempSync(join(tmpdir(), 'cj-positions-'))
    const env = {
      ...process.env,
      DATA_DIR: dir,
      PORT: String(30000 + Math.floor(Math.random() * 10000)),
      HOST: '127.0.0.1',
    }
    const base = 'http://127.0.0.1:' + env.PORT
    const password = execFileSync(process.execPath, ['server/cli.ts', 'init'], {
      env,
      encoding: 'utf8',
    }).trim()
    const server = spawn(process.execPath, ['server/main.ts'], { env, stdio: 'inherit' })
    try {
      for (let i = 0; i < 60; i++) {
        try {
          if ((await fetch(base + '/health')).ok) break
        } catch {}
        await delay(100)
      }
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto(base)
      await page.fill('[name=name]', 'admin')
      await page.fill('[name=password]', password)
      await page.click('.login .primary')
      await page.click('.toggle')
      await page.click('[title=新建日记本]')
      await page.fill('[name=name]', '旅行')
      await page.click('.modal button.primary')
      await page.click('.brand button')
      await page.click('.compose')
      const editor = page.locator('.cm-content')
      const here = page.locator('.placeField')
      await expect(here).toContainText('北京市')
      await editor.fill('文字日记')
      await page.click('.writer header .primary')
      await expect(page.locator('article .context')).toContainText('北京市')
      // Revoking location permission must invalidate even a recent browser fix.
      const cdp = await context.newCDPSession(page)
      await context.clearPermissions()
      await cdp.send('Browser.setPermission', {
        permission: { name: 'geolocation' },
        setting: 'denied',
        origin: base,
        browserContextId: (await cdp.send('Target.getTargetInfo')).targetInfo.browserContextId,
      })
      await page.click('.mobileBack')
      await page.click('.compose')
      await expect(here).toContainText('定位权限未开启')
      await page.click('.writer [title=返回]')
      await page.click('.row')

      await page.click('[title=编辑日记]')
      await editor.fill('第一段\n最后一段')
      await page.keyboard.press('ControlOrMeta+End')
      const date = page.locator('[name=date]')
      const before = await date.inputValue()
      const jpeg = async (name: string, time: string) => ({
        name,
        mimeType: 'image/jpeg',
        buffer: await sharp({ create: { width: 200, height: 130, channels: 3, background: '#28b' } })
          .withExif({
            IFD2: { DateTimeOriginal: time, OffsetTimeOriginal: '+08:00' },
            IFD3: {
              GPSLatitudeRef: 'N',
              GPSLongitudeRef: 'E',
              GPSLatitude: '31/1 14/1 0/1',
              GPSLongitude: '121/1 28/1 0/1',
            },
          })
          .jpeg()
          .toBuffer(),
      })
      const one = await jpeg('a.jpg', '2022:05:04 15:30:15')
      const two = await jpeg('b.jpg', '2020:02:01 10:15:12')
      await page.setInputFiles('.pick input', [one, two])
      await expect(page.locator('.photoOption')).toHaveCount(1)
      await expect(page.locator('.photoOptions')).toContainText('2022年5月4日 15:30:15')
      await expect(page.locator('.photoOptions')).toContainText('上海市')
      await expect(date).toHaveValue(before)
      await expect(here).toContainText('北京市')
      await page.getByRole('button', { name: '采用照片信息' }).click()
      await expect(page.locator('.photoOption')).toHaveCount(0)
      await expect(date).toHaveValue('2022-05-04T15:30:15')
      await expect(here).toContainText('上海市')
      await page.click('[aria-label=选择附近地点]')
      await page.fill('[aria-label=自定义地点]', '测试商场')
      await page.click('.customPlace button')
      await expect(here).toContainText('测试商场')
      const touch = (
        type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel',
        x?: number,
        y?: number,
      ) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: x !== undefined && y !== undefined ? [{ x, y, id: 0 }] : [],
        })
      const image = editor.locator('.inlineAsset img').last()
      async function press() {
        await image.scrollIntoViewIfNeeded()
        const b = (await image.boundingBox())!
        await touch('touchStart', b.x + 45, b.y + 30)
        await expect(page.locator('.touchGhost')).toBeVisible({ timeout: 1600 })
      }
      await press()
      const start = (await editor.locator('.cm-line').first().boundingBox())!
      await touch('touchMove', start.x + 1, start.y + 14)
      await expect(page.locator('.touchGuide')).toBeVisible()
      await touch('touchEnd')
      await expect(editor.locator('.cm-line').first().locator('.inlineAsset img')).toHaveCount(1)
      await expect(page.locator('.touchGhost')).toHaveCount(0)
      await expect(editor.locator('.inlineAsset img')).toHaveCount(2)
      await page.click('.writer header .primary')
      await expect(page.locator('article .context')).toContainText('测试商场')
      await expect(page.locator('article .dateLine')).toContainText('2022年5月4日')
      await expect(page.locator('article .story > div').first().locator('img')).toHaveCount(1)
      await page.click('[title=编辑日记]')
      await expect(page.locator('.photoOption')).toHaveCount(0)
      await page.setInputFiles('.pick input', [one, two])
      await expect(page.locator('.photoOption')).toHaveCount(1)
      await page.getByRole('button', { name: '保留原值' }).click()
      await expect(date).toHaveValue('2022-05-04T15:30:15')
      await expect(here).toContainText('测试商场')
      // A new batch must replace even an already handled suggestion. Its GPS differs too.
      const third = {
        name: 'third.jpg',
        mimeType: 'image/jpeg',
        buffer: await sharp({ create: { width: 60, height: 60, channels: 3, background: 'orange' } })
          .withExif({
            IFD2: { DateTimeOriginal: '2024:11:23 11:11:15' },
            IFD3: {
              GPSLatitudeRef: 'N',
              GPSLongitudeRef: 'E',
              GPSLatitude: '39/1 54/1 36/1',
              GPSLongitude: '116/1 24/1 36/1',
            },
          })
          .jpeg()
          .toBuffer(),
      }
      await page.setInputFiles('.pick input', [third, one])
      await expect(page.locator('.photoOptions')).toContainText('2024年11月23日 11:11:15')
      await expect(page.locator('.photoOptions')).toContainText('北京市')
      await expect(here).toContainText('测试商场')
      await page.getByRole('button', { name: '采用照片信息' }).click()
      await expect(here).toContainText('北京市')
      await expect(date).toHaveValue('2024-11-23T11:11:15')
      const timeOnly = {
        ...one,
        buffer: await sharp(one.buffer)
          .withExif({ IFD2: { DateTimeOriginal: '2023:01:02 03:04:05' } })
          .jpeg()
          .toBuffer(),
      }
      await page.setInputFiles('.pick input', timeOnly)
      await expect(page.locator('.photoOptions')).toContainText('未读到拍摄位置')
      await page.getByRole('button', { name: '采用照片信息' }).click()
      await expect(date).toHaveValue('2023-01-02T03:04:05')
      await expect(here).toContainText('北京市')
      const gpsOnly = {
        ...one,
        buffer: await sharp(one.buffer)
          .withExif({
            IFD3: {
              GPSLatitudeRef: 'N',
              GPSLongitudeRef: 'E',
              GPSLatitude: '31/1 14/1 0/1',
              GPSLongitude: '121/1 28/1 0/1',
            },
          })
          .jpeg()
          .toBuffer(),
      }
      await page.setInputFiles('.pick input', gpsOnly)
      await expect(page.locator('.photoOptions')).toContainText('未读到拍摄时间')
      await page.getByRole('button', { name: '采用照片信息' }).click()
      await expect(date).toHaveValue('2023-01-02T03:04:05')
      await expect(here).toContainText('上海市')
      const untagged = {
        name: 'untagged.jpg',
        mimeType: 'image/jpeg',
        buffer: await sharp(one.buffer).jpeg().toBuffer(),
      }
      await page.setInputFiles('.pick input', [untagged, one])
      await expect(page.locator('.photoOption')).toHaveCount(0)
      await page.click('[aria-label=选择附近地点]')
      await expect(page.locator('.placeList')).toContainText('测试商场')
      await expect(page.locator('.photoOption')).toHaveCount(0)
      await page.locator('.placeList button', { hasText: '测试商场' }).click()
      await expect(page.locator('.nearby')).toHaveCount(0)
      await expect(here).toContainText('测试商场')
      await page.click('[title=清除位置]')
      await expect(here).toContainText('未设置位置')
      await editor.focus()
      await page.keyboard.press('ControlOrMeta+End')
      await page.keyboard.insertText('\n' + '长文\n'.repeat(100))
      await page.setInputFiles('.pick input', one)
      await press()
      const scroll = page.locator('.cm-scroller')
      const bounds = (await scroll.boundingBox())!
      const original = await scroll.evaluate((el) => el.scrollTop)
      await touch('touchMove', bounds.x + 10, bounds.y + 5)
      await expect.poll(() => scroll.evaluate((el) => el.scrollTop)).toBeLessThan(original - 1550)
      await touch('touchCancel')
      await expect(page.locator('.touchGhost')).toHaveCount(0)
      await expect(page.locator('.touchGuide')).toHaveCount(0)
      await scroll.evaluate((el) => (el.scrollTop = el.scrollHeight))
      await expect(image).toBeInViewport()
      const box = (await image.boundingBox())!
      const swipeStart = await scroll.evaluate((el) => el.scrollTop)
      await touch('touchStart', box.x + 40, box.y + 10)
      await touch('touchMove', box.x + 40, box.y + 90)
      await delay(180)
      await touch('touchEnd')
      await expect.poll(() => scroll.evaluate((el) => el.scrollTop)).toBeLessThan(swipeStart - 10)
      await expect(page.locator('.touchGhost')).toHaveCount(0)
      await scroll.evaluate((el) => (el.scrollTop = el.scrollHeight))
      await expect(image).toBeInViewport()
      const id = await image.evaluate((el) => el.parentElement?.dataset.asset)
      await press()
      await touch('touchMove', bounds.x + 10, bounds.y + 5)
      await expect.poll(() => scroll.evaluate((el) => el.scrollTop)).toBeLessThan(original - 1550)
      await touch('touchMove', bounds.x + 10, bounds.y + bounds.height / 2)
      await touch('touchEnd')
      await expect(page.locator('.touchGhost')).toHaveCount(0)
      await expect(editor.locator('[data-asset="' + id + '"]')).toBeInViewport()
      await expect.poll(() => scroll.evaluate((el) => el.scrollTop)).toBeLessThan(original - 900)
    } finally {
      server.kill()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
