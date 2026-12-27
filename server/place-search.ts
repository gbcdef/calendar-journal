import type { Language } from './locale.ts'
import { JournalError } from './messages.ts'
import { z } from 'zod'
import { point, type Point } from './nearby.ts'
import type { Place } from './places.ts'

export const searchInput = z.object({ query: z.string().trim().min(1).max(160), near: point.optional() })
type Search = z.infer<typeof searchInput>
export type PlaceMatch = Place & { region: string; zoom: number }

const feature = z.object({
  geometry: z.object({ coordinates: z.tuple([point.shape.longitude, point.shape.latitude]) }),
  properties: z.object({
    name: z.string().optional(),
    street: z.string().optional(),
    housenumber: z.string().optional(),
    country: z.string().optional(),
    countrycode: z.string().optional(),
    state: z.string().optional(),
    county: z.string().optional(),
    city: z.string().optional(),
    district: z.string().optional(),
    locality: z.string().optional(),
    type: z.string().optional(),
    extent: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
  }),
})
const countries = {
  zh: new Intl.DisplayNames(['zh-CN'], { type: 'region' }),
  en: new Intl.DisplayNames(['en'], { type: 'region' }),
}
// Some Chinese OSM features carry an ISO subdivision code instead of a province name.
const chinaStates: Record<string, [string, string]> = {
  AH: ['安徽省', 'Anhui'],
  BJ: ['北京市', 'Beijing'],
  CQ: ['重庆市', 'Chongqing'],
  FJ: ['福建省', 'Fujian'],
  GD: ['广东省', 'Guangdong'],
  GS: ['甘肃省', 'Gansu'],
  GX: ['广西壮族自治区', 'Guangxi'],
  GZ: ['贵州省', 'Guizhou'],
  HA: ['河南省', 'Henan'],
  HB: ['湖北省', 'Hubei'],
  HE: ['河北省', 'Hebei'],
  HI: ['海南省', 'Hainan'],
  HL: ['黑龙江省', 'Heilongjiang'],
  HN: ['湖南省', 'Hunan'],
  JL: ['吉林省', 'Jilin'],
  JS: ['江苏省', 'Jiangsu'],
  JX: ['江西省', 'Jiangxi'],
  LN: ['辽宁省', 'Liaoning'],
  NM: ['内蒙古自治区', 'Inner Mongolia'],
  NX: ['宁夏回族自治区', 'Ningxia'],
  QH: ['青海省', 'Qinghai'],
  SC: ['四川省', 'Sichuan'],
  SD: ['山东省', 'Shandong'],
  SH: ['上海市', 'Shanghai'],
  SN: ['陕西省', 'Shaanxi'],
  SX: ['山西省', 'Shanxi'],
  TJ: ['天津市', 'Tianjin'],
  XJ: ['新疆维吾尔自治区', 'Xinjiang'],
  XZ: ['西藏自治区', 'Tibet'],
  YN: ['云南省', 'Yunnan'],
  ZJ: ['浙江省', 'Zhejiang'],
}
type Properties = z.infer<typeof feature>['properties']
const defaultZoom: Record<string, number> = {
  country: 5,
  state: 7,
  county: 10,
  city: 11,
  district: 13,
  locality: 15,
  street: 16,
}
function mapZoom(p: Properties, latitude: number) {
  if (p.extent) {
    const [west, north, east, south] = p.extent
    const scale = Math.max(0.05, Math.cos((latitude * Math.PI) / 180))
    const span = Math.max(Math.abs(east - west), Math.abs(north - south) / scale)
    // Fit the longer edge inside roughly 240 logical pixels on a phone.
    if (span > 0) return Math.max(2, Math.min(18, Math.floor(Math.log2((360 * 240) / (256 * span)))))
  }
  return defaultZoom[p.type ?? ''] ?? 17
}
function kilometres(a: Point, b: Point) {
  const rad = Math.PI / 180
  const h =
    Math.sin(((a.latitude - b.latitude) * rad) / 2) ** 2 +
    Math.cos(a.latitude * rad) *
      Math.cos(b.latitude * rad) *
      Math.sin(((a.longitude - b.longitude) * rad) / 2) ** 2
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)))
}
const compact = (s: string) => s.toLowerCase().replace(/[\s，,·]/g, '')

export function placeMatches(input: Search, features: unknown[], language: Language = 'zh') {
  const query = compact(input.query)
  const ranked: { item: PlaceMatch; score: number }[] = []
  for (const [index, value] of features.entries()) {
    const parsed = feature.safeParse(value)
    if (!parsed.success) continue
    const { geometry, properties: p } = parsed.data
    const [longitude, latitude] = geometry.coordinates
    const house =
      p.housenumber && language === 'zh' && p.countrycode === 'CN' && /^\d+$/.test(p.housenumber)
        ? p.housenumber + '号'
        : p.housenumber
    const street = [p.street, house].filter(Boolean).join(p.countrycode === 'CN' ? '' : ' ')
    const name = p.name?.trim()
    const placeName = (name && name !== house ? name : street).slice(0, 240)
    if (!placeName) continue
    const country =
      p.country ??
      (p.countrycode && /^[A-Z]{2}$/.test(p.countrycode) ? countries[language].of(p.countrycode) : undefined)
    const state =
      p.countrycode === 'CN' && p.state
        ? (chinaStates[p.state.replace(/^CN-/, '')]?.[language === 'zh' ? 0 : 1] ?? p.state)
        : p.state
    const areas = [country, state, p.city, p.county, p.district, p.locality]
    const region = [...new Set(areas.filter(Boolean))].join(' · ')
    const address = [region, street && street !== placeName ? street : '']
      .filter(Boolean)
      .join(' · ')
      .slice(0, 320)
    const item = {
      placeName,
      region,
      address,
      latitude,
      longitude,
      localityName: p.city?.slice(0, 120),
      zoom: mapZoom(p, latitude),
    }
    // Preserve exact venue and house-number matches when searching for a trip abroad.
    const match = compact(placeName)
    const exactStreet = house && p.street && query.includes(compact(street))
    const relevance = exactStreet
      ? 5
      : query === match
        ? 3
        : query.includes(match) || match.includes(query)
          ? 1.5
          : 0
    const proximity = input.near ? 3.5 / (1 + kilometres(input.near, item) / 35) : 0
    ranked.push({ item, score: relevance + proximity - index * 0.08 })
  }
  const matches: PlaceMatch[] = []
  for (const { item } of ranked.sort((a, b) => b.score - a.score)) {
    if (
      matches.some(
        (m) =>
          m.placeName === item.placeName &&
          (kilometres(m, item) < 0.25 ||
            (item.address && m.address === item.address && kilometres(m, item) < 1)),
      )
    )
      continue
    matches.push(item)
    if (matches.length === 10) break
  }
  return matches
}

export function photonUrl({ query, near }: Search) {
  const url = new URL('https://photon.komoot.io/api/')
  // Photon tokenizes an unspaced Chinese postal address poorly.
  const words = query
    .replace(/([\p{Script=Han}]{2,}?[省市县区])(?=[\p{Script=Han}\d])/gu, '$1 ')
    .replace(/(路|街|道|巷)(?=\d)/g, '$1 ')
  url.searchParams.set('q', words)
  url.searchParams.set('limit', '30')
  url.searchParams.set('lang', 'default')
  if (near) {
    // Only a coarse regional bias leaves the server. Exact distance is computed here.
    url.searchParams.set('lat', String(Math.round(near.latitude * 4) / 4))
    url.searchParams.set('lon', String(Math.round(near.longitude * 4) / 4))
    url.searchParams.set('location_bias_scale', '0.4')
  }
  return url
}

export async function searchPlaces(input: Search, language: Language) {
  try {
    const response = await fetch(photonUrl(input), {
      headers: {
        'User-Agent': 'CalendarJournal/1.5 (personal journal place search)',
      },
      signal: AbortSignal.timeout(8500),
    })
    if (!response.ok) throw Error('Photon unavailable')
    const { features } = z.object({ features: z.array(z.unknown()) }).parse(await response.json())
    return placeMatches(input, features, language)
  } catch {
    throw new JournalError('placeSearchUnavailable', 503)
  }
}
