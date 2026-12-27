import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import test from 'node:test'
import assert from 'node:assert/strict'
import { journal, sample } from './travel-fixture.ts'
import {
  mkdtempSync,
  rmSync,
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
  renameSync,
  unlinkSync,
} from 'node:fs'
import { join } from 'node:path'
import { fromBufferPromise } from 'yauzl'
import { text } from 'node:stream/consumers'
import type { Travel } from '../server/travel.ts'
const form = (files: [string, string][], title?: string, rev?: number, remove?: string) => {
  const data = new FormData()
  if (title !== undefined) data.set('title', title)
  if (rev !== undefined) data.set('revision', String(rev))
  if (remove) data.set('remove', remove)
  for (const [name, xml] of files) data.append('files', new Blob([xml]), name)
  return data
}
test('travel validation, deduplication, ownership, immutable originals, updates and recovery', async (t) => {
  const app = await journal()
  t.after(app.close)
  let cookie = ''
  async function request(path: string, data?: object, status = 200) {
    const body = data instanceof FormData ? data : data ? JSON.stringify(data) : undefined
    const response = await fetch(app.base + '/api/calendar-journal/' + path, {
      method: data ? 'POST' : 'GET',
      headers: {
        cookie,
        'Accept-Language': 'zh',
        'X-Journal': '1',
        ...(typeof body === 'string' ? { 'content-type': 'application/json' } : {}),
      },
      body,
    })
    if (response.status !== status)
      assert.fail(path + ' ' + response.status + ' ' + (await response.text()).slice(0, 300))
    if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie')!.split(';')[0]
    return response
  }
  async function list(): Promise<Travel[]> {
    return (await request('trips')).json() as Promise<Travel[]>
  }
  const first: [string, string] = ['散步.gpx', sample(1)],
    later: [string, string] = ['3.gpx', sample(3)]
  await request('trips', undefined, 401)
  await request('login', { name: 'admin', password: app.password }, 204)
  for (const file of [
    ['../bad.gpx', sample(2)],
    ['bad.txt', sample(2)],
    ['bad.gpx', '<!DOCTYPE gpx>' + sample(2)],
    ['2.gpx', sample(1)],
    ['散步.GPX', sample(2)],
    ['3.gpx', '<gpx/>'],
    ['4.gpx', sample(2).replace('+09:00', '')],
  ] as [string, string][]) {
    await request('trips', form([first, file]), 400)
  }
  assert.equal((await list()).length, 0)
  await request('trips', form([later, first]))
  const [trip] = await list(),
    path = 'trips/' + trip.id
  assert.equal(trip.title, '2026-01-01 旅行')
  assert.equal(trip.end, '2026-01-03')
  assert.equal(trip.groups, 6)
  assert.equal(trip.counts.points, 24)
  assert.ok(Math.abs(trip.walking - 0.192) < 0.001 && Math.abs(trip.vehicle - 0.6) < 0.001)
  const point = '<trkpt lat="0" lon="0"><time>2026-01-01T00:00:00Z</time></trkpt>'
  const tooMany = '<gpx><trk><trkseg>' + point.repeat(120001) + '</trkseg></trk></gpx>'
  const invalid = await request('trips', form([['large.gpx', tooMany]]), 400)
  assert.match(await invalid.text(), /12 万/)
  assert.equal((await list()).length, 1)
  const again = await request('trips', form([first, later], '重复'))
  assert.deepEqual(await again.json(), { existing: true, trip })
  const source = path + '/file/originals?name=' + encodeURIComponent(first[0])
  assert.equal(await (await request(source)).text(), first[1])
  await request(path + '/file/processed?name=manifest.json', undefined, 404)
  assert.match(await (await request(path + '/preview')).text(), /polyline/)
  const map = await request(path + '/map')
  assert.match(map.headers.get('content-security-policy')!, /sandbox allow-scripts/)
  assert.match(map.headers.get('cache-control')!, /no-store/)
  const html = await map.text()
  assert.equal(map.headers.get('content-language'), 'zh')
  const enMap = await request(path + '/map?lang=en')
  assert.equal(enMap.headers.get('content-language'), 'en')
  assert.match(await enMap.text(), /data-language="en"/)
  assert.ok(html.includes('"offset":32400') && !html.includes('{{tracks}}'))
  const download = await request(path + '/archive')
  const zip = await fromBufferPromise(Buffer.from(await download.arrayBuffer()))
  const contents = new Map<string, string>()
  for await (const entry of zip.eachEntry())
    contents.set(entry.fileName, await text(await zip.openReadStreamPromise(entry)))
  assert.equal(contents.size, 10)
  assert.equal(contents.get('originals/散步.gpx'), first[1])
  assert.ok(html.includes('journal-osm-tile'))
  assert.ok(!contents.get('processed/index.html')!.includes('journal-osm-tile'))
  assert.match(contents.get('processed/merged.gpx')!, /xmlns:ext="urn:test"/)
  assert.equal(contents.get('processed/routes.kml')!.match(/<LineString>/g)?.length, 6)
  for (const file of [
    'merged.gpx',
    'walking.gpx',
    'vehicle.gpx',
    'routes.kml',
    'segments.csv',
    'index.html',
  ]) {
    const r = await request(path + '/file/processed?name=' + file)
    assert.match(r.headers.get('content-disposition')!, /attachment/)
    assert.equal(await r.text(), contents.get('processed/' + file))
  }
  const tripDir = join(app.dir, 'travel', '1', 'trips')
  const savedMap = join(tripDir, readdirSync(tripDir).find((name) => !name.startsWith('.'))!, 'processed', 'index.html')
  const oldTracks = /<script>const tracks=(.*?);/.exec(html)![1]
  writeFileSync(savedMap, '<!doctype html><title>Legacy player</title><script>const tracks=' + oldTracks + ';</script>')
  const upgraded = await request(path + '/map?lang=zh')
  assert.equal(await upgraded.text(), html)
  assert.match(readFileSync(savedMap, 'utf8'), /Legacy player/)
  await request(path + '/edit', form([], '新名字', 1))
  assert.equal(await (await request(path + '/map')).text(), html)
  await request(path + '/edit', form([], '冲突', 1), 409)
  await request(path + '/edit', form([['bad.gpx', 'bad']], '失败', 2, first[0]), 400)
  assert.equal((await list())[0].title, '新名字')
  assert.equal(await (await request(source)).text(), first[1])
  await request(path + '/edit', form([], undefined, 2, first[0]))
  await request(source, undefined, 404)
  const base = join(app.dir, 'travel', '1'),
    trips = join(base, 'trips')
  assert.equal(
    readFileSync(join(base, 'removed', trip.id, trip.originals[1].sha256, first[0]), 'utf8'),
    first[1],
  )
  await request(path + '/edit', form([], undefined, 3, later[0]), 400)
  await request(path + '/edit', form([first], undefined, 3))
  const folder = readdirSync(trips)[0],
    prev = join(trips, '.upload-test', 'previous')
  mkdirSync(prev, { recursive: true })
  const manifestFile = join(trips, folder, 'manifest.json')
  const old = JSON.parse(readFileSync(manifestFile, 'utf8'))
  delete old.revision
  writeFileSync(manifestFile, JSON.stringify(old))
  renameSync(join(trips, folder), join(prev, folder))
  unlinkSync(join(base, 'library.sqlite3'))
  await app.restart()
  assert.equal((await list())[0].revision, 0)
  assert.ok(existsSync(manifestFile))
  await request(path + '/edit', form([], '旧清单', 0))
  assert.equal(await (await request(source)).text(), first[1])
  const guest = { name: 'guest', password: 'temporary-account' }
  await request('users', guest)
  await request('login', guest, 204)
  assert.equal((await list()).length, 0)
  for (const url of [source, path + '/map', path + '/preview', path + '/archive'])
    await request(url, undefined, 404)
  await request(path + '/edit', form([], '跨账号', 1), 404)
  await request('trips', form([first, later]))
  assert.notEqual((await list())[0].id, trip.id)
})

test('CLI keeps timezones, skips duplicate points and never draws jumps or gaps', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'travel-cli-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cli = 'gpx/target/release/travel-gpx'
  function source(name: string, points: [string, number][]) {
    const path = join(dir, name + '.gpx')
    writeFileSync(
      path,
      '<gpx><trk><trkseg>' +
        points
          .map(
            ([time, x]) =>
              '<trkpt lat="35" lon="' + x + '"><time>2026-01-' + time + '</time><ele>3</ele></trkpt>',
          )
          .join('') +
        '</trkseg></trk></gpx>',
    )
    return path
  }
  const a = source('a', [
    ['05T20:00:00Z', 130],
    ['05T20:00:00Z', 130],
    ['05T20:00:10Z', 130.0001],
    ['05T20:10:10Z', 132],
    ['05T20:10:11Z', 133],
    ['05T20:10:21Z', 133.0001],
  ])
  const b = source('b', [
    ['05T23:59:50.1+09:00', 135],
    ['06T00:00:01.12+09:00', 135.0001],
  ])
  const result = JSON.parse(execFileSync(cli, ['-o', dir, a, b], { encoding: 'utf8' }))
  assert.equal(result.groups, 2)
  assert.deepEqual(result.counts, {
    points: 8,
    duplicates: 1,
    breaks: 1,
    jumps: 1,
    singletons: 1,
    segments: 2,
  })
  assert.ok(result.walking < 0.03 && result.walking > 0.027)
  const read = (file: string) => readFileSync(join(dir, file), 'utf8')
  assert.equal(read('merged.gpx').match(/<ele>/g)?.length, 7)
  assert.equal(read('routes.kml').match(/<LineString>/g)?.length, 3)
  assert.equal(read('merged.gpx').match(/<trkseg/g)?.length, 4)
  assert.match(read('index.html'), /const tracks=\[\{"mode":"walking","offset":32400/)
  execFileSync(cli, ['--render', join(dir, 'merged.gpx'), '-o', join(dir, 'replay.html')])
  assert.equal(read('index.html'), read('replay.html'))
  const bad = source('bad', [
    ['05T20:00:01Z', 130],
    ['05T20:00:00Z', 130],
  ])
  assert.throws(() => execFileSync(cli, ['-o', dir, bad], { stdio: 'pipe' }), /时间倒序/)
  assert.equal(read('index.html'), read('replay.html'))
})
