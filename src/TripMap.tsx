import { language, t, useLanguage } from './i18n'
import { useLayoutEffect, useMemo, useRef } from 'react'

export function TripMap({ src }: { src: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const current = useLanguage().language
  const source = useMemo(() => {
    const url = new URL(src, location.href)
    url.searchParams.set('lang', language())
    return url.href
  }, [src])
  function sendLanguage() {
    frame.current?.contentWindow?.postMessage({ type: 'journal-map-language', lang: language() }, '*')
  }
  useLayoutEffect(sendLanguage, [current])
  useLayoutEffect(() => {
    const controller = new AbortController()
    async function tile(event: MessageEvent) {
      if (
        event.source !== frame.current?.contentWindow ||
        event.origin !== 'null' ||
        event.data?.type !== 'journal-osm-tile'
      )
        return
      const port = event.ports[0]
      if (!port) return
      const { z, x, y } = event.data
      try {
        if (
          ![z, x, y].every(Number.isInteger) ||
          z < 0 ||
          z > 19 ||
          x < 0 ||
          y < 0 ||
          x >= 2 ** z ||
          y >= 2 ** z
        )
          return
        const response = await fetch(`https://tile.openstreetmap.org/${z}/${x}/${y}.png`, {
          credentials: 'omit',
          referrerPolicy: 'strict-origin',
          redirect: 'error',
          signal: controller.signal,
        })
        if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'image/png')
          throw new Error(t('basemapUnavailable'))
        port.postMessage(await response.blob())
      } catch {
        port.postMessage(null)
      } finally {
        port.close()
      }
    }
    window.addEventListener('message', tile)
    return () => {
      window.removeEventListener('message', tile)
      controller.abort()
    }
  }, [src])
  return (
    <iframe ref={frame} title={t('tripMap')} sandbox="allow-scripts" src={source} onLoad={sendLanguage} />
  )
}
