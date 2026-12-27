import { lazy, Suspense } from 'react'
import { Clock3, CloudSun, MapPin, Tags } from 'lucide-react'
import { chinese, week, type Item } from './shared'

const Body = lazy(() => import('./Body').then((m) => ({ default: m.Body })))

export type ArticleItem = Pick<
  Item,
  'id' | 'date' | 'zone' | 'place' | 'address' | 'text' | 'media' | 'tags' | 'temperature' | 'weather'
>

export function EntryArticle({ item, onTag }: { item: ArticleItem; onTag?: (tag: string) => void }) {
  return (
    <article>
      <div className="dateLine">
        <h1>{chinese(item.date)}</h1>
        <span>{week(item.date)}</span>
      </div>
      <div className="context">
        <span title={item.zone}>
          <Clock3 />
          {item.date.slice(11, 16)}
        </span>
        {item.place && (
          <span title={item.address}>
            <MapPin />
            {item.place}
          </span>
        )}
        {item.temperature != null && (
          <span>
            <CloudSun />
            {Math.round(item.temperature)}°C {item.weather}
          </span>
        )}
      </div>
      <Suspense fallback={<div className="loading">正在打开…</div>}>
        <Body text={item.text} media={item.media} entryId={item.id} />
      </Suspense>
      {!item.text && !item.media.length && <p className="emptyText">这篇日记没有正文或附件</p>}
      {item.tags.length > 0 && (
        <div className="tags">
          <Tags />
          {item.tags.map((tag) =>
            onTag ? (
              <button key={tag} onClick={() => onTag(tag)}>
                {tag}
              </button>
            ) : (
              <span key={tag}>{tag}</span>
            ),
          )}
        </div>
      )}
    </article>
  )
}
