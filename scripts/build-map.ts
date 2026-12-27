import { readFileSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

const read = (file: string) => readFileSync(file, 'utf8')
const map = 'gpx/map/'
const vendor = 'node_modules/leaflet/'
const resources: Record<string, string> = {
  'vendor/LICENSE': read(vendor + 'LICENSE'),
  'vendor/leaflet.css': read(vendor + 'dist/leaflet.css'),
  'vendor/leaflet.js': read(vendor + 'dist/leaflet.js').split('//# sourceMappingURL=')[0],
  'style.css': read(map + 'style.css'),
  'map.js': stripTypeScriptTypes(read(map + 'map.ts')),
}
let page = read(map + 'map.html')
for (const [key, value] of Object.entries(resources)) page = page.replace('{{' + key + '}}', () => value)
writeFileSync(process.argv[2] ?? map + 'generated.html', page)
