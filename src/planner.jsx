import React from 'react'
import {
  IconCalendarMonth,
  IconHome,
  IconListCheck,
  IconSettings,
  IconChevronLeft,
  IconChevronRight,
  IconCheck,
  IconPlus,
  IconClock,
  IconBellOff,
  IconSparkles,
} from '@tabler/icons-react'
import { dateOf, iso, monday, shift, weekday, occurrence } from '../schedule'
import { short, frequency } from './editor'
import { Tile } from './icons'

const format = (day, options) => dateOf(day).toLocaleDateString('tr-TR', { timeZone: 'UTC', ...options })
const label = (day) => format(day, { day: 'numeric', month: 'long', weekday: 'long' })
const range = (n) => Array.from({ length: n }, (_, i) => i)
function changeMonth(day, n) {
  const date = dateOf(day)
  date.setUTCDate(1)
  date.setUTCMonth(date.getUTCMonth() + n)
  return iso(date)
}
export function Navigation({ page, go }) {
  return (
    <nav aria-label="Ana menü">
      <div>
        {[
          [IconHome, 'Bugün', 'today'],
          [IconCalendarMonth, 'Takvim', 'calendar'],
          [IconPlus, 'İş ekle', 'new'],
          [IconListCheck, 'Tüm işler', 'list'],
          [IconSettings, 'Ayarlar', 'settings'],
        ].map(([Icon, name, key]) => (
          <button
            key={key}
            aria-label={name}
            aria-current={page === key ? 'page' : undefined}
            className={key === 'new' ? 'add' : ''}
            onClick={() => go(key)}
          >
            <Icon size={key === 'new' ? 29 : 24} stroke={key === 'new' ? 2.4 : 1.8} />
            {key !== 'new' && name}
          </button>
        ))}
      </div>
    </nav>
  )
}
export function Planner({ page, data, day, now, select, edit, mark, target, restore }) {
  const all = page === 'list',
    calendar = page === 'calendar'
  const done = new Set(data.done.map((d) => d.day + ':' + d.task))
  const checked = (t, d = day) => done.has(d + ':' + t.id)
  const forDate = (d) => data.tasks.map((t) => occurrence(t, d)).filter(Boolean)
  const on = (d) => forDate(d).filter((t) => !t.skipped)
  const skipped = all ? [] : forDate(day).filter((t) => t.skipped)
  const list = (all ? [...data.tasks] : on(day)).sort((a, b) => a.time.localeCompare(b.time))
  const count = list.filter((t) => checked(t)).length
  const first = changeMonth(day, 0)
  const start = monday(calendar ? first : day)
  const length = calendar
    ? Math.ceil((weekday(first) + dateOf(shift(changeMonth(day, 1), -1)).getUTCDate()) / 7) * 7
    : 7
  function dateButton(d, i) {
    const items = on(d)
    const complete = items.length && items.every((t) => checked(t, d))
    return (
      <button
        key={d}
        aria-label={label(d)}
        aria-pressed={day === d}
        onClick={() => select(d)}
        className={
          (calendar && d.slice(0, 7) !== day.slice(0, 7) ? 'outside ' : '') +
          (now === d ? 'current' : '')
        }
      >
        {!calendar && <span>{short[i]}</span>}
        {Number(d.slice(-2))}
        <i className={complete ? 'complete' : items.length ? 'planned' : ''} />
      </button>
    )
  }
  const name =
    day === now
      ? 'Bugün'
      : day === shift(now, 1)
        ? 'Yarın'
        : day === shift(now, -1)
          ? 'Dün'
          : format(day, { weekday: 'long' })
  return (
    <main>
      {!all && !calendar && (
        <section className="hero">
          <p>{label(day)}</p>
          <h1>{name}</h1>
          <div className="progress">
            <div style={{ width: (list.length ? (100 * count) / list.length : 0) + '%' }} />
          </div>
          <b>
            {count} / {list.length} tamamlandı
          </b>
        </section>
      )}
      {calendar && (
        <header className="month">
          <h1>{format(day, { month: 'long', year: 'numeric' })}</h1>
          <button className="round" aria-label="Önceki ay" onClick={() => select(changeMonth(day, -1))}>
            <IconChevronLeft />
          </button>
          <button className="round" aria-label="Sonraki ay" onClick={() => select(changeMonth(day, 1))}>
            <IconChevronRight />
          </button>
        </header>
      )}
      {!all && (
        <div className={'dates ' + (calendar ? 'calendar' : 'week')}>
          {calendar && short.map((d) => <span key={d}>{d}</span>)}
          {range(length).map((i) => dateButton(shift(start, i), i))}
        </div>
      )}
      <header className="sectionTitle">
        <h2>{all ? 'Tüm işler' : calendar ? label(day) : 'Günün işleri'}</h2>
        <span>{list.length}</span>
        {day !== now && !all && (
          <button className="link" onClick={() => select(now)}>
            Bugün
          </button>
        )}
      </header>
      <div className="cards">
        {list.map((t) => {
          const finished = !all && checked(t)
          return (
            <article
              key={t.id}
              id={'task-' + t.id}
              className={(finished ? 'finished ' : '') + (target === t.id ? 'highlight' : '')}
            >
              <button className="details" onClick={() => edit(t)} aria-label={t.title + ' düzenle'}>
                <Tile name={t.icon} />
                <span>
                  <strong>{t.title}</strong>
                  <small>
                    {t.notify ? <IconClock size={15} /> : <IconBellOff size={15} />} {t.time}
                    {all ? ' · ' + frequency(t) : t.overrides?.[day] ? ' · Bu güne özel' : ''}
                  </small>
                </span>
              </button>
              {all ? (
                <button className="tick" aria-label={t.title} onClick={() => edit(t)}>
                  <IconChevronRight size={20} />
                </button>
              ) : (
                <button
                  className="tick"
                  role="checkbox"
                  aria-checked={finished}
                  aria-label={t.title}
                  onClick={() => mark(t, !finished)}
                >
                  <span>{finished && <IconCheck size={19} stroke={3} />}</span>
                </button>
              )}
            </article>
          )
        })}
        {skipped.map((t) => (
          <div className="skipped" key={t.id}>
            <span>
              {t.title}
              <small>Atlandı</small>
            </span>
            <button className="quiet" aria-label={t.title + ' geri al'} onClick={() => restore(t)}>
              Geri al
            </button>
          </div>
        ))}
        {!list.length && !skipped.length && (
          <div className="empty">
            <IconSparkles />
            <p>{all ? 'İlk işini ekle' : 'Bugün için iş yok'}</p>
          </div>
        )}
      </div>
    </main>
  )
}
