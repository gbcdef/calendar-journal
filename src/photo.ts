import { parse } from 'exifr'
import { DateTime } from 'luxon'
import type { Point } from '../server/places.ts'

type Metadata = { date?: string; offset?: string; gps?: Point }
const cache = new WeakMap<File, Promise<Metadata>>()
type Tags = Record<string, unknown>
function point(tags: Tags): Point | undefined {
  const { latitude, longitude } = tags
  if (
    typeof latitude === 'number' &&
    Math.abs(latitude) <= 90 &&
    typeof longitude === 'number' &&
    Math.abs(longitude) <= 180
  )
    return { latitude, longitude }
}

// Some cameras save another TIFF in a JPEG application segment or embedded JPEG.
// Accept only metadata for the same exposure, never borrow a location from another file.
async function embeddedGps(file: File, primary: Tags): Promise<Point | undefined> {
  if (!primary.DateTimeOriginal || !primary.Model || !(primary.GPSLatitude || primary.GPSLongitude))
    return
  const signature = [0x45, 0x78, 0x69, 0x66, 0, 0]
  const block = 256 * 1024
  for (let start = 0; start < file.size; start += block) {
    const bytes = new Uint8Array(
      await file.slice(start, start + block + signature.length - 1).arrayBuffer(),
    )
    if (!start && !(bytes[0] === 255 && bytes[1] === 216)) return
    for (
      let i = bytes.indexOf(signature[0]);
      i >= 0 && i < block;
      i = bytes.indexOf(signature[0], i + 1)
    ) {
      if (!signature.every((v, j) => bytes[i + j] === v)) continue
      const tag = start + i
      if (tag < 4) continue
      const header = new Uint8Array(await file.slice(tag - 4, tag).arrayBuffer())
      if (header[0] !== 255 || header[1] < 0xe0 || header[1] > 0xef) continue
      const length = header[2] * 256 + header[3]
      if (length < 16) continue
      const chunk = await file.slice(tag + signature.length, tag + length - 2).arrayBuffer()
      try {
        const tags = await parse(chunk, { reviveValues: false, ifd1: false })
        if (
          tags &&
          tags.DateTimeOriginal === primary.DateTimeOriginal &&
          tags.Model === primary.Model &&
          tags.Make === primary.Make &&
          point(tags)
        )
          return point(tags)
      } catch {
        /* Not every signature begins a readable TIFF. */
      }
    }
  }
}
async function read(file: File): Promise<Metadata> {
  try {
    const tags: Record<string, unknown> | undefined = await parse(file, {
      reviveValues: false,
      ifd1: false,
      exif: { pick: ['DateTimeOriginal', 'OffsetTimeOriginal', 'CreateDate', 'OffsetTimeDigitized'] },
      gps: true,
    })
    if (!tags) return {}
    const raw = tags.DateTimeOriginal ?? tags.CreateDate
    const offset = tags.DateTimeOriginal ? tags.OffsetTimeOriginal : tags.OffsetTimeDigitized
    const date =
      typeof raw === 'string'
        ? DateTime.fromFormat(raw.trim(), 'yyyy:MM:dd HH:mm:ss', { zone: 'utc' })
        : null
    return {
      date: date?.isValid && date.year > 0 ? date.toFormat("yyyy-MM-dd'T'HH:mm:ss") : undefined,
      offset:
        typeof offset === 'string' && /^[+-](?:0\d|1[0-4]):[0-5]\d$/.test(offset) ? offset : undefined,
      gps: point(tags) ?? (await embeddedGps(file, tags)),
    }
  } catch {
    // An untagged or unsupported image is still a valid attachment.
    return {}
  }
}
export function metadata(file: File) {
  let result = cache.get(file)
  if (!result) {
    result = read(file)
    cache.set(file, result)
  }
  return result
}

// EXIF times are wall-clock values. Respect a recorded UTC offset across trips.
export function capture(meta: Metadata, journalZone: string, gpsZone?: string) {
  if (!meta.date) return
  const zone = gpsZone ?? journalZone
  if (!meta.offset) return { date: meta.date, zone }
  const instant = DateTime.fromISO(meta.date + meta.offset, { setZone: true })
  if (!instant.isValid) return { date: meta.date, zone }
  const offset = instant.offset / 60
  const fixed = Number.isInteger(offset)
    ? 'Etc/GMT' + (offset > 0 ? '-' : '+') + Math.abs(offset)
    : undefined
  for (const candidate of [zone, journalZone, fixed]) {
    if (candidate && instant.setZone(candidate).offset === instant.offset)
      return { date: meta.date, zone: candidate }
  }
  return { date: instant.setZone(journalZone).toFormat("yyyy-MM-dd'T'HH:mm:ss"), zone: journalZone }
}
