import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import breaks from 'remark-breaks'
import { lazy, Suspense } from 'react'
import { layout } from '../server/moments.ts'
import type { Item } from './shared'
const Media = lazy(() => import('./Media').then((m) => ({ default: m.Media })))
export function Body({
  text,
  media,
  entryId = 0,
}: {
  text: string
  media: Item['media']
  entryId?: number
}) {
  return (
    <div className="story">
      {layout(text, media).map((part, i) =>
        part.type === 'text' ? (
          <Paragraph key={i} text={part.text} />
        ) : (
          <Suspense key={i} fallback={<div className="missing">正在加载媒体…</div>}>
            <Media item={{ id: entryId, media: part.items }} />
          </Suspense>
        ),
      )}
    </div>
  )
}
function Paragraph({ text }: { text: string }) {
  return (
    <div className="prose">
      <Markdown
        remarkPlugins={[gfm, breaks]}
        skipHtml
        components={{
          a: ({ children, href }) => (
            <a rel="noreferrer noopener" target="_blank" href={href}>
              {children}
            </a>
          ),
          img: ({ src, alt }) => (
            <a
              rel="noreferrer noopener"
              target="_blank"
              href={typeof src === 'string' ? src : undefined}
            >
              {alt || '外部图片'}
            </a>
          ),
        }}
      >
        {text}
      </Markdown>
    </div>
  )
}
