import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { mkdtempSync, rmSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import sharp from 'sharp'
import type { State, Item } from '../src/shared.tsx'
test('private journals, attachments, export / import, version checks and password changes', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'journal-'))
  const env = {
    ...process.env,
    HOST: '127.0.0.1',
    PORT: String(30000 + Math.floor(Math.random() * 10000)),
    DATA_DIR: dir,
  }
  const password = execFileSync(process.execPath, ['server/cli.ts', 'init'], {
    env,
    encoding: 'utf8',
  }).trim()
  const server = spawn(process.execPath, ['server/main.ts'], { env, stdio: 'inherit' })
  t.after(() => {
    server.kill()
    rmSync(dir, { recursive: true, force: true })
  })
  const base = 'http://127.0.0.1:' + env.PORT
  for (let n = 0; n < 60; n++) {
    try {
      if ((await fetch(base + '/health')).ok) break
    } catch {}
    await delay(100)
  }
  let cookie = ''
  async function call(path: string, body?: object, expected = 200, method = body ? 'POST' : 'GET') {
    const form = body instanceof FormData
    const res = await fetch(base + '/api/calendar-journal/' + path, {
      method,
      headers: {
        cookie,
        'x-journal': '1',
        ...(body && !form ? { 'content-type': 'application/json' } : {}),
      },
      body: form ? body : JSON.stringify(body),
    })
    if (res.status !== expected)
      assert.fail(path + ' ' + res.status + ' ' + (await res.text()).slice(0, 200))
    const set = res.headers.get('set-cookie')
    if (set) cookie = set.split(';')[0]
    return res
  }
  await call('state', undefined, 401)
  const point = { latitude: 31.23, longitude: 121.47 }
  await call('place', point, 401)
  await call('place/search', { query: '广场' }, 401)
  await call('register', {}, 404)
  await call('login', { name: 'admin', password }, 204)
  const { id: book } = (await (await call('books', { name: 'Book', color: '#123456' })).json()) as {
    id: number
  }
  const image = await sharp({ create: { width: 24, height: 50, channels: 3, background: 'red' } })
    .png()
    .toBuffer()
  function entry(payload: object = {}, photo = false) {
    const form = new FormData()
    form.append(
      'payload',
      JSON.stringify({
        book,
        date: '2024-01-01T00:01',
        zone: 'Asia/Tokyo',
        text: '## Test',
        tags: ['tag'],
        keep: [],
        ...payload,
      }),
    )
    if (photo) form.append('attachment', new Blob([new Uint8Array(image)]), 'x.png')
    return form
  }
  const location = { ...point, placeName: '测试地点', localityName: '上海市', address: '测试路18号' }
  await call('place', { ...point, longitude: 181 }, 400)
  await call('place/search', { query: '   ' }, 400)
  await call('place/search', { query: '广场', near: { ...point, latitude: -91 } }, 400)
  assert.match(
    ((await (await call('place', point)).json()) as { placeName: string }).placeName,
    /上海市/,
  )
  const autosave = { writer: crypto.randomUUID(), seq: 1, account: 'admin' }
  const writes = await Promise.all([
    call('entries', entry({ autosave })),
    call('entries', entry({ autosave })),
  ])
  const [first, replay] = await Promise.all(writes.map((r) => r.json()))
  assert.deepEqual(first, replay)
  assert.equal(first.rev, 1)
  const mobile = await (await call('sync/read', [first.id])).json()
  assert.equal(mobile.length, 1)
  assert.equal(mobile[0].text, '## Test')
  await call('entries/' + first.id, { rev: 1, star: true }, 200, 'PATCH')
  await call('entries', entry({ autosave }), 409)
  assert.deepEqual(
    await (await call('entries', entry({ autosave: { ...autosave, replay: true } }))).json(),
    first,
  )
  await call('editor-saves/' + autosave.writer, { account: 'admin' }, 409, 'DELETE')
  await call('entries/' + first.id, { rev: 2 }, 200, 'DELETE')
  await call('entries', entry({ autosave: { ...autosave, seq: 2 } }), 404)
  assert.deepEqual(
    await (await call('entries', entry({ autosave: { ...autosave, replay: true } }))).json(),
    first,
  )
  const makeOld = async (days: number) => {
    const note = await (await call('entries', entry())).json()
    await call('trash/move/' + crypto.randomUUID(), {
      account: 'admin',
      ...note,
      deletedAt: Date.now() - days * 86400000,
    })
    return note.id
  }
  const old = await makeOld(30),
    recent = await makeOld(29)
  await call('trash/' + old, undefined, 404)
  await call('trash/' + old + '/media/0', undefined, 404)
  const retained = (await (await call('trash')).json()) as { id: number }[]
  assert(!retained.some((e) => e.id === old))
  assert(retained.some((e) => e.id === recent))
  await call('trash/' + old + '/restore', { rev: 2 }, 404)
  const cancelled = { ...autosave, writer: crypto.randomUUID() }
  await call('editor-saves/' + cancelled.writer, { account: 'admin' }, 200, 'DELETE')
  await call('entries', entry({ autosave: cancelled }), 409)
  await call('entries', entry({ location: { ...location, latitude: -92 } }), 400)
  await call('entries', entry({ location }, true))
  const state = async () =>
    (await (await call('state')).json()) as Omit<State, 'entries'> & { entries: Item[] }
  const item = (await state()).entries[0]
  assert.equal(item.date.slice(0, 10), '2024-01-01')
  const media = item.media[0]
  const mediaPath = (url: string) => url.slice('/api/calendar-journal/'.length)
  await call('trash/' + item.id, undefined, 404)
  const compact = (await (await call('index')).json()) as State
  assert.equal(compact.entries.length, 1)
  assert(!('text' in compact.entries[0]))
  assert.equal(compact.entries[0].attachments, 'p')
  assert.deepEqual(await (await call('search', { q: 'test' })).json(), [item.id])
  const summary = (await (await call('snippets', [item.id])).json()) as { text: string }[]
  assert.equal(summary[0].text, '## Test')
  assert.deepEqual(await (await call('entries/' + item.id)).json(), item)
  await call(media.thumb!.slice('/api/calendar-journal/'.length).replace('preview=1', 'preview=small'))

  await call(media.src!.slice('/api/calendar-journal/'.length))
  await call(media.thumb!.slice('/api/calendar-journal/'.length))
  const path = 'entries/' + item.id
  await call(path, { rev: 1, star: true }, 200, 'PATCH')
  await call('entries', entry({ id: item.id, rev: 1 }), 409)
  await call('entries', entry({ id: item.id, rev: 2, text: 'Edited', keep: [media.identifier] }))
  assert.equal((await state()).entries[0].star, true)
  const zip = await (await call('export')).blob()
  const upload = new FormData()
  upload.append('zip', zip, 'export.zip')
  await call(path, { rev: 3 }, 200, 'DELETE')
  // Import skips an entry still in the trash. Purge it to exercise a fresh import.
  await call('import', upload)
  assert.equal((await state()).entries.length, 0)
  const trash = async () =>
    (await (await call('trash')).json()) as { id: number; rev: number; deletedAt: number }[]
  const archived = (await trash()).find((e) => e.id === item.id)!
  assert.equal(archived.rev, 4)
  await call(path, undefined, 404)
  await call(path, { rev: archived.rev, star: false }, 404, 'PATCH')
  await call('entries', entry({ id: item.id, rev: archived.rev, text: 'must not save' }), 404)
  await call(
    'entries',
    entry({ autosave: { ...autosave, writer: crypto.randomUUID(), copyFrom: item.id } }),
    404,
  )
  await call(mediaPath(media.src!), undefined, 404)
  assert.deepEqual(await (await call('sync/read', [item.id])).json(), [])
  const trashPath = 'trash/' + item.id
  const read = (await (await call(trashPath)).json()) as Item
  assert.equal(read.text, 'Edited')
  assert.equal(read.rev, archived.rev)
  assert.deepEqual(read.tags, ['tag'])
  assert.equal(read.place, location.placeName)
  const source = mediaPath(read.media[0].src!)
  const preview = mediaPath(read.media[0].thumb!)
  assert(source.startsWith(trashPath + '/media/'))
  const original = await call(source)
  assert.match(original.headers.get('cache-control') ?? '', /no-store/)
  assert.deepEqual(Buffer.from(await original.arrayBuffer()), image)
  const partial = await fetch(base + '/api/calendar-journal/' + source, {
    headers: { cookie, range: 'bytes=0-7' },
  })
  assert.equal(partial.status, 206)
  assert.deepEqual(Buffer.from(await partial.arrayBuffer()), image.subarray(0, 8))
  assert.match((await call(preview)).headers.get('content-type') ?? '', /image\/jpeg/)
  await call(source.replace('v=4', 'v=3'), undefined, 409)
  await call('trash/' + item.id + '/restore', { rev: 3 }, 409)
  const back = await (await call('trash/' + item.id + '/restore', { rev: 4 })).json()
  assert.equal(back.text, 'Edited')
  assert.equal(back.media.length, 1)
  await call(trashPath, undefined, 404)
  await call(source, undefined, 404)
  const written = await (
    await call('entries', entry({ id: item.id, rev: back.rev, keep: [media.identifier] }))
  ).json()
  await call(path, { rev: written.rev }, 200, 'DELETE')
  await call('trash/' + item.id + '/purge', { rev: written.rev + 1 })
  await call(trashPath, undefined, 404)
  await call(source, undefined, 404)
  const collect = () =>
    execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        "import {collectPurgedMedia} from './server/archive.ts'; collectPurgedMedia()",
      ],
      { env },
    )
  collect()
  assert.deepEqual(readdirSync(join(dir, 'media', '1')), [])
  assert.deepEqual(readdirSync(join(dir, 'previews', '1')), [])
  await call('import', upload)
  await call('import', upload)
  const restored = (await state()).entries
  assert.equal(restored.length, 1)
  assert.deepEqual(restored[0].coordinates, point)
  assert.equal(restored[0].place, location.placeName)
  assert.equal(restored[0].address, location.address)
  assert.deepEqual(await (await call('search', { q: '测试路' })).json(), [restored[0].id])
  assert.deepEqual(await (await call('search', { q: '上海市' })).json(), [restored[0].id])
  assert.equal(restored[0].text, 'Edited')
  const uploadId = 'E'.repeat(32)
  const placed =
    'first\n![](dayone-moment://' +
    uploadId +
    ')\nsecond\n![](dayone-moment://' +
    media.identifier +
    ')\nlast'
  const edit = {
    id: restored[0].id,
    location: null,
    rev: 1,
    keep: [media.identifier],
    text: placed,
    uploadIds: [uploadId],
  }
  await call('entries', entry({ ...edit, uploadIds: [] }, true), 400)
  await call('entries', entry(edit, true))
  const updated = (await state()).entries[0]
  assert.equal(updated.text, placed)
  assert.deepEqual(
    updated.media.map((m) => m.identifier),
    [uploadId, media.identifier],
  )
  const secondZip = await (await call('export')).blob()
  const secondForm = new FormData()
  secondForm.append('zip', secondZip, 'again.zip')
  await call('entries/' + updated.id, { rev: updated.rev }, 200, 'DELETE')
  await call('trash/' + updated.id + '/purge', { rev: updated.rev + 1 })
  await call('import', secondForm)
  const roundtrip = (await state()).entries[0]
  assert.equal(roundtrip.hasLocation, false)
  assert.equal(roundtrip.text, placed)
  assert.deepEqual(
    roundtrip.media.map((m) => m.identifier),
    [uploadId, media.identifier],
  )
  const twin = await (await call('entries', entry({}, true))).json()
  await call('entries/' + twin.id, { rev: twin.rev }, 200, 'DELETE')
  await call('trash/' + twin.id + '/purge', { rev: twin.rev + 1 })
  collect()
  assert.equal(readdirSync(join(dir, 'media', '1')).length, 1)
  assert.deepEqual(
    Buffer.from(
      await (await call(roundtrip.media[0].src!.slice('/api/calendar-journal/'.length))).arrayBuffer(),
    ),
    image,
  )
  await call('entries', entry({ location }))
  assert.match(await (await call('place', point)).text(), /测试地点/)
  const user = { name: 'user', password: 'test-user-password' }
  await call('users', user)
  const adminCookie = cookie
  const hidden = await (await call('entries', entry({}, true))).json()
  await call('entries/' + hidden.id, { rev: hidden.rev }, 200, 'DELETE')
  const hiddenDoc = (await (await call('trash/' + hidden.id)).json()) as Item
  const hiddenMedia = mediaPath(hiddenDoc.media[0].src!)
  cookie = ''
  await call('trash/' + hidden.id, undefined, 401)
  await call(hiddenMedia, undefined, 401)
  await call('login', user, 204)
  assert.deepEqual(await (await call('trash')).json(), [])
  await call('trash/' + hidden.id, undefined, 404)
  await call(hiddenMedia, undefined, 404)
  await call('trash/' + recent + '/purge', { rev: 2 }, 404)
  assert.doesNotMatch(await (await call('place', point)).text(), /测试地点/)
  assert.equal((await state()).entries.length, 0)
  await call('users', undefined, 403)
  await call('entries/' + roundtrip.id, undefined, 404)
  assert.deepEqual(await (await call('snippets', [roundtrip.id])).json(), [])
  assert.deepEqual(await (await call('search', { q: 'first' })).json(), [])

  await call(roundtrip.media[0].src!.slice('/api/calendar-journal/'.length), undefined, 404)
  await call('entries', entry(), 400)
  await call('password', { current: user.password, password: 'changed-password' })
  const previous = cookie
  cookie = adminCookie
  await call('password', { user: 2, password: 'reset-password' })
  cookie = previous
  await call('state', undefined, 401)
  await call('login', { name: 'user', password: 'reset-password' }, 204)
})

test('photos, video, audio and legacy unplaced files keep their order', async () => {
  const { layout, marker, withoutMedia } = await import('../server/moments.ts')
  const media = [
    { kind: 'photos', identifier: 'P1' },
    { kind: 'photos', identifier: 'P2' },
    { kind: 'videos', identifier: 'V' },
    { kind: 'audios', identifier: 'A' },
    { kind: 'audios', identifier: 'B' },
  ] as const
  const body =
    'First\n![](dayone-moment://P2)\n![](dayone-moment://P1)\nMiddle\n![](dayone-moment:/audio/A)\n![](dayone-moment:/video/V)\nEnd'
  const parts = layout(body, [...media])
  assert.deepEqual(
    parts.map((p) => (p.type === 'text' ? p.text.trim() : p.items.map((i) => i.identifier))),
    ['First', ['P2', 'P1'], 'Middle', ['A'], ['V'], 'End', ['B']],
  )
  assert.equal(marker(media[2]), '![](dayone-moment:/video/V)')
  assert(!withoutMedia(body).includes('dayone-moment'))
})

test('offline R-tree matches footprints and street segments, respects accuracy and rejects distant labels', async (t) => {
  const { DatabaseSync } = await import('node:sqlite')
  const { openIndex, choose } = await import('../server/nearby.ts')
  const dir = mkdtempSync(join(tmpdir(), 'cj-map-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'places.sqlite')
  const db = new DatabaseSync(file)
  db.exec(`CREATE TABLE features(id INTEGER PRIMARY KEY, kind TEXT, name TEXT, geometry TEXT);
    CREATE VIRTUAL TABLE boxes USING rtree_i32(id,west,east,south,north);`)
  function add(id: number, kind: string, name: string, path: number[][]) {
    const xs = path.map(([x]) => x),
      ys = path.map(([, y]) => y)
    db.prepare('INSERT INTO boxes VALUES(?,?,?,?,?)').run(
      id,
      Math.min(...xs),
      Math.max(...xs),
      Math.min(...ys),
      Math.max(...ys),
    )
    db.prepare('INSERT INTO features VALUES(?,?,?,?)').run(id, kind, name, JSON.stringify(path))
  }
  add(1, 'road', '东街', [
    [-30000, 0],
    [30000, 0],
  ])
  add(2, 'mall', '天河商场', [
    [-5000, 500],
    [-5000, 6000],
    [5000, 6000],
    [5000, 500],
    [-5000, 500],
  ])
  add(3, 'residential', '滨河小区', [
    [5000, 500],
    [5000, 6000],
    [12000, 6000],
    [12000, 500],
    [5000, 500],
  ])
  add(4, 'poi', '其他地点', [[200000, 30000]])
  db.close()
  const near = openIndex(file)!
  const point = { latitude: 0.0003, longitude: 0 }
  const mall = choose(near(point))
  assert.equal(mall.title, '天河商场')
  assert.equal(mall.road, '东街')
  assert.equal(mall.choices.length, 3)
  assert.equal(mall.choices[1].metres, 33)
  assert.equal(choose(near({ ...point, longitude: 0.001 })).title, '滨河小区')
  assert.equal(choose(near({ latitude: 0, longitude: 0 })).title, '东街')
  assert.equal(choose(near(point), 500).title, undefined)
  assert.equal(choose(near({ latitude: 1, longitude: 1 })).choices.length, 0)
})
