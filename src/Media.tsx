import { t } from './i18n'
import { useState } from 'react'
import { RowsPhotoAlbum } from 'react-photo-album'
import Lightbox from 'yet-another-react-lightbox'
import Zoom from 'yet-another-react-lightbox/plugins/zoom'
import Download from 'yet-another-react-lightbox/plugins/download'
import 'react-photo-album/rows.css'
import 'yet-another-react-lightbox/styles.css'
import { FileText, ImageOff, Music2, Download as Save } from 'lucide-react'
import type { Item } from './shared'
export function Media({ item }: { item: Pick<Item, 'id' | 'media'> }) {
  const [index, show] = useState(-1)
  const photos = item.media
    .filter((m) => m.kind === 'photos' && m.src)
    .map((m) => ({ src: m.thumb!, width: m.width, height: m.height, original: m.src! }))
  if (!item.media.length) return null
  return (
    <div className="media">
      {photos.length > 0 &&
        (photos.length <= 3 ? (
          <div className={'mosaic n' + photos.length}>
            {photos.map((p, i) => (
              <button key={i} title={t('viewOriginal')} onClick={() => show(i)}>
                <img loading="lazy" decoding="async" src={p.src} alt={t('photoNumber', { count: i + 1 })} />
              </button>
            ))}
          </div>
        ) : (
          <RowsPhotoAlbum
            photos={photos.map((p, i) => ({ ...p, alt: t('photoNumber', { count: i + 1 }) }))}
            componentsProps={{ image: { loading: 'lazy', decoding: 'async' } }}
            spacing={5}
            targetRowHeight={210}
            rowConstraints={{ maxPhotos: 4 }}
            onClick={({ index }) => show(index)}
          />
        ))}
      {item.media.map((m, i) =>
        !m.src ? (
          <div className="missing" key={i}>
            <ImageOff />
            {t('attachmentMissing')}
          </div>
        ) : m.kind === 'videos' ? (
          <video
            aria-label={t('video')}
            controls
            key={m.src}
            preload="metadata"
            poster={m.thumb}
            src={m.src}
            playsInline
          />
        ) : m.kind === 'audios' ? (
          <div className="audio" key={m.src}>
            <Music2 />
            <audio aria-label={t('audio')} controls preload="metadata" src={m.src} />
            <a href={m.src} download="audio.m4a" title={t('downloadRecording')}>
              <Save />
            </a>
          </div>
        ) : m.kind === 'pdfAttachments' ? (
          <a key={i} href={m.src}>
            <FileText />
            {t('downloadPdf')}
          </a>
        ) : null,
      )}
      {index >= 0 && (
        <Lightbox
          open
          close={() => show(-1)}
          index={index}
          plugins={[Zoom, Download]}
          labels={{
            Close: t('close'),
            Next: t('lightboxNext'),
            Previous: t('lightboxPrevious'),
            Download: t('lightboxDownload'),
            'Zoom in': t('zoomIn'),
            'Zoom out': t('zoomOut'),
          }}
          carousel={{ finite: photos.length === 1 }}
          slides={photos.map((p, i) => ({
            alt: t('photoNumber', { count: i + 1 }),
            src: p.original,
            download: { url: p.original, filename: 'journal-' + item.id + '.jpg' },
          }))}
        />
      )}
    </div>
  )
}
