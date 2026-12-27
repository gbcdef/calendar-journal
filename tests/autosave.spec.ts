import { test, expect, type Page } from '@playwright/test'
import { journal } from './travel-fixture.ts'
import sharp from 'sharp'
test.use({ locale: 'zh-CN', launchOptions: { executablePath: process.env.CHROMIUM } })
async function start(page: Page, app: Awaited<ReturnType<typeof journal>>) {
  await page.goto(app.base)
  await page.fill('[name=name]', 'admin')
  await page.fill('[name=password]', app.password)
  await page.locator('.login .primary').click()
  await page.click('[title=新建日记本]')
  await page.fill('.modal [name=name]', '自动保存')
  await page.click('.modal .primary')
  await page.click('.compose')
}
test('discard blank drafts and delete an autosaved entry even after a lost response', async ({
  page,
  context,
}) => {
  const app = await journal()
  try {
    await start(page, app)
    await context.setOffline(true)
    await page.fill('[name=tags]', '空白草稿')
    await expect(page.locator('.saveStatus')).toContainText('本机')
    const trash = page.getByRole('button', { name: '删除日记' })
    page.once('dialog', (dialog) => dialog.dismiss())
    await trash.click()
    await expect(page.locator('[name=tags]')).toHaveValue('空白草稿')
    page.once('dialog', (dialog) => dialog.accept())
    await trash.click()
    await expect(page.locator('.writer')).toHaveCount(0)
    await context.setOffline(false)
    await page.click('.compose')
    await expect(page.locator('[name=tags]')).toHaveValue('')
    await page.route('**/api/calendar-journal/entries', async (route) => {
      await route.fetch()
      await route.abort()
    })
    await page.locator('.cm-content').fill('等待回执')
    await expect(page.locator('.saveStatus')).toContainText('已存本机')
    page.once('dialog', (dialog) => dialog.accept())
    await trash.click()
    await expect(page.locator('.writer')).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('button', { name: '全部日记 0' })).toBeVisible()
    const state = await (await page.request.get(app.base + '/api/calendar-journal/state')).json()
    expect(state.entries).toHaveLength(0)
    await page.unroute('**/api/calendar-journal/entries')
    await page.click('.compose')
    await page.locator('.cm-content').fill('待清空')
    await expect(page.locator('.saveStatus')).toHaveText('已保存')
    await page.locator('.cm-content').fill('')
    await expect(page.locator('.saveStatus')).toHaveText('已保存')
    await page.getByRole('button', { name: '返回', exact: true }).click()
    await expect(page.locator('article')).toBeVisible()
    page.once('dialog', (dialog) => dialog.accept())
    await trash.click()
    await page.reload()
    await expect(page.getByRole('button', { name: '全部日记 0' })).toBeVisible()
    await page.getByRole('button', { name: '垃圾箱', exact: true }).click()
    await expect(page.locator('.trashRow')).toHaveCount(3)
    await page.locator('.trashRow').last().getByRole('button', { name: /空白日记/ }).click()
    await expect(page.getByRole('dialog').locator('article')).toContainText('空白草稿')
    await expect(page.locator('.writer')).toHaveCount(0)
    await page.getByRole('button', { name: '返回垃圾箱' }).click()
    // Restore the local blank draft, including its tags.
    await page.locator('.trashRow').last().getByRole('button', { name: '恢复' }).click()
    await expect(page.locator('[name=tags]')).toHaveValue('空白草稿')
    page.once('dialog', (dialog) => dialog.accept())
    await trash.click()
    await page.getByRole('button', { name: '垃圾箱', exact: true }).click()
    const remoteRow = page.locator('.trashRow').filter({ hasText: '等待回执' })
    page.once('dialog', (dialog) => dialog.accept())
    await remoteRow.getByRole('button', { name: '永久删除' }).click()
    await expect(remoteRow).toHaveCount(0)
  } finally {
    await context.setOffline(false)
    app.close()
  }
})

test('offline edits and a photo survive a reload and sync into one entry', async ({ page, context }) => {
  const app = await journal()
  try {
    await start(page, app)
    await page.locator('.cm-content').fill('在线记录')
    await expect(page.locator('.saveStatus')).toHaveText('已保存')
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
    })
    await context.setOffline(true)
    await page.locator('.cm-content').fill('离线记录')
    await page.fill('[name=tags]', '离线标签')
    const picture = await sharp({ create: { width: 15, height: 12, channels: 3, background: 'blue' } })
      .png()
      .toBuffer()
    await page.setInputFiles('.pick input', {
      name: 'sample.png',
      mimeType: 'image/png',
      buffer: picture,
    })
    await expect(page.locator('.saveStatus')).toContainText('已存本机')
    await page.reload()
    await expect(page.locator('.cm-content')).toContainText('离线记录')
    await expect(page.locator('.inlineAsset img')).toHaveCount(1)
    await expect(page.locator('[name=tags]')).toHaveValue('离线标签')
    await page.fill('[name=tags]', '离线恢复后继续编辑')
    await context.setOffline(false)
    await expect(page.locator('.saveStatus')).toHaveText('已保存')
    const notes = await (await page.request.get(app.base + '/api/calendar-journal/state')).json()
    expect(notes.entries).toHaveLength(1)
    expect(notes.entries[0].text).toContain('离线记录')
    expect(notes.entries[0].tags).toEqual(['离线恢复后继续编辑'])
    expect(notes.entries[0].media).toHaveLength(1)
    expect(await (await page.request.get(app.base + notes.entries[0].media[0].src)).body()).toEqual(
      picture,
    )
  } finally {
    await context.setOffline(false)
    app.close()
  }
})

test('a deleted offline draft opens its local attachment without reactivating the draft', async ({
  page,
  context,
}) => {
  const app = await journal()
  try {
    await start(page, app)
    await context.setOffline(true)
    await page.locator('.cm-content').fill('本机垃圾箱样本')
    const photo = await sharp({ create: { width: 18, height: 12, channels: 3, background: 'green' } })
      .png()
      .toBuffer()
    await page.setInputFiles('.pick input', {
      name: 'offline.png',
      mimeType: 'image/png',
      buffer: photo,
    })
    await expect(page.locator('.inlineAsset img')).toHaveCount(1)
    await expect(page.locator('.saveStatus')).toContainText('本机')
    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: '删除日记' }).click()
    await page.getByRole('button', { name: '垃圾箱', exact: true }).click()
    const trash = page.getByRole('dialog', { name: '垃圾箱' })
    await trash.getByRole('button', { name: /本机垃圾箱样本/ }).click()
    await expect(trash.locator('article')).toContainText('本机垃圾箱样本')
    const image = trash.getByRole('img', { name: '照片 1' })
    await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(18)
    await page.keyboard.press('ControlOrMeta+s')
    await expect(page.locator('.writer')).toHaveCount(0)
    await context.setOffline(false)
    expect((await (await page.request.get(app.base + '/api/calendar-journal/index')).json()).entries).toEqual([])
  } finally {
    await context.setOffline(false)
    app.close()
  }
})
test('lost create acknowledgement is retried safely and a concurrent edit is preserved', async ({
  page,
}) => {
  const app = await journal()
  try {
    await start(page, app)
    let dropped = false
    await page.route('**/api/calendar-journal/entries', async (route) => {
      if (dropped) return route.continue()
      const response = await route.fetch()
      expect(response.ok()).toBe(true)
      dropped = true
      await route.abort()
    })
    await page.locator('.cm-content').fill('第一版')
    await expect(page.locator('.saveStatus')).toContainText('已存本机')
    await page.locator('.cm-content').fill('第二版')
    await expect(page.locator('.saveStatus')).toHaveText('已保存')
    const state = async () =>
      (await (await page.request.get(app.base + '/api/calendar-journal/state')).json()).entries
    const notes = await state()
    expect(notes).toHaveLength(1)
    expect(notes[0].text).toBe('第二版')
    const patch = await page.request.patch(app.base + '/api/calendar-journal/entries/' + notes[0].id, {
      headers: { 'X-Journal': '1' },
      data: { star: true, rev: notes[0].rev },
    })
    expect(patch.ok()).toBe(true)
    await page.locator('.cm-content').fill('冲突草稿')
    await expect(page.locator('.saveStatus')).toContainText('日记已有更新')
    expect((await state())[0].text).toBe('第二版')
    await page.reload()
    await expect(page.locator('.cm-content')).toContainText('冲突草稿')
    await page.getByRole('button', { name: '另存为新日记' }).click()
    await expect(page.locator('article .prose')).toContainText('冲突草稿')
    const copies = await state()
    expect(copies).toHaveLength(2)
    expect(copies.find((n: { id: number }) => n.id === notes[0].id).text).toBe('第二版')
  } finally {
    app.close()
  }
})

test('recover GPS from a matching embedded exposure, including an already saved photo', async ({
  page,
}) => {
  const app = await journal()
  try {
    await start(page, app)
    async function jpeg(date: string, dms: string) {
      return sharp({ create: { width: 60, height: 40, channels: 3, background: 'gray' } })
        .withExif({
          IFD0: { Make: 'Test', Model: 'Camera' },
          IFD2: { DateTimeOriginal: date },
          IFD3: { GPSLatitudeRef: 'N', GPSLongitudeRef: 'E', GPSLatitude: dms, GPSLongitude: dms },
        })
        .jpeg()
        .toBuffer()
    }
    const date = '2024:03:01 12:30:05'
    const primary = await jpeg(date, '0/0 0/0 0/0')
    const other = await jpeg('2023:01:01 10:20:30', '35/1 0/1 0/1')
    const matching = await jpeg(date, '31/1 0/1 0/1')
    const select = (buffer: Buffer) =>
      page.setInputFiles('.pick input', { name: 'test.jpg', mimeType: 'image/jpeg', buffer })
    await select(Buffer.concat([primary, other]))
    await expect(page.locator('.photoOption')).toContainText('未读到拍摄位置')
    // Start a new entry with just the matching compound photo.
    await page.locator('.writer .primary').first().click()
    await expect(page.locator('article')).toBeVisible()
    await page.click('.compose')
    await select(Buffer.concat([primary, other, matching]))
    await expect(page.locator('.photoOption strong')).toContainText('拍摄时间和位置')
    await page.locator('.writer header .primary').click()
    await page.click('[title=编辑日记]')
    await page.getByRole('button', { name: '读取已有首张照片的时间和位置' }).click()
    await expect(page.locator('.photoOption strong')).toContainText('拍摄时间和位置')
  } finally {
    app.close()
  }
})

test('address candidates use GPS and move the map only after selection', async ({ page, context }) => {
  const app = await journal()
  try {
    const near = { latitude: 31.23, longitude: 121.47 }
    await context.grantPermissions(['geolocation'])
    await context.setGeolocation(near)
    const region = '中国 · 浙江省 · 杭州市 · 西湖区'
    const places = [
      { placeName: '西湖', latitude: 30.25, longitude: 120.14, region, address: region, zoom: 13 },
      {
        placeName: '西湖公园',
        latitude: 26.09,
        longitude: 119.29,
        region: '中国 · 福建省 · 福州市',
        zoom: 16,
      },
    ]
    let request
    await page.route('**/api/calendar-journal/place/search', (route) => {
      request = route.request().postDataJSON()
      return route.fulfill({ json: places })
    })
    const tiles: string[] = []
    await page.route('https://tile.openstreetmap.org/**', (route) => {
      tiles.push(route.request().url())
      return route.abort()
    })
    await page.route('https://tile.openstreetmap.de/**', (route) =>
      route.fulfill({ path: 'public/icon-192.png', contentType: 'image/png' }),
    )
    await start(page, app)
    await page.locator('.cm-content').fill('公园散步')
    await page.locator('[title="搜索地点或地址"]').click()
    const input = page.getByLabel('地点名称或地址')
    await input.fill('西湖')
    await input.press('Enter')
    const results = page.locator('.placeResults button')
    await expect(results).toHaveCount(2)
    expect(request).toEqual({ query: '西湖', near })
    await expect(results.first()).toContainText(region)
    expect(tiles).toHaveLength(0)
    await results.first().click()
    await expect(page.locator('.placePreview')).toBeVisible()
    await expect.poll(() => tiles[0]).toContain('/13/')
    await expect(page.getByText('FOSSGIS')).toBeVisible()
    await expect(page.locator('.leaflet-tile-loaded').first()).toBeVisible()
    await page.getByLabel('返回搜索结果').click()
    await results.last().click()
    await expect.poll(() => tiles.at(-1)).toContain('/16/')
    await expect(page.locator('.placeName')).not.toContainText('西湖公园')
    await page.getByText('使用此位置').click()
    await expect(page.locator('.placeName')).toContainText('西湖公园')
    await expect(page.locator('.saveStatus')).toHaveText('已保存')
    await page.reload()
    await expect(page.getByText('西湖公园').first()).toBeVisible()
  } finally {
    app.close()
  }
})
