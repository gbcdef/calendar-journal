import { readdirSync } from 'node:fs'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vite'
import { messages } from './src/messages.ts'

const publicAssets = new Set(['icon-180.png', 'icon-192.png', 'icon-512.png', 'journal.svg'])
for (const file of readdirSync(new URL('./public/', import.meta.url), { withFileTypes: true })) {
  if (!file.isFile() || !publicAssets.has(file.name)) {
    throw new Error('public/ 只允许项目的公开图标，请移出其他文件')
  }
}

export default defineConfig({
  envDir: false,
  envPrefix: [],
  plugins: [
    {
      name: 'journal-manifests',
      generateBundle() {
        for (const lang of ['zh', 'en']) {
          const zh = lang === 'zh'
          const manifest = {
            id: '/',
            name: messages.appName[zh ? 0 : 1],
            short_name: zh ? '日迹' : 'Journal',
            lang: zh ? 'zh-Hans' : 'en',
            display: 'standalone',
            start_url: '/',
            scope: '/',
            theme_color: '#f1f6fb',
            background_color: '#ffffff',
            icons: [
              { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
              { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
              { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
            ],
            shortcuts: [
              {
                name: messages.newEntry[zh ? 0 : 1],
                url: '/#/new',
                icons: [{ src: '/icon-192.png', sizes: '192x192' }],
              },
            ],
          }
          this.emitFile({
            type: 'asset',
            fileName: `journal-${lang}.webmanifest`,
            source: JSON.stringify(manifest),
          })
        }
      },
    },
    VitePWA({
      injectRegister: 'script-defer',
      manifest: false,
      workbox: {
        // Keep the active editor's lazy chunks available until its tabs close.
        skipWaiting: false,
        clientsClaim: true,
        globPatterns: ['index.html', 'assets/*.js', 'assets/*.css', '*.png', '*.svg', '*.webmanifest'],
        navigateFallback: '/index.html',
        navigateFallbackAllowlist: [/^\/(?:index\.html)?$/],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  server: {
    host: '127.0.0.1',
    proxy: { '/api': 'http://127.0.0.1:8080' },
    fs: {
      deny: [
        '.env*',
        '*.{crt,pem}',
        '**/.git/**',
        '**/*.zip',
        '**/Export-DayOne/**',
        '**/data/**',
        '**/initial-password',
        '**/*.{sqlite,sqlite3,gpx,kml,kmz,apk,aab,log,key,p12,pfx,jks,keystore}',
        '**/*.sqlite-*',
        '**/*.sqlite3-*',
        '**/*release.properties',
        '**/*signing.properties',
        '**/key.properties',
      ],
    },
  },
})
