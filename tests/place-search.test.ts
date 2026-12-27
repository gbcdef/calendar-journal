import assert from 'node:assert/strict'
import test from 'node:test'
import { photonUrl, placeMatches } from '../server/place-search.ts'

const near = { longitude: 121.475, latitude: 31.233 }
const query = '人民广场'
const shanghai = {
  country: '中国',
  state: 'SH',
  countrycode: 'CN',
  city: '黄浦区',
  district: '南京东路街道',
}
function feature(properties: object, coordinates = [121.47, 31.23]) {
  return { properties, geometry: { coordinates } }
}
test('search favours nearby names, drops duplicates and invalid points, keeps foreign results', () => {
  const local = feature({ name: query, ...shanghai })
  const abroad = feature(
    { name: query, countrycode: 'JP', state: '東京都', city: '新宿区', type: 'district' },
    [139.7, 35.7],
  )
  const features = [
    abroad,
    local,
    feature({ name: query, ...shanghai }, [121.47001, 31.23]),
    feature({ name: query }, [31, 121]),
    {},
  ]
  const results = placeMatches({ query, near }, features)
  assert.equal(results.length, 2)
  assert.equal(results[0].region, '中国 · 上海市 · 黄浦区 · 南京东路街道')
  assert.equal(results[1].region, '日本 · 東京都 · 新宿区')
  assert.equal(results[0].longitude, 121.47)
  assert.ok(results[0].zoom > results[1].zoom)
  assert.equal(placeMatches({ query }, features)[0].longitude, 139.7)
})
test('addresses use street numbers, fit map bounds and send only a coarse origin to Photon', () => {
  const input = { query: '上海市黄浦区人民大道200号', near }
  const params = photonUrl(input).searchParams
  assert.equal(params.get('lat'), '31.25')
  assert.equal(params.get('lon'), '121.5')
  assert.equal(params.get('q'), '上海市 黄浦区 人民大道 200号')
  assert.equal(photonUrl({ query }).searchParams.has('lat'), false)
  const [house, city] = placeMatches(input, [
    feature({ name: '上海市', extent: [120.9, 31.8, 121.9, 30.7] }),
    feature({ ...shanghai, countrycode: 'CN', street: '人民大道', housenumber: '200' }),
  ])
  assert.equal(house.placeName, '人民大道200号')
  assert.equal(house.localityName, '黄浦区')
  assert.ok(city.zoom < 10 && house.zoom >= 16)
})
