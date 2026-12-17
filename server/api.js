import express from 'express'
import { cleanTask, localTime, occurs, validDay } from '../schedule.js'
import { matches, encode, token, digest } from './store.js'
import { validSubscription } from './push.js'

export function createApp(store, push, origin) {
  const app = express()
  const { get, set, run, rows, tasks, seed, keys, transaction, add } = store
  app.disable('x-powered-by')
  const secure = origin.startsWith('https:')
  const cookie = secure ? '__Host-chores' : 'chores'
  const options = { secure, httpOnly: true, sameSite: 'lax', path: '/' }
  const renew = (res, value) => res.cookie(cookie, value, { ...options, maxAge: 400 * 86400000 })
  const attempts = new Map()
  function limit(req, res, next) {
    const key = req.get('X-Real-IP') || req.ip
    const now = Date.now()
    for (const [ip, entry] of attempts) if (entry.until < now) attempts.delete(ip)
    if (!attempts.has(key)) attempts.set(key, { n: 0, until: now + 600000 })
    if (++attempts.get(key).n > 12) return res.status(429).end()
    next()
  }
  app.get('/health', (_, res) => res.json({ ok: get('password') != null }))
  app.use(
    '/api',
    (req, res, next) => {
      res.set('Cache-Control', 'no-store')
      if (req.method !== 'GET' && (req.get('Origin') !== origin || !req.is('application/json')))
        return res.sendStatus(403)
      next()
    },
    express.json({ limit: '12kb' }),
  )
  app.post('/api/login', limit, async (req, res) => {
    const { username, password, zone } = req.body
    try {
      localTime(zone)
    } catch {
      return res.sendStatus(400)
    }
    const hash = get('password')
    if (
      typeof password !== 'string' ||
      password.length > 256 ||
      !(await matches(password, hash)) ||
      username !== 'ozan' ||
      hash !== get('password')
    )
      return res.sendStatus(401)
    const value = token()
    run('INSERT INTO sessions VALUES (?)', digest(value))
    renew(res, value)
    res.json({ ok: true })
  })
  app.use('/api', (req, res, next) => {
    const raw = req.headers.cookie
      ?.split(/;\s*/)
      .find((s) => s.startsWith(cookie + '='))
      ?.slice(cookie.length + 1)
    if (!raw || !rows('SELECT 1 FROM sessions WHERE id=?', digest(raw)).length)
      return res.sendStatus(401)
    req.sid = digest(raw)
    renew(res, raw)
    if (get('first') === '1' && !['/password', '/logout', '/state'].includes(req.path))
      return res.sendStatus(403)
    next()
  })
  app.post('/api/logout', (req, res) => {
    run('DELETE FROM sessions WHERE id=?', req.sid)
    res.clearCookie(cookie, options).json({ ok: true })
  })
  app.post('/api/password', limit, async (req, res) => {
    const { current, password, zone } = req.body
    let day
    try {
      day = localTime(zone).day
    } catch {
      return res.sendStatus(400)
    }
    const hash = get('password')
    if (
      typeof current !== 'string' ||
      typeof password !== 'string' ||
      password.length < 10 ||
      password.length > 256 ||
      current === password ||
      !(await matches(current, hash))
    )
      return res.sendStatus(400)
    const updated = await encode(password)
    if (hash !== get('password')) return res.sendStatus(409)
    if (get('first') === '1') seed(day)
    transaction(() => {
      set('password', updated)
      set('first', '0')
      run('DELETE FROM sessions WHERE id<>?', req.sid)
    })
    res.json({ ok: true })
  })
  app.get('/api/state', (req, res) => {
    if (get('first') === '1') return res.json({ first: true })
    res.json({
      tasks: tasks(),
      pair: [Number(get('shower')), Number(get('shave'))],
      done: rows('SELECT * FROM done'),
      key: keys.publicKey,
      devices: rows('SELECT endpoint,zone FROM devices WHERE session=?', req.sid),
    })
  })
  app.post('/api/task', (req, res) => {
    const task = cleanTask(req.body)
    if (!task) return res.sendStatus(400)
    let { id } = req.body
    if (id === undefined) id = add(task)
    else {
      const prev = tasks().find((t) => t.id === id)
      if (!prev) return res.sendStatus(404)
      transaction(() => {
        run('UPDATE tasks SET content=? WHERE id=?', JSON.stringify(task), id)
        if (req.body.syncShave && id === Number(get('shower'))) {
          const shave = tasks().find((t) => t.id === Number(get('shave')))
          if (shave) {
            const { start, kind, every, days, nth } = task
            const next = cleanTask({ ...shave, start, kind, every, days, nth })
            run('UPDATE tasks SET content=? WHERE id=?', JSON.stringify(next), shave.id)
          }
        }
      })
      if (prev.time !== task.time) run('DELETE FROM deliveries WHERE task=?', id)
    }
    res.json({ id })
  })
  app.post('/api/delete', (req, res) => {
    run('DELETE FROM tasks WHERE id=?', req.body.id)
    res.json({ ok: true })
  })
  app.post('/api/done', (req, res) => {
    const { id, day, done } = req.body
    const task = tasks().find((t) => t.id === id)
    if (!task || !validDay(day) || !occurs(task, day) || typeof done !== 'boolean')
      return res.sendStatus(400)
    run(
      done ? 'INSERT OR IGNORE INTO done VALUES (?,?)' : 'DELETE FROM done WHERE task=? AND day=?',
      id,
      day,
    )
    res.json({ ok: true })
  })
  app.post('/api/subscribe', (req, res) => {
    const { subscription, zone } = req.body
    if (!validSubscription(subscription) || typeof zone !== 'string') return res.sendStatus(400)
    try {
      localTime(zone)
    } catch {
      return res.sendStatus(400)
    }
    run(
      `INSERT INTO devices VALUES(?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET
       zone=excluded.zone,session=excluded.session,subscription=excluded.subscription`,
      subscription.endpoint,
      req.sid,
      zone,
      JSON.stringify(subscription),
    )
    res.json({ ok: true })
  })
  app.post('/api/unsubscribe', (req, res) => {
    run('DELETE FROM devices WHERE session=? AND endpoint=?', req.sid, req.body.endpoint)
    res.json({ ok: true })
  })
  app.post('/api/test', limit, async (req, res) => {
    const device = rows(
      'SELECT * FROM devices WHERE session=? AND endpoint=?',
      req.sid,
      req.body.endpoint,
    )[0]
    if (
      !device ||
      !(await push.deliver(device, {
        title: 'Chores',
        body: 'Bildirimler açık. Hazırsın!',
        tag: 'test',
      }))
    )
      return res.sendStatus(502)
    res.json({ ok: true })
  })
  app.use(
    express.static('dist', {
      setHeaders(res, path) {
        res.set(
          'Cache-Control',
          path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        )
      },
    }),
  )
  app.use((err, req, res, next) => {
    console.error('Request failed', err.code || err.name)
    res.sendStatus(err.status || 500)
  })
  return app
}
