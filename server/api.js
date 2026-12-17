import express from 'express'
import { cleanTask, localTime, occurrence, validDay, dayChanges } from '../schedule.js'
import { matches, encode, token, digest } from './store.js'
import { validSubscription } from './push.js'

function usernameOf(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

export function createApp(store, push, origin) {
  const app = express()
  const { get, account, run, rows, tasks, seed, keys, transaction, add, updateTask, setOverride } = store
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
  app.get('/health', (_, res) => res.json({ ok: !!account('ozan') }))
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
    const user = account(usernameOf(username))
    const hash = user?.password ?? account('ozan').password
    if (
      typeof password !== 'string' ||
      password.length > 256 ||
      !(await matches(password, hash)) ||
      !user ||
      hash !== account(user.username)?.password
    )
      return res.sendStatus(401)
    const value = token()
    run('INSERT INTO sessions(id,owner) VALUES (?,?)', digest(value), user.id)
    renew(res, value)
    res.json({ ok: true })
  })
  app.use('/api', (req, res, next) => {
    const raw = req.headers.cookie
      ?.split(/;\s*/)
      .find((s) => s.startsWith(cookie + '='))
      ?.slice(cookie.length + 1)
    if (!raw) return res.sendStatus(401)
    req.sid = digest(raw)
    req.user = rows(
      'SELECT accounts.* FROM accounts JOIN sessions ON accounts.id=sessions.owner WHERE sessions.id=?',
      req.sid,
    )[0]
    if (!req.user) return res.sendStatus(401)
    renew(res, raw)
    if (req.user.first && !['/password', '/logout', '/state'].includes(req.path))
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
    const hash = req.user.password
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
    if (hash !== account(req.user.username)?.password) return res.sendStatus(409)
    if (req.user.first) seed(req.user.id, day)
    transaction(() => {
      run('UPDATE accounts SET password=?,first=0 WHERE id=?', updated, req.user.id)
      run('DELETE FROM sessions WHERE owner=? AND id<>?', req.user.id, req.sid)
    })
    res.json({ ok: true })
  })
  app.get('/api/state', (req, res) => {
    const { username, admin, id } = req.user
    if (req.user.first) return res.json({ first: true, username })
    res.json({
      username,
      admin: !!admin,
      stopAtMidnight: !!req.user.stop_at_midnight,
      tasks: tasks(id),
      pair: admin ? [Number(get('shower')), Number(get('shave'))] : [],
      done: rows('SELECT * FROM done WHERE task IN (SELECT id FROM tasks WHERE owner=?)', id),
      key: keys.publicKey,
      devices: rows('SELECT endpoint,zone FROM devices WHERE session=?', req.sid),
    })
  })
  app.post('/api/preferences', (req, res) => {
    const { stopAtMidnight } = req.body
    if (typeof stopAtMidnight !== 'boolean') return res.sendStatus(400)
    const owner = req.user.id
    if (stopAtMidnight !== !!req.user.stop_at_midnight) {
      transaction(() => {
        run('UPDATE accounts SET stop_at_midnight=? WHERE id=?', Number(stopAtMidnight), owner)
        // Start with today's alerts on each device. Never revive an old batch on opt-in.
        for (const device of rows(
          'SELECT endpoint,zone FROM devices JOIN sessions ON devices.session=sessions.id WHERE owner=?',
          owner,
        )) {
          run(
            'DELETE FROM deliveries WHERE endpoint=? AND day<?',
            device.endpoint,
            localTime(device.zone).day,
          )
        }
      })
    }
    res.json({ stopAtMidnight })
  })
  app.use('/api/admin', (req, res, next) => {
    if (!req.user.admin) return res.sendStatus(403)
    next()
  })
  app.get('/api/admin/users', (req, res) => {
    res.json(rows('SELECT username,first FROM accounts WHERE admin=0 ORDER BY username'))
  })
  app.post('/api/admin/users', async (req, res) => {
    const username = usernameOf(req.body.username)
    if (!/^[a-z0-9][a-z0-9_.-]{2,31}$/.test(username)) return res.sendStatus(400)
    const password = token().slice(0, 18)
    const hash = await encode(password)
    if (!run('INSERT OR IGNORE INTO accounts(username,password) VALUES (?,?)', username, hash).changes)
      return res.sendStatus(409)
    res.status(201).json({ username, password })
  })
  app.post('/api/admin/reissue', async (req, res) => {
    const username = usernameOf(req.body.username)
    const password = token().slice(0, 18)
    const hash = await encode(password)
    const user = account(username)
    if (!user?.first || user.admin) return res.sendStatus(409)
    transaction(() => {
      run('UPDATE accounts SET password=? WHERE id=?', hash, user.id)
      run('DELETE FROM sessions WHERE owner=?', user.id)
    })
    res.json({ username, password })
  })
  app.post('/api/task', (req, res) => {
    const task = cleanTask(req.body)
    if (!task) return res.sendStatus(400)
    let { id } = req.body
    if (id === undefined) id = add(req.user.id, task)
    else {
      const prev = tasks(req.user.id).find((t) => t.id === id)
      if (!prev) return res.sendStatus(404)
      transaction(() => {
        updateTask(prev, task)
        if (req.body.syncShave && id === Number(get('shower'))) {
          const shave = tasks(req.user.id).find((t) => t.id === Number(get('shave')))
          if (shave) {
            const { start, kind, every, days, nth } = task
            const next = cleanTask({ ...shave, start, kind, every, days, nth })
            updateTask(shave, next)
          }
        }
      })
    }
    res.json({ id })
  })
  app.post('/api/delete', (req, res) => {
    if (!run('DELETE FROM tasks WHERE owner=? AND id=?', req.user.id, req.body.id).changes)
      return res.sendStatus(404)
    res.json({ ok: true })
  })
  app.post('/api/occurrence', (req, res) => {
    const { id, day, action } = req.body
    const task = tasks(req.user.id).find((t) => t.id === id)
    if (!task || task.kind === 'once' || !validDay(day) || !occurrence(task, day))
      return res.sendStatus(400)
    let change = { ...task.overrides?.[day] }
    if (action === 'reset') change = {}
    else if (action === 'skip') change.skipped = true
    else if (action === 'restore') delete change.skipped
    else if (action === 'save') change = dayChanges(task, req.body)
    else return res.sendStatus(400)
    if (!change) return res.sendStatus(400)
    setOverride(task, day, change)
    res.json({ ok: true })
  })
  app.post('/api/done', (req, res) => {
    const { id, day, done } = req.body
    const task = tasks(req.user.id).find((t) => t.id === id)
    const item = task && validDay(day) && occurrence(task, day)
    if (!item || item.skipped || typeof done !== 'boolean') return res.sendStatus(400)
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
