import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import ts from 'typescript'
import { preferredLanguage, requestLanguage, nearPlace } from '../server/locale.ts'
import { serverMessages } from '../server/messages.ts'
import { messages } from '../src/messages.ts'
import { journal } from './travel-fixture.ts'

test('derive the language from the leading preference only', () => {
  for (const value of ['zh', 'zh-CN', 'zh-Hant', 'zh-Hant-TW', 'zh-HK', 'zh-SG', 'zh-MO', 'ZH_hans_CN'])
    assert.equal(preferredLanguage(value), 'zh', value)
  for (const value of ['en', 'ja-JP', 'yue-HK', 'fr', 'und', 'unknown', 'zhong', '', undefined])
    assert.equal(preferredLanguage(value), 'en', value)
  assert.equal(requestLanguage('zh-Hant-HK;q=1,en;q=0.5'), 'zh')
  assert.equal(requestLanguage('ja-JP,zh-CN;q=0.9'), 'en')
  assert.equal(requestLanguage('und,zh;q=0.9'), 'en')
  assert.equal(nearPlace('Example venue', 'zh'), 'Example venue附近')
  assert.equal(nearPlace('例子商场', 'en'), 'Near 例子商场')
})

test('every shared resource has both languages and matching placeholders', () => {
  const map = readFileSync('gpx/map/map.ts', 'utf8')
  const source = ts.createSourceFile('map.ts', map, ts.ScriptTarget.Latest, true)
  const mapMessages: Record<string, string[]> = {}
  function visit(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === 'strings') {
      const original = (node.initializer as ts.AsExpression).expression as ts.ObjectLiteralExpression
      for (const prop of original.properties as ts.NodeArray<ts.PropertyAssignment>) {
        const values = (prop.initializer as ts.ArrayLiteralExpression).elements
        mapMessages[prop.name.getText(source)] = values.map((v) => (v as ts.StringLiteral).text)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  assert.ok(Object.keys(mapMessages).length > 15)
  const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
  for (const catalog of [messages, serverMessages, mapMessages])
    for (const [key, pair] of Object.entries(catalog)) {
      assert.equal(pair.length, 2, key)
      assert.ok(pair[0].trim() && pair[1].trim(), key)
      assert.deepEqual(placeholders(pair[0]), placeholders(pair[1]), key)
    }
  const template = readFileSync('gpx/map/map.html', 'utf8')
  for (const [, key] of template.matchAll(/data-(?:label|text|title)="([^"]+)"/g))
    assert.ok(Object.hasOwn(mapMessages, key), key)
  const diagnostics = readFileSync('gpx/src/diagnostic.rs', 'utf8')
  for (const [, key] of diagnostics.matchAll(/Diagnostic\(\s*"([^"]+)"/g))
    assert.ok(Object.hasOwn(serverMessages, key), key)
})

test('Web source keeps Chinese UI text in the message catalog', () => {
  for (const file of readdirSync('src').filter((f) => /\.tsx?$/.test(f) && f !== 'messages.ts')) {
    const code = readFileSync('src/' + file, 'utf8')
    const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true)
    function visit(node: ts.Node) {
      if (ts.isStringLiteral(node) || ts.isJsxText(node))
        assert.ok(!/\p{Script=Han}/u.test(node.text) || node.text.trim() === '中文', file + ' ' + node.text)
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
})

test('concurrent clients receive localized errors with the original status and JSON contract', async (t) => {
  const app = await journal()
  t.after(app.close)
  const request = (language?: string) =>
    fetch(app.base + '/api/calendar-journal/index', {
      headers: language ? { 'Accept-Language': language } : {},
    })
  const cases = [
    ['zh-Hant-TW', 'zh', '请重新登录'],
    ['zh-CN', 'zh', '请重新登录'],
    ['ja-JP,zh-CN;q=0.9', 'en', 'Sign in again'],
    ['en', 'en', 'Sign in again'],
    [undefined, 'en', 'Sign in again'],
  ] as const
  await Promise.all(
    cases.map(async ([primary, language, error]) => {
      const response = await request(primary)
      assert.equal(response.status, 401)
      assert.equal(response.headers.get('content-language'), language)
      assert.equal(response.headers.get('vary'), 'Accept-Language')
      assert.match(response.headers.get('cache-control')!, /no-store/)
      assert.deepEqual(await response.json(), { error })
    }),
  )
})
