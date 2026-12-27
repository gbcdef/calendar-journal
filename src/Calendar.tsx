import { count, locale, t, useLanguage } from './i18n'
import { useRef, useState, useMemo, useLayoutEffect, memo, type MutableRefObject } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { DayPicker } from 'react-day-picker'
import { enUS, zhCN } from 'react-day-picker/locale'
import { day, displayDate, displayMonth, thumb, week, type Summary } from './shared'
import { ChevronLeft, ChevronRight } from 'lucide-react'

type Props = {
  items: Summary[]
  month: Date
  change: (month: Date) => void
  choose: (date: string) => void
  selected?: string
}
const serial = (d: Date) => d.getFullYear() * 12 + d.getMonth()
const asDate = (n: number) => new Date(Math.floor(n / 12), n % 12, 1)
const offset = (n: number) => (asDate(n).getDay() + 6) % 7
const days = (n: number) => new Date(Math.floor(n / 12), (n % 12) + 1, 0).getDate()
function Jump({
  value,
  onChange,
  start,
  end,
}: {
  value: number
  onChange: (v: number) => void
  start: number
  end: number
}) {
  const y = Math.floor(value / 12),
    m = value % 12
  return (
    <div className="jump">
      <select aria-label={t('year')} value={y} onChange={(e) => onChange(+e.target.value * 12 + m)}>
        {Array.from({ length: end - start + 1 }, (_, i) => (
          <option key={i} value={end - i}>
            {t('yearOption', { year: end - i })}
          </option>
        ))}
      </select>
      <select aria-label={t('month')} value={m} onChange={(e) => onChange(y * 12 + +e.target.value)}>
        {Array.from({ length: 12 }, (_, i) => (
          <option key={i} value={i}>
            {new Date(2000, i, 1).toLocaleDateString(locale(), { month: 'long' })}
          </option>
        ))}
      </select>
    </div>
  )
}
export const Mini = memo(function Mini({ items, month, change, selected, choose }: Props) {
  const { language } = useLanguage()
  const logged = useMemo(() => new Set(items.map((e) => e.date.slice(0, 10))), [items])
  const n = serial(month)
  return (
    <div className="mini">
      <div className="calHead">
        <button title={t('previousMonth')} onClick={() => change(asDate(n - 1))}>
          <ChevronLeft />
        </button>
        <Jump
          value={n}
          start={Math.min(1900, month.getFullYear())}
          end={Math.max(new Date().getFullYear() + 5, month.getFullYear())}
          onChange={(i) => change(asDate(i))}
        />
        <button title={t('nextMonth')} onClick={() => change(asDate(n + 1))}>
          <ChevronRight />
        </button>
      </div>
      <DayPicker
        locale={language === 'zh' ? zhCN : enUS}
        mode="single"
        weekStartsOn={1}
        hideNavigation
        month={month}
        onMonthChange={change}
        selected={selected ? new Date(selected.slice(0, 10) + 'T12:00') : undefined}
        onSelect={(_, d) => choose(day(d))}
        modifiers={{ logged: (d) => logged.has(day(d)) }}
        modifiersClassNames={{ logged: 'logged' }}
        formatters={{ formatWeekdayName: (d) => week(day(d), 'short') }}
        labels={{
          labelGrid: (d) => displayMonth(day(d)),
          labelDayButton: (d, modifiers) =>
            [
              displayDate(day(d)),
              week(day(d)),
              modifiers.today && t('today'),
              modifiers.selected && t('selectedDate'),
              modifiers.logged && t('hasEntries'),
            ]
              .filter(Boolean)
              .join(', '),
        }}
      />
    </div>
  )
})
type Group = { count: number; photo?: string }
const Month = memo(function Month({
  n,
  groups,
  height,
  choose,
}: {
  n: number
  groups: Map<string, Group>
  height: number
  choose: Props['choose']
}) {
  useLanguage()
  const today = day(new Date()),
    prefix = day(asDate(n)).slice(0, 8)
  return (
    <section data-month={prefix.slice(0, 7)}>
      <h3>{displayMonth(day(asDate(n)))}</h3>
      <div className="dates" style={{ gridAutoRows: height - 5 }}>
        {Array.from({ length: days(n) }, (_, i) => {
          const date = prefix + String(i + 1).padStart(2, '0')
          const data = groups.get(date)
          return (
            <div
              key={date}
              style={!i ? { gridColumnStart: offset(n) + 1 } : undefined}
              className={'cell ' + (data ? 'logged ' : '') + (today === date ? 'rdp-today' : '')}
            >
              <button
                aria-label={
                  displayDate(date) + (data ? ', ' + count('oneEntry', 'manyEntries', data.count) : '')
                }
                className={'rdp-day_button ' + (data?.photo ? 'hasPhoto' : '')}
                onClick={() => choose(date)}
              >
                {data?.photo && <img loading="lazy" decoding="async" src={data.photo} alt="" />}
                <span>{i + 1}</span>
                {data && <small>{count('oneEntry', 'manyEntries', data.count)}</small>}
              </button>
            </div>
          )
        })}
      </div>
    </section>
  )
})
export type Position = { month: number; inset: number }
type ScrollProps = Pick<Props, 'items' | 'month' | 'choose'> & {
  position: MutableRefObject<Position | null>
}
export default function Calendar(props: ScrollProps) {
  const host = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(0)
  useLayoutEffect(() => {
    const el = host.current!
    const resize = () => setHeight(Math.min(134, Math.max(63, Math.round((el.clientWidth - 16) / 8))))
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return (
    <div className="calendar" ref={host}>
      {height > 0 && <MonthWindow key={height} height={height} {...props} />}
    </div>
  )
}
function MonthWindow({ items, month, choose, position, height }: ScrollProps & { height: number }) {
  const scroller = useRef<HTMLDivElement>(null)
  const groups = useMemo(() => {
    const g = new Map<string, Group>()
    for (const e of items) {
      const key = e.date.slice(0, 10),
        d = g.get(key) || { count: 0 }
      d.count++
      d.photo ??= thumb(e)
      g.set(key, d)
    }
    return g
  }, [items])
  const start = items.reduce((y, e) => Math.min(y, +e.date.slice(0, 4)), 1900)
  const end = items.reduce((y, e) => Math.max(y, +e.date.slice(0, 4)), new Date().getFullYear() + 10)
  const first = start * 12

  const initial = useRef(position.current || { month: serial(month), inset: 0 })

  const sizes = useMemo(
    () =>
      Array.from(
        { length: (end - start + 1) * 12 },
        (_, i) => 48 + height * Math.ceil((offset(first + i) + days(first + i)) / 7),
      ),
    [height, end, start, first],
  )
  const v = useVirtualizer({
    count: sizes.length,
    getScrollElement: () => scroller.current,
    estimateSize: (i) => sizes[i],
    overscan: 1,
    initialOffset: () =>
      sizes.slice(0, initial.current.month - first).reduce((a, b) => a + b, initial.current.inset),
  })
  const rows = v.getVirtualItems()
  const top = rows.find((r) => r.end > (v.scrollOffset || 0) + 1)
  const visible = top ? first + top.index : initial.current.month
  const [target, seek] = useState<number>()
  useLayoutEffect(() => {
    if (target === undefined) return
    const t = setTimeout(() => seek(undefined), 300)
    return () => clearTimeout(t)
  }, [target])
  function jump(n: number, inset = 0) {
    seek(n)
    const index = Math.max(0, Math.min(n - first, sizes.length - 1))
    v.scrollToOffset(sizes.slice(0, index).reduce((a, b) => a + b, Math.min(sizes[index] - 1, inset)))
  }
  useLayoutEffect(() => {
    if (target !== undefined && visible === target) seek(undefined)
    if (top && scroller.current && Math.abs(scroller.current.scrollTop - (v.scrollOffset || 0)) < 2)
      position.current = { month: visible, inset: Math.max(0, scroller.current.scrollTop - top.start) }
  })
  return (
    <>
      <div className="monthTools">
        <Jump value={target ?? visible} start={start} end={end} onChange={(n) => jump(n)} />
        <button onClick={() => jump(serial(new Date()))}>{t('today')}</button>
      </div>
      <div className="weekdays">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i}>{week('2024-01-0' + (i + 1), 'short')}</span>
        ))}
      </div>
      <div className="scroll months" ref={scroller}>
        <div className="virtual" style={{ height: v.getTotalSize() }}>
          {rows.map((r) => (
            <div
              key={r.index}
              className="virtualRow"
              style={{ height: r.size, transform: 'translateY(' + r.start + 'px)' }}
            >
              <Month n={first + r.index} groups={groups} height={height} choose={choose} />
            </div>
          ))}
        </div>
      </div>
    </>
  )
}
