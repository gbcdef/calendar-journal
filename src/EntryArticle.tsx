import { locale, t } from './i18n'
import { lazy, Suspense } from 'react'
import { Clock3, CloudSun, MapPin, Tags } from 'lucide-react'
import { displayDate, displayTime, week, type Item } from './shared'

const Body = lazy(() => import('./Body').then((m) => ({ default: m.Body })))

export type ArticleItem = Pick<
  Item,
  'id' | 'date' | 'zone' | 'place' | 'address' | 'text' | 'media' | 'tags' | 'temperature' | 'weather'
>

export function EntryArticle({ item, onTag }: { item: ArticleItem; onTag?: (tag: string) => void }) {
  return (
    <article>
      <div className="dateLine">
        <h1>{displayDate(item.date)}</h1>
        <span>{week(item.date)}</span>
      </div>
      <div className="context">
        <span title={item.zone}>
          <Clock3 />
          {displayTime(item.date)}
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
            {new Intl.NumberFormat(locale(), {
              style: 'unit',
              unit: 'celsius',
              maximumFractionDigits: 0,
            }).format(item.temperature)}{' '}
            {item.weather}
          </span>
        )}
      </div>
      <Suspense fallback={<div className="loading">{t('opening')}</div>}>
        <Body text={item.text} media={item.media} entryId={item.id} />
      </Suspense>
      {!item.text && !item.media.length && <p className="emptyText">{t('emptyEntryBody')}</p>}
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
