import { readdirSync } from 'node:fs'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vite'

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
    VitePWA({
      injectRegister: 'script-defer',
      manifest: {
        id: '/',
        name: '日迹 · Calendar Journal',
        short_name: '日迹',
        lang: 'zh-CN',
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
          { name: '新建日记', url: '/#/new', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        skipWaiting: true,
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
