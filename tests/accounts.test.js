import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openStore, encode, token, digest } from '../server/store.js'
import { createApp } from '../server/api.js'
import { defaults } from '../server/defaults.js'

test('upgrade preserves existing credentials, sessions, tasks and completion history', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'chores-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const file = join(dir, 'legacy.sqlite')
  const db = new DatabaseSync(file)
  db.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
     CREATE TABLE sessions (id TEXT PRIMARY KEY);
     CREATE TABLE tasks (id INTEGER PRIMARY KEY AUTOINCREMENT,content TEXT NOT NULL);
     CREATE TABLE done (task INTEGER REFERENCES tasks ON DELETE CASCADE, day TEXT, PRIMARY KEY(task,day));`)
  const hash = await encode(token())
  for (const [k, v] of Object.entries({ password: hash, first: '0', seeded: '1', vapid: '{}' }))
    db.prepare('INSERT INTO settings VALUES (?,?)').run(k, v)
  db.prepare('INSERT INTO sessions VALUES (?)').run(digest(token()))
  db.prepare('INSERT INTO tasks(content) VALUES (?)').run(JSON.stringify(defaults('2026-12-17')[0]))
  db.exec("INSERT INTO done VALUES(1,'2026-12-17')")
  db.close()
  for (let i = 0; i < 2; i++) {
    const s = await openStore(file)
    assert.equal(s.account('ozan').password, hash)
    assert.equal(s.account('ozan').admin, 1)
    assert.equal(s.account('ozan').stop_at_midnight, 1)
    assert.equal(s.account('ozan').first, 0)
    assert.equal(s.rows('SELECT owner FROM sessions')[0].owner, 1)
    assert.equal(s.tasks(1).length, 1)
    assert.equal(s.rows('SELECT * FROM done').length, 1)
    assert.deepEqual(s.rows('PRAGMA foreign_key_check'), [])
    s.db.close()
  }
})

test('only admin can create accounts and every task action is scoped to its owner', async (t) => {
  const store = await openStore(':memory:', token())
  const origin = 'http://localhost'
  const server = createApp(store, {}, origin).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    store.db.close()
  })
  const admin = token()
  store.run("UPDATE accounts SET first=0 WHERE username='ozan'")
  store.run('INSERT INTO sessions(id,owner) VALUES (?,1)', digest(admin))
  const day = '2026-12-17'
  const base = defaults(day)[0]
  const id = store.add(1, base)
  async function request(cookie, path, data, status = 200) {
    const res = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, {
      method: data ? 'POST' : 'GET',
      headers: { origin, 'Content-Type': 'application/json', cookie: 'chores=' + cookie },
      body: data ? JSON.stringify(data) : undefined,
    })
    assert.equal(res.status, status, path)
    if (path === 'login' && res.ok) return res.headers.get('set-cookie').split(';')[0].slice(7)
    if (res.ok) return res.json()
  }
  const create = (username, status) => request(admin, 'admin/users', { username, admin: true }, status)
  await create('ozan', 409)
  const credentials = await create('Ada', 201)
  await create('ADA', 409)
  const prior = await request('', 'login', credentials)
  const renewed = await request(admin, 'admin/reissue', { username: 'ada' })
  await request(prior, 'state', null, 401)
  await request('', 'login', credentials, 401)
  const guest = await request('', 'login', renewed)
  assert.equal((await request(guest, 'state')).first, true)
  await request(guest, 'task', base, 403)
  await request(guest, 'password', {
    current: renewed.password,
    password: token(),
    zone: 'Europe/London',
  })
  await request('', 'login', credentials, 401)
  assert.equal((await request(admin, 'state')).admin, true)
  assert.equal((await request(guest, 'state')).admin, false)
  assert.equal((await request(admin, 'state')).stopAtMidnight, true)
  await request(admin, 'preferences', { stopAtMidnight: 'false' }, 400)
  await request(admin, 'preferences', { stopAtMidnight: false, owner: 2 })
  assert.equal((await request(admin, 'state')).stopAtMidnight, false)
  assert.equal((await request(guest, 'state')).stopAtMidnight, true)
  await request(guest, 'admin/reissue', { username: 'ozan' }, 403)
  await request(admin, 'admin/reissue', { username: 'ada' }, 409)
  await request(admin, 'admin/reissue', { username: 'ozan' }, 409)
  await request(guest, 'admin/users', null, 403)
  await request(guest, 'admin/users', { username: 'eve' }, 403)
  assert.deepEqual(await request(admin, 'admin/users'), [{ username: 'ada', first: 0 }])
  await request(admin, 'done', { id, day, done: true })
  await request(guest, 'done', { id, day, done: false }, 400)
  await request(guest, 'delete', { id }, 404)
  await request(guest, 'task', { ...base, id }, 404)
  await request(guest, 'occurrence', { id, day, action: 'skip' }, 400)
  assert.deepEqual((await request(guest, 'state')).done, [])
  assert.deepEqual((await request(guest, 'state')).tasks, [])
  await request(guest, 'task', { ...base, owner: 1 })
  assert.equal((await request(admin, 'state')).tasks.length, 1)
  const change = (action, values = {}, status) =>
    request(admin, 'occurrence', { id, day, action, ...values }, status)
  await change('save', { ...base, time: '25:00' }, 400)
  await change('save', { ...base, time: '20:00', repeat: 5 })
  await change('skip')
  await request(admin, 'done', { id, day, done: true }, 400)
  await change('restore')
  const task = (await request(admin, 'state')).tasks[0]
  assert.deepEqual(task.overrides[day], { time: '20:00', repeat: 5 })
  assert.equal(task.time, base.time)
  await change('reset')
  assert.equal((await request(admin, 'state')).tasks[0].overrides, undefined)
})
