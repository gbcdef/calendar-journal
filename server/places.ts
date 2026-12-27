import { nearPlace, type Language } from './locale.ts'
import { join } from 'node:path'
import { choose, openIndex, point, type Point, type Candidate } from './nearby.ts'
import { root, db } from './model.ts'
import { createRequire } from 'node:module'
import { z } from 'zod'
import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon'
import type { Feature, MultiPolygon, Polygon } from 'geojson'
import cities from 'city-timezones'
import timezone from '@photostructure/tz-lookup'

export const locationInput = point.extend({
  placeName: z.string().trim().min(1).max(240),
  address: z.string().trim().max(320).optional(),
  localityName: z.string().trim().max(120).optional(),
})
export type { Point } from './nearby.ts'
export type Place = z.infer<typeof locationInput>

type Area = Feature<Polygon | MultiPolygon, { name: string; id?: string }>
const maps: {
  ChinaData: { features: Area[] }
  ProvinceData: Record<string, { features: Area[] }>
} = createRequire(import.meta.url)('china-map-geojson')
const provinces = new Map(maps.ChinaData.features.map(({ properties: p }) => [p.id, p.name]))
const areas = Object.values(maps.ProvinceData).flatMap((m) => m.features)

// Keep reverse geocoding on this server. Never replace the original GPS with a city centroid.
function localName({ latitude, longitude }: Point, language: Language) {
  if (longitude >= 73 && longitude <= 136 && latitude >= 3 && latitude <= 54) {
    const area = areas.find((a) => booleanPointInPolygon([longitude, latitude], a))
    if (area) {
      const prefix = String(area.id).slice(0, 2)
      const province = provinces.get(prefix)
      const city = area.properties.name
      if (province && ['11', '12', '31', '50'].includes(prefix))
        return { placeName: province + '市' + city, localityName: province + '市' }
      return { placeName: city, localityName: city }
    }
  }
  // Outside the local polygons, label only nearby towns and make approximation explicit.
  let distance = 25
  let nearest: (typeof cities.cityMapping)[number] | undefined
  const scale = Math.cos((latitude * Math.PI) / 180)
  for (const city of cities.cityMapping) {
    if (Math.abs(city.lat - latitude) > 0.23) continue
    const dx = Math.abs(city.lng - longitude)
    const km = 111.2 * Math.hypot(city.lat - latitude, Math.min(dx, 360 - dx) * scale)
    if (km < distance) {
      distance = km
      nearest = city
    }
  }
  if (nearest) return { placeName: nearPlace(nearest.city, language), localityName: nearest.city }
}

export const lookup = point.extend({ accuracy: z.number().nonnegative().optional() })
const nearby = openIndex(join(root, 'places.sqlite'))

// Private labels from this account are optional choices only. Never turn a
// nearby historical entry into the default, or snap the GPS to an old point.
function recent(owner: number, p: Point): Candidate[] {
  const dx = Math.cos((p.latitude * Math.PI) / 180)
  const rows = db
    .prepare(
      `SELECT json_extract(raw,'$.location.latitude') lat,
    json_extract(raw,'$.location.longitude') lon,json_extract(raw,'$.location.placeName') name
    FROM entries WHERE deleted_at IS NULL AND owner=? AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?
    ORDER BY local DESC LIMIT 100`,
    )
    .all(
      owner,
      p.latitude - 0.001,
      p.latitude + 0.001,
      p.longitude - 0.001 / Math.max(0.01, dx),
      p.longitude + 0.001 / Math.max(0.01, dx),
    )
  const out: Candidate[] = []
  for (const { lat, lon, name } of rows) {
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 120 ||
      name.endsWith('附近') ||
      name.startsWith('Near ') ||
      /^[0-9., -]+$/.test(name)
    )
      continue
    const metres = Math.round(
      111320 * Math.hypot(Number(lat) - p.latitude, (Number(lon) - p.longitude) * dx),
    )
    if (metres <= 80) out.push({ kind: 'journal', name, metres, inside: false })
  }
  return out
}
export function resolvePlace(p: z.infer<typeof lookup>, owner: number, language: Language = 'zh') {
  const area = localName(p, language)
  const { title, road, choices } = choose([...(nearby?.(p) ?? []), ...recent(owner, p)], p.accuracy, language)
  const address = [area?.placeName, road].filter(Boolean).join(language === 'zh' ? '' : ', ') || undefined
  return {
    ...area,
    placeName: title ?? area?.placeName,
    address,
    choices,
    zone: timezone(p.latitude, p.longitude),
  }
}
