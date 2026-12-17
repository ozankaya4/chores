import React, { useState } from 'react'
import { IconChevronDown, IconTrash, IconCheck, IconCalendarOff, IconRestore } from '@tabler/icons-react'
import { weekday, dateOf, occurrence } from '../schedule'
import { Tile, groups } from './icons'
import { api } from './client'

export const days = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar']
export const short = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz']
const weeks = { 1: 'İlk', 2: 'İkinci', 3: 'Üçüncü', 4: 'Dördüncü', '-1': 'Son' }
const types = {
  once: 'Bir kez',
  daily: 'Günlük',
  weekly: 'Haftalık',
  monthly: 'Ayın günü',
  ordinal: 'Ayın haftası',
}
const units = { daily: 'gün', weekly: 'hafta', monthly: 'ay', ordinal: 'ay' }
export function frequency(t) {
  const { kind, every, start, nth } = t
  if (kind === 'once') return start.split('-').reverse().join('.')
  const base =
    every === 1
      ? 'Her ' + units[kind]
      : every + ' ' + units[kind] + (kind === 'daily' ? 'de' : 'da') + ' bir'
  if (kind === 'daily') return base
  if (kind === 'weekly') {
    const list = t.days.map((n) => (t.days.length === 1 ? days[n] : short[n])).join(', ')
    return every === 1 ? list : base + ' · ' + list
  }
  return (
    base +
    ' · ' +
    (kind === 'ordinal' ? weeks[nth] + ' ' + days[t.days[0]] : Number(start.slice(-2)) + '. gün')
  )
}
export function Editor(props) {
  const { task, dated } = props
  const canChoose = dated && task && task.kind !== 'once'
  const [single, choose] = useState(!!canChoose)
  return (
    <>
      {canChoose && (
        <div className="segments scope">
          <button aria-pressed={single} onClick={() => choose(true)}>
            Sadece bu gün
          </button>
          <button aria-pressed={!single} onClick={() => choose(false)}>
            Genel plan
          </button>
        </div>
      )}
      {single ? <DayEditor {...props} /> : <RuleEditor {...props} />}
    </>
  )
}

function DayEditor({ task, day, finish, stopAtMidnight }) {
  const [t, set] = useState(() => occurrence(task, day))
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const update = (patch) => set({ ...t, ...patch })
  const date = dateOf(day).toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
    weekday: 'long',
    timeZone: 'UTC',
  })
  async function save(action) {
    wait(true)
    try {
      const { id, time, notify, repeat } = t
      await api('occurrence', { id, day, action, time, notify, repeat })
      await finish(
        { reset: 'Genel plana dönüldü', skip: 'Bu gün atlandı', save: 'Sadece bu gün değiştirildi' }[
          action
        ],
      )
    } catch (e) {
      warn(e.message)
      wait(false)
    }
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        save('save')
      }}
    >
      <div className="dayHeading">
        <Tile name={t.icon} />
        <div>
          <strong>{t.title}</strong>
          <small>{date}</small>
        </div>
      </div>
      <label>
        Saat
        <input type="time" required value={t.time} onChange={(e) => update({ time: e.target.value })} />
      </label>
      <small>
        Genel plan · {frequency(task)} · {task.time}
      </small>
      <Reminder t={t} update={update} stopAtMidnight={stopAtMidnight} />
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>
        <IconCheck size={20} />
        Kaydet
      </button>
      <div className="dayActions">
        {task.overrides?.[day] && (
          <button className="quiet" disabled={busy} type="button" onClick={() => save('reset')}>
            <IconRestore size={18} />
            Genel plana dön
          </button>
        )}
        <button className="quiet danger" disabled={busy} type="button" onClick={() => save('skip')}>
          <IconCalendarOff size={18} />
          Bu günü atla
        </button>
      </div>
    </form>
  )
}

function RuleEditor({ task, day, finish, partner, stopAtMidnight }) {
  const [t, set] = useState(
    task || {
      title: '',
      icon: 'Sparkles',
      start: day,
      time: '10:00',
      kind: 'daily',
      every: 1,
      days: [weekday(day)],
      nth: 1,
      notify: true,
      repeat: 30,
    },
  )
  const [syncShave, sync] = useState(
    !!partner &&
      ['start', 'kind', 'every', 'days', 'nth'].every((k) => String(task[k]) === String(partner[k])),
  )
  const [icons, expand] = useState(false)
  const [category, select] = useState('Ev')
  const [confirm, ask] = useState(false)
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const update = (patch) => set({ ...t, ...patch })
  async function save(remove = false) {
    wait(true)
    try {
      await api(remove ? 'delete' : 'task', remove ? { id: t.id } : { ...t, syncShave })
      await finish(remove ? 'İş silindi' : task ? 'Değişiklikler kaydedildi' : 'İş eklendi')
    } catch (e) {
      warn(e.message)
      wait(false)
    }
  }
  function toggle(i) {
    const days = t.days.includes(i) ? t.days.filter((n) => n !== i) : [...t.days, i].sort()
    if (days.length) update({ days })
  }
  if (confirm)
    return (
      <div className="stack">
        <p>“{t.title}” tüm takvimden ve geçmişten silinsin mi?</p>
        <button disabled={busy} className="primary remove" onClick={() => save(true)}>
          Evet, sil
        </button>
        <button className="quiet" onClick={() => ask(false)}>
          Vazgeç
        </button>
        {error && <p role="alert">{error}</p>}
      </div>
    )
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <div className="nameRow">
        <button className="symbol" aria-label="Simge seç" type="button" onClick={() => expand(!icons)}>
          <Tile name={t.icon} />
          <IconChevronDown size={15} />
        </button>
        <input
          aria-label="İş adı"
          placeholder="İş adı"
          required
          maxLength={64}
          value={t.title}
          onChange={(e) => update({ title: e.target.value })}
        />
      </div>
      {icons && (
        <div className="picker">
          <div className="segments">
            {Object.keys(groups).map((k) => (
              <button type="button" key={k} aria-pressed={category === k} onClick={() => select(k)}>
                {k}
              </button>
            ))}
          </div>
          <div className="symbols">
            {groups[category].split(' ').map((name) => (
              <button
                type="button"
                aria-label={name}
                aria-pressed={t.icon === name}
                key={name}
                onClick={() => {
                  update({ icon: name })
                  expand(false)
                }}
              >
                <Tile name={name} size={23} />
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="pair">
        <label>
          Başlangıç
          <input
            type="date"
            required
            value={t.start}
            onChange={(e) => update({ start: e.target.value })}
          />
        </label>
        <label>
          Saat
          <input
            type="time"
            required
            value={t.time}
            onChange={(e) => update({ time: e.target.value })}
          />
        </label>
      </div>
      <div className="pair">
        <label>
          Sıklık
          <select
            value={t.kind}
            onChange={(e) => update({ kind: e.target.value, every: 1, days: [t.days[0]] })}
          >
            {Object.entries(types).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {t.kind !== 'once' && (
          <label>
            Aralık
            <span className="number">
              <input
                type="number"
                inputMode="numeric"
                min="1"
                max="365"
                required
                value={t.every || ''}
                onChange={(e) => update({ every: +e.target.value })}
              />
              {units[t.kind]}
            </span>
          </label>
        )}
      </div>
      {t.kind === 'weekly' && (
        <div className="days">
          {short.map((d, i) => (
            <button type="button" aria-pressed={t.days.includes(i)} key={d} onClick={() => toggle(i)}>
              {d}
            </button>
          ))}
        </div>
      )}
      {t.kind === 'ordinal' && (
        <div className="pair">
          <select aria-label="Hafta" value={t.nth} onChange={(e) => update({ nth: +e.target.value })}>
            {Object.entries(weeks).map(([n, w]) => (
              <option key={n} value={n}>
                {w}
              </option>
            ))}
          </select>
          <select
            aria-label="Gün"
            value={t.days[0]}
            onChange={(e) => update({ days: [+e.target.value] })}
          >
            {days.map((d, i) => (
              <option key={d} value={i}>
                {d}
              </option>
            ))}
          </select>
        </div>
      )}
      <small>{frequency(t)}</small>
      {partner && (
        <label className="switch">
          {partner.title} ile aynı günler
          <input type="checkbox" checked={syncShave} onChange={(e) => sync(e.target.checked)} />
        </label>
      )}
      <Reminder t={t} update={update} stopAtMidnight={stopAtMidnight} />
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy || !t.title.trim()}>
        <IconCheck size={21} />
        {task ? 'Kaydet' : 'İş ekle'}
      </button>
      {task && (
        <button className="quiet danger" type="button" onClick={() => ask(true)}>
          <IconTrash size={19} />
          İşi sil
        </button>
      )}
    </form>
  )
}

function Reminder({ t, update, stopAtMidnight }) {
  return (
    <>
      <label className="switch">
        Bildirim
        <input
          type="checkbox"
          checked={t.notify}
          onChange={(e) => update({ notify: e.target.checked })}
        />
      </label>
      {t.notify && (
        <>
          <label className="remind">
            Yapana kadar tekrarla
            <span className="number">
              <input
                type="number"
                inputMode="numeric"
                required
                min="0"
                max="1440"
                value={t.repeat}
                onChange={(e) => update({ repeat: e.target.value === '' ? '' : Number(e.target.value) })}
              />
              dk
            </span>
          </label>
          <small>
            0 = tek bildirim.{' '}
            {stopAtMidnight
              ? 'Tekrarlar gece yarısında durur.'
              : 'Tekrarlar gece yarısından sonra da sürer.'}
          </small>
        </>
      )}
    </>
  )
}
