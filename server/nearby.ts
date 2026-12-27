import { nearPlace, type Language } from './locale.ts'
import { DatabaseSync } from 'node:sqlite'
import { existsSync } from 'node:fs'
import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon'
import { z } from 'zod'

export const point = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
})
export type Point = z.infer<typeof point>

// OSM's native integer precision. Coordinates in the R-tree are WGS84, as are
// EXIF GPS and the Geolocation API. Distances are local, in metres.
const unit = 1e7
const radius = 200
type XY = [number, number]
type FeatureKind = 'road' | 'mall' | 'residential' | 'site' | 'poi' | 'village'
type Row = { name: string; kind: FeatureKind; geometry: string }
export type Candidate = { name: string; kind: FeatureKind | 'journal'; metres: number; inside: boolean }

function distance(points: XY[], x: number, y: number, scale: number) {
  let best = Infinity
  let ax = 0,
    ay = 0
  for (let i = 0; i < points.length; i++) {
    const bx = (points[i][0] - x) * scale,
      by = ((points[i][1] - y) * 111320) / unit
    if (i === 0) best = bx * bx + by * by
    else {
      const dx = bx - ax,
        dy = by - ay
      const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)))
      best = Math.min(best, (ax + t * dx) ** 2 + (ay + t * dy) ** 2)
    }
    ax = bx
    ay = by
  }
  return Math.sqrt(best)
}

export function openIndex(file: string) {
  if (!existsSync(file)) return
  const db = new DatabaseSync(file, { readOnly: true })
  const find = db.prepare(`SELECT f.name, f.kind, f.geometry FROM boxes b
    JOIN features f ON f.id=b.id WHERE b.east>=? AND b.west<=? AND b.north>=? AND b.south<=?`)
  return (p: Point) => {
    const x = Math.round(p.longitude * unit),
      y = Math.round(p.latitude * unit)
    const scale = (Math.max(0.01, Math.cos((p.latitude * Math.PI) / 180)) * 111320) / unit
    const dx = radius / scale,
      dy = (radius * unit) / 111320
    const rows = find.all(x - dx, x + dx, y - dy, y + dy) as Row[]
    const candidates: Candidate[] = []
    for (const { name, kind, geometry } of rows) {
      const path = JSON.parse(geometry) as XY[]
      const inside =
        kind !== 'road' &&
        path.length > 3 &&
        booleanPointInPolygon([x, y], { type: 'Polygon', coordinates: [path] })
      const metres = inside ? 0 : Math.round(distance(path, x, y, scale))
      if (metres <= radius) candidates.push({ kind, name, metres, inside })
    }
    return candidates
  }
}

const rank = { mall: 0, residential: 1, site: 2, poi: 3, road: 4, village: 5, journal: 6 }
export function choose(candidates: Candidate[], accuracy = 0, language: Language = 'zh') {
  const ordered = candidates.sort(
    (a, b) =>
      Number(a.kind === 'journal') - Number(b.kind === 'journal') ||
      Number(b.inside) - Number(a.inside) ||
      a.metres - b.metres ||
      rank[a.kind] - rank[b.kind],
  )
  const seen = new Set<string>()
  const names = ordered.filter((c) => {
    if (seen.has(c.name)) return false
    seen.add(c.name)
    return true
  })
  const street = names.find((c) => c.kind === 'road' && c.metres <= 90)
  const building = names.find((c) => c.inside && c.kind !== 'village')
  const near = names.find((c) => c.kind !== 'road' && c.kind !== 'journal' && c.metres <= 45)
  const best = accuracy > 120 ? undefined : (building ?? street ?? near)
  // Do not silently assign the nearest shop as the actual venue.
  const title = best && (best.inside || best.kind === 'road' ? best.name : nearPlace(best.name, language))
  const selected = new Set<Candidate>()
  for (const c of [
    best,
    street,
    names.find((c) => c.kind === 'journal'),
    names.find((c) => c.kind === 'mall'),
    names.find((c) => c.kind === 'residential'),
    ...names,
  ]) {
    if (c) selected.add(c)
    if (selected.size >= 10) break
  }
  return { title, road: accuracy > 120 ? undefined : street?.name, choices: [...selected] }
}
