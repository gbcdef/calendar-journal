import { expect, test } from '@playwright/test'
import sharp from 'sharp'
import { journal } from './travel-fixture.ts'

test.use({ locale: 'zh-CN', launchOptions: { executablePath: process.env.CHROMIUM } })

test('short Web drawer pins one trash entry and opens the read-only diary', async ({ page }) => {
  const app = await journal()
  try {
    const api = (path: string) => app.base + '/api/calendar-journal/' + path
    const headers = { 'x-journal': '1' }
    await page.request.post(api('login'), { headers, data: { name: 'admin', password: app.password } })
    let book = 0
    for (let i = 0; i < 20; i++) {
      const result = await page.request.post(api('books'), {
        headers,
        data: { name: '合成日记本 ' + i, color: '#123456' },
      })
      expect(result.ok()).toBe(true)
      book = (await result.json()).id
    }
    const photo = await sharp({ create: { width: 32, height: 24, channels: 3, background: 'teal' } })
      .png()
      .toBuffer()
    const text = '# 合成回忆\n\n[测试链接](/health)\n\n' + '完整正文段落\n\n'.repeat(24) + '长文结尾'
    const created = await page.request.post(api('entries'), {
      headers,
      multipart: {
        payload: JSON.stringify({
          book,
          text,
          date: '2026-12-26T12:34',
          zone: 'UTC',
          tags: ['只读标签'],
          keep: [],
        }),
        media: { name: 'sample.png', mimeType: 'image/png', buffer: photo },
      },
    })
    expect(created.ok()).toBe(true)
    const { id, rev } = await created.json()
    expect((await page.request.delete(api('entries/' + id), { headers, data: { rev } })).ok()).toBe(true)

    await page.setViewportSize({ width: 360, height: 480 })
    await page.goto(app.base + '/#/edit/' + id)
    await expect(page.locator('.timeline')).toBeVisible()
    await expect(page.locator('.writer')).toHaveCount(0)
    await expect(page).toHaveURL(app.base + '/')
    await page.locator('.timeline .toggle').click()
    const entry = page.getByRole('button', { name: '垃圾箱', exact: true })
    await expect(entry).toHaveCount(1)
    const top = (await entry.boundingBox())!.y
    const nav = page.locator('.sidebarScroll')
    await nav.evaluate((el) => (el.scrollTop = el.scrollHeight))
    expect(await nav.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
    expect((await entry.boundingBox())!.y).toBe(top)
    expect((await entry.boundingBox())!.y + (await entry.boundingBox())!.height).toBeLessThan(480)
    await entry.click()

    const trash = page.getByRole('dialog', { name: '垃圾箱' })
    await trash.getByRole('button', { name: /合成回忆/ }).click()
    await expect(trash.getByRole('heading', { name: '合成回忆' })).toBeVisible()
    await expect(trash.getByRole('link', { name: '测试链接' })).toHaveAttribute('href', '/health')
    await trash.getByRole('heading', { name: '合成回忆' }).dblclick()
    await page.keyboard.press('ControlOrMeta+s')
    await expect(trash.getByText('长文结尾')).toHaveCount(1)
    await expect(trash.getByText('长文结尾')).not.toBeInViewport()
    const image = trash.getByRole('img', { name: '照片 1' })
    await image.scrollIntoViewIfNeeded()
    await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
    await trash.getByTitle('查看原图').click()
    const lightbox = page.locator('.yarl__slide_current img')
    await expect.poll(() => lightbox.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(32)
    await page.keyboard.press('Escape')
    await expect(page.locator('.writer, [contenteditable=true]')).toHaveCount(0)
    const archived = await (await page.request.get(api('trash/' + id))).json()
    expect(archived.text).toContain(text)
    expect(archived.rev).toBe(rev + 1)

    await trash.getByRole('button', { name: '返回垃圾箱' }).click()
    await trash.getByRole('button', { name: '恢复', exact: true }).click()
    await expect(trash.getByText('垃圾箱为空')).toBeVisible()
    await trash.getByRole('button', { name: '关闭' }).click()
    await page.locator('.row').click()
    await page.getByRole('button', { name: '编辑日记' }).click()
    await expect(page.locator('.cm-content')).toBeVisible()
  } finally {
    app.close()
  }
})
