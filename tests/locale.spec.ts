import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import sharp from 'sharp'
import type { EditorView } from '@codemirror/view'
import { journal } from './travel-fixture.ts'

test.use({ launchOptions: { executablePath: process.env.CHROMIUM } })

async function primary(context: BrowserContext, languages: string[]) {
  await context.addInitScript((values) => {
    Object.defineProperty(navigator, 'languages', { get: () => values, configurable: true })
    // A conflicting browser fallback must not override an explicit leading preference.
    Object.defineProperty(navigator, 'language', { get: () => 'zh-CN', configurable: true })
  }, languages)
}

async function login(page: Page, password: string) {
  await page.locator('[name=name]').fill('admin')
  await page.locator('[name=password]').fill(password)
  await page.locator('.login .primary').click()
}

async function app() {
  const base = process.env.CJ_ISOLATED_ORIGIN
  if (base) {
    if (!process.env.CJ_ISOLATED_PASSWORD) throw Error('Missing isolated test password')
    return { base, password: process.env.CJ_ISOLATED_PASSWORD, close: () => {} }
  }
  return journal()
}

test('uses the first system language and remembers a manual selection after closing the tab', async ({
  browser,
}) => {
  const service = await app()
  const narrow = await browser.newContext({ viewport: { width: 320, height: 700 } })
  const chinese = await browser.newContext()
  const unknown = await browser.newContext()
  const missing = await browser.newContext()
  try {
    await Promise.all([
      primary(narrow, ['ja-JP', 'zh-Hans']),
      primary(chinese, ['zh-Hant-HK', 'en-US']),
      primary(unknown, ['und', 'zh-TW']),
      primary(missing, []),
    ])
    let page = await narrow.newPage()
    const other = await chinese.newPage()
    const fallback = await unknown.newPage()
    const empty = await missing.newPage()
    await Promise.all([page, other, fallback, empty].map((tab) => tab.goto(service.base)))
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
    await expect(other.getByRole('heading', { name: '欢迎回来' })).toBeVisible()
    await expect(fallback.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
    await expect(empty.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    await expect(other.locator('html')).toHaveAttribute('lang', 'zh-Hans')
    const englishAttempt = page.waitForRequest((r) => r.url().endsWith('/login') && r.method() === 'POST')
    const chineseAttempt = other.waitForRequest((r) => r.url().endsWith('/login') && r.method() === 'POST')
    await Promise.all([login(page, 'incorrect-fixture-password'), login(other, 'incorrect-fixture-password')])
    expect((await englishAttempt).headers()['accept-language']).toBe('en')
    expect((await chineseAttempt).headers()['accept-language']).toBe('zh')
    await expect(page.getByText('Incorrect username or password')).toBeVisible()
    await expect(other.getByText('用户名或密码不正确')).toBeVisible()
    await page.getByRole('combobox', { name: 'Language' }).selectOption('zh')
    await expect(page.getByText('用户名或密码不正确')).toBeVisible()
    await expect(page.locator('link[rel=manifest]')).toHaveAttribute('href', /journal-zh\.webmanifest$/)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    await page.close()
    page = await narrow.newPage()
    await page.goto(service.base)
    await expect(page.getByRole('combobox', { name: '语言' })).toHaveValue('zh')
    await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible()
    await page.getByRole('combobox', { name: '语言' }).selectOption('system')
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
    await expect(page.locator('link[rel=manifest]')).toHaveAttribute('href', /journal-en\.webmanifest$/)
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'languages', { value: ['zh-SG', 'en'], configurable: true })
      dispatchEvent(new Event('languagechange'))
    })
    await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible()
    await expect(page.getByRole('combobox', { name: '语言' })).toHaveValue('system')
    await Promise.all([login(other, service.password), login(fallback, service.password)])
    await expect(other.getByRole('button', { name: '日历' })).toBeVisible()
    await expect(fallback.getByRole('button', { name: 'Calendar' })).toBeVisible()
    await Promise.all([
      other.getByRole('button', { name: '日历' }).click(),
      fallback.getByRole('button', { name: 'Calendar' }).click(),
    ])
    await expect(other.getByRole('combobox', { name: '月份' })).toBeVisible()
    await expect(fallback.getByRole('combobox', { name: 'Month' })).toBeVisible()
  } finally {
    await Promise.all([narrow, chinese, unknown, missing].map((ctx) => ctx.close()))
    service.close()
  }
})

test('320px editor keeps the caret, fields, offline draft and media when switching languages', async ({
  browser,
}) => {
  const service = await app()
  const context = await browser.newContext({
    viewport: { width: 320, height: 740 },
    hasTouch: true,
    isMobile: true,
  })
  try {
    await primary(context, ['en-GB', 'zh-CN'])
    const page = await context.newPage()
    await page.goto(service.base)
    await login(page, service.password)
    await page.getByRole('button', { name: 'Sidebar' }).click()
    await page.getByTitle('New journal').click()
    await page.locator('.modal [name=name]').fill('Local fixture 日记')
    await page.locator('.modal .primary').click()
    await page.locator('aside .brand button').click()
    await page.getByTitle('New entry').click()
    const writer = page.locator('.writer')
    const content = writer.locator('.cm-content')
    const pick = writer.getByRole('combobox', { name: 'Language' })
    await expect(content).toHaveAttribute('lang', 'en-US')
    await expect(content).toHaveAttribute('spellcheck', 'true')
    await expect(writer.locator('.cm-placeholder')).toContainText('What happened today?')
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
    })
    await context.setOffline(true)
    const attachment = await sharp({ create: { width: 10, height: 10, channels: 3, background: 'red' } })
      .png()
      .toBuffer()
    await content.fill('abcd 合成')
    await writer.locator('input[name=tags]').fill('tag, 标签')
    const date = await writer.locator('input[name=date]').inputValue()
    await writer
      .locator('.pick input')
      .setInputFiles({ name: 'fixture.png', mimeType: 'image/png', buffer: attachment })
    const inline = writer.locator('.inlineAsset')
    await expect(inline.locator('img')).toHaveAttribute('alt', 'Photo')
    const src = await inline.locator('img').getAttribute('src')
    await content.evaluate((el) => {
      const view = (el as HTMLElement & { cmTile: { root: { view: EditorView } } }).cmTile.root.view
      view.dispatch({ selection: { anchor: 1 } })
    })
    const caret = () => content.evaluate((el) =>
      (el as HTMLElement & { cmTile: { root: { view: EditorView } } }).cmTile.root.view.state.selection.main.head,
    )
    expect(await caret()).toBe(1)
    await expect(writer.getByRole('status')).toContainText('waiting to sync')
    await pick.selectOption('zh')
    await expect(writer.getByRole('status')).toContainText('草稿已存本机，等待同步')
    await expect(writer.locator('input[name=tags]')).toHaveValue('tag, 标签')
    await expect(writer.locator('input[name=date]')).toHaveValue(date)
    await expect(content).toHaveAttribute('lang', 'zh-CN')
    await expect(inline.locator('img')).toHaveAttribute('src', src!)
    await expect(inline.locator('img')).toHaveAttribute('alt', '照片')
    expect(await caret()).toBe(1)
    await content.press('x')
    await expect(content).toContainText('axbcd 合成')
    expect(await writer.evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(320)
    await expect(writer.getByRole('status')).toContainText('草稿已存本机，等待同步')
    await page.reload()
    await expect(content).toContainText('axbcd 合成')
    await expect(inline.locator('img')).toHaveCount(1)
    await expect(writer.locator('input[name=date]')).toHaveValue(date)
    await expect(writer.getByRole('combobox', { name: '语言' })).toHaveValue('zh')
    await writer.getByRole('combobox', { name: '语言' }).selectOption('system')
    await expect(content).toHaveAttribute('lang', 'en-US')
    await expect(writer.getByRole('status')).toContainText(/Local draft restored|waiting to sync/)
    await expect(inline.locator('img')).toHaveAttribute('alt', 'Photo')
    const save = page.waitForRequest((r) => r.url().endsWith('/entries') && r.method() === 'POST')
    await context.setOffline(false)
    await writer.getByRole('button', { name: 'Save', exact: true }).click()
    expect((await save).headers()['accept-language']).toBe('en')
    await expect(page.locator('.inlineAsset')).toHaveCount(0)
  } finally {
    await context.close()
    service.close()
  }
})
