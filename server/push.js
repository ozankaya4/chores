import { sendNotification } from 'web-push'
import { localTime, minutes, occurrence, dateOf } from '../schedule.js'

export function validSubscription(sub) {
  try {
    const url = new URL(sub.endpoint)
    const host = url.hostname
    return (
      url.protocol === 'https:' &&
      !url.port &&
      !url.username &&
      !url.password &&
      (['fcm.googleapis.com', 'web.push.apple.com', 'updates.push.services.mozilla.com'].includes(
        host,
      ) ||
        host.endsWith('.push.apple.com') ||
        host.endsWith('.notify.windows.com') ||
        host.endsWith('.push.services.mozilla.com')) &&
      typeof sub.keys.auth === 'string' &&
      Buffer.from(sub.keys.auth, 'base64url').length === 16 &&
      typeof sub.keys.p256dh === 'string' &&
      Buffer.from(sub.keys.p256dh, 'base64url').length === 65
    )
  } catch {
    return false
  }
}

export function notifier(store, subject, send = sendNotification) {
  const { rows, run, tasks, keys } = store
  const pending = new Set()
  async function deliver(device, payload, ttl = 120) {
    try {
      await send(JSON.parse(device.subscription), JSON.stringify(payload), {
        vapidDetails: { subject, ...keys },
        urgency: 'high',
        TTL: ttl,
        timeout: 10000,
      })
      return true
    } catch (error) {
      if ([404, 410].includes(error.statusCode))
        run('DELETE FROM devices WHERE endpoint=?', device.endpoint)
      console.warn('Push failed', error.statusCode ?? error.code ?? 'network')
      return false
    }
  }

  async function tick(now = new Date()) {
    const devices = rows(
      `SELECT devices.*,sessions.owner,accounts.stop_at_midnight FROM devices
       JOIN sessions ON devices.session=sessions.id JOIN accounts ON sessions.owner=accounts.id`,
    )
    if (!devices.length) return
    const lists = new Map()
    const elapsedMinute = Math.floor(now.getTime() / 60000)
    const jobs = []
    for (const device of devices) {
      const { endpoint, zone, owner } = device
      if (!lists.has(owner)) lists.set(owner, tasks(owner))
      const { day: today, minute } = localTime(zone, now)
      const stop = !!device.stop_at_midnight
      if (stop) run('DELETE FROM deliveries WHERE endpoint=? AND day<?', endpoint, today)
      for (const base of lists.get(owner)) {
        const { id } = base
        const current = occurrence(base, today)
        const due = current && minute >= minutes(current.time)
        // A new scheduled slot replaces the previous reminder, including on muted or skipped dates.
        const last = rows(
          'SELECT day,minute FROM deliveries WHERE endpoint=? AND task=? AND day<=? ORDER BY day DESC LIMIT 1',
          endpoint,
          id,
          today,
        )[0]
        const prior = last && last.day < today
        if (prior && due) {
          run('DELETE FROM deliveries WHERE endpoint=? AND task=? AND day<?', endpoint, id, today)
        }
        if (!due && (stop || !prior)) continue
        const day = due ? today : last.day
        const task = due ? current : occurrence(base, day)
        const repeated = last?.day === day
        if (!task?.notify || task.skipped || (repeated && !task.repeat)) continue
        const { time, repeat, title } = task
        if (repeated && elapsedMinute - last.minute < repeat) continue
        const key = [endpoint, id, day]
        if (
          pending.has(JSON.stringify(key)) ||
          rows('SELECT 1 FROM done WHERE task=? AND day=?', id, day).length
        )
          continue
        const when =
          day === today
            ? time
            : dateOf(day).toLocaleDateString('tr-TR', {
                day: 'numeric',
                month: 'short',
                timeZone: 'UTC',
              }) +
              ' ' +
              time
        const tag = 'task-' + id + '-' + day
        pending.add(JSON.stringify(key))
        jobs.push(
          deliver(
            device,
            {
              title,
              body: (repeated ? 'Henüz tamamlanmadı • ' : 'Vakti geldi • ') + when,
              day,
              id,
              tag,
            },
            stop ? Math.min(900, (1440 - minute) * 60) : 900,
          )
            .then((ok) => {
              if (!ok) return
              // An edit, logout or reassignment during delivery must not suppress a new reminder.
              const current = tasks(owner).find((t) => t.id === id)
              const latest = current && occurrence(current, day)
              if (!latest?.notify || latest.skipped || latest.time !== time) return
              run(
                `INSERT OR REPLACE INTO deliveries SELECT ?,?,?,?
                WHERE EXISTS(SELECT 1 FROM devices WHERE endpoint=? AND session=?)`,
                ...key,
                elapsedMinute,
                endpoint,
                device.session,
              )
            })
            .finally(() => pending.delete(JSON.stringify(key))),
        )
      }
    }
    await Promise.all(jobs)
  }
  return { tick, deliver }
}
