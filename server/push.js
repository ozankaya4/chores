import { sendNotification } from 'web-push'
import { localTime, minutes, occurrence, shift } from '../schedule.js'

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
      'SELECT devices.*,sessions.owner FROM devices JOIN sessions ON devices.session=sessions.id',
    )
    if (!devices.length) return
    const lists = new Map()
    const elapsedMinute = Math.floor(now.getTime() / 60000)
    const jobs = []
    run('DELETE FROM deliveries WHERE day < ?', shift(now.toISOString().slice(0, 10), -2))
    for (const device of devices) {
      const { endpoint, zone, owner } = device
      if (!lists.has(owner)) lists.set(owner, tasks(owner))
      const { day, minute } = localTime(zone, now)
      for (const base of lists.get(owner)) {
        const task = occurrence(base, day)
        if (!task || task.skipped) continue
        const { notify, id, time, repeat, title } = task
        if (!notify || minute < minutes(time)) continue
        const key = [endpoint, id, day]
        if (
          pending.has(JSON.stringify(key)) ||
          rows('SELECT 1 FROM done WHERE task=? AND day=?', id, day).length
        )
          continue
        const last = rows(
          'SELECT minute FROM deliveries WHERE endpoint=? AND task=? AND day=?',
          ...key,
        )[0]
        if (last && (!repeat || elapsedMinute - last.minute < repeat)) continue
        const tag = 'task-' + id + '-' + day
        pending.add(JSON.stringify(key))
        jobs.push(
          deliver(
            device,
            {
              title,
              body: last ? 'Henüz tamamlanmadı • ' + time : 'Vakti geldi • ' + time,
              day,
              id,
              tag,
            },
            Math.min(900, (1440 - minute) * 60),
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
