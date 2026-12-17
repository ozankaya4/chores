export const iso = (date) => date.toISOString().slice(0, 10)
export const dateOf = (day) => new Date(day + 'T00:00:00Z')
export const shift = (day, n) => iso(new Date(+dateOf(day) + n * 86400000))
export const weekday = (day) => (dateOf(day).getUTCDay() + 6) % 7
export const monday = (day) => shift(day, -weekday(day))
export const validDay = (day) =>
  typeof day === 'string' &&
  /^\d{4}-\d\d-\d\d$/.test(day) &&
  Number.isFinite(+dateOf(day)) &&
  iso(dateOf(day)) === day
export const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))

export function localTime(timeZone, now = new Date()) {
  const fields = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const { year, month, day, hour, minute } = Object.fromEntries(fields.map((f) => [f.type, f.value]))
  return { day: year + '-' + month + '-' + day, minute: Number(hour) * 60 + Number(minute) }
}

export function occurs(rule, day) {
  const { start, kind, every, days, nth } = rule
  if (day < start) return false
  if (kind === 'once') return day === start
  const a = dateOf(start),
    b = dateOf(day)
  if (kind === 'daily') return ((b - a) / 86400000) % every === 0
  if (kind === 'weekly')
    return (
      days.includes(weekday(day)) &&
      ((dateOf(monday(day)) - dateOf(monday(start))) / 604800000) % every === 0
    )
  const gap = 12 * (b.getUTCFullYear() - a.getUTCFullYear()) + b.getUTCMonth() - a.getUTCMonth()
  if (gap % every) return false
  const last = new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth() + 1, 0)).getUTCDate()
  if (kind === 'monthly') return b.getUTCDate() === Math.min(a.getUTCDate(), last)
  return (
    weekday(day) === days[0] &&
    (nth === -1 ? b.getUTCDate() + 7 > last : Math.ceil(b.getUTCDate() / 7) === nth)
  )
}

export function cleanTask(input) {
  const { title, icon, time, start, kind, every, days, nth, repeat, notify } = input ?? {}
  if (
    typeof title !== 'string' ||
    !title.trim() ||
    title.length > 64 ||
    typeof icon !== 'string' ||
    !/^[a-zA-Z]{1,32}$/.test(icon) ||
    typeof time !== 'string' ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
    !validDay(start) ||
    start < '1900-01-01' ||
    start > '9998-12-31' ||
    !['once', 'daily', 'weekly', 'monthly', 'ordinal'].includes(kind) ||
    !Number.isInteger(every) ||
    every < 1 ||
    every > 365 ||
    !Array.isArray(days) ||
    !days.length ||
    days.length > 7 ||
    !days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) ||
    ![1, 2, 3, 4, -1].includes(nth) ||
    !Number.isInteger(repeat) ||
    repeat < 0 ||
    repeat > 1440 ||
    typeof notify !== 'boolean'
  )
    return null
  return { title: title.trim(), icon, time, start, kind, every, days, nth, repeat, notify }
}

// Only the fields changed for this date take precedence over the recurring rule.
export function occurrence(task, day) {
  if (!occurs(task, day)) return null
  const change = task.overrides?.[day]
  return change ? { ...task, ...change } : task
}

export function dayChanges(task, values) {
  const { time, notify, repeat } = values ?? {}
  if (!cleanTask({ ...task, time, notify, repeat })) return null
  const change = {}
  if (time !== task.time) change.time = time
  if (notify !== task.notify) change.notify = notify
  if (repeat !== task.repeat) change.repeat = repeat
  return change
}
