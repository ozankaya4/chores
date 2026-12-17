import { DatabaseSync } from 'node:sqlite'
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { generateVAPIDKeys } from 'web-push'
import { occurrence } from '../schedule.js'
import { defaults } from './defaults.js'

const derive = promisify(scrypt)
export const token = () => randomBytes(32).toString('base64url')
export const digest = (value) => createHash('sha256').update(value).digest('hex')
export async function encode(password, salt = token()) {
  const key = await derive(password, salt, 64, { N: 65536, maxmem: 128 * 1024 * 1024 })
  return salt + ':' + key.toString('hex')
}
export async function matches(password, stored) {
  return timingSafeEqual(Buffer.from(stored), Buffer.from(await encode(password, stored.split(':')[0])))
}

export async function openStore(path, initialPassword) {
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL, first INTEGER NOT NULL DEFAULT 1,
      admin INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, owner INTEGER NOT NULL REFERENCES accounts);
    CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, content TEXT NOT NULL, owner INTEGER NOT NULL REFERENCES accounts);
    CREATE TABLE IF NOT EXISTS done (
      task INTEGER REFERENCES tasks ON DELETE CASCADE, day TEXT, PRIMARY KEY(task,day));
    CREATE TABLE IF NOT EXISTS overrides (
      task INTEGER REFERENCES tasks ON DELETE CASCADE, day TEXT NOT NULL, content TEXT NOT NULL,
      PRIMARY KEY(task, day));
    CREATE TABLE IF NOT EXISTS devices (
      endpoint TEXT PRIMARY KEY, session TEXT REFERENCES sessions ON DELETE CASCADE,
      zone TEXT NOT NULL, subscription TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS deliveries (
      endpoint TEXT REFERENCES devices ON DELETE CASCADE, task INTEGER REFERENCES tasks ON DELETE CASCADE,
      day TEXT, minute INTEGER, PRIMARY KEY(endpoint,task,day));
  `)
  const run = (sql, ...args) => db.prepare(sql).run(...args)
  const rows = (sql, ...args) => db.prepare(sql).all(...args)
  const get = (key) => db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value
  const set = (key, value) => run('INSERT OR REPLACE INTO settings VALUES (?,?)', key, value)
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      fn()
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  if (!rows('PRAGMA table_info(accounts)').some((col) => col.name === 'stop_at_midnight')) {
    db.exec(
      'ALTER TABLE accounts ADD COLUMN stop_at_midnight INTEGER NOT NULL DEFAULT 1 CHECK(stop_at_midnight IN (0,1))',
    )
  }
  const account = (name) => rows('SELECT * FROM accounts WHERE username=?', name)[0]
  if (!account('ozan')) {
    const legacy = get('password')
    if (!legacy && (!initialPassword || initialPassword.length < 12))
      throw Error('Set a strong INITIAL_PASSWORD for first start')
    const hash = legacy || (await encode(initialPassword))
    transaction(() => {
      run(
        "INSERT INTO accounts(id,username,password,first,admin) VALUES (1,'ozan',?,?,1)",
        hash,
        legacy ? Number(get('first')) : 1,
      )
      if (legacy) {
        for (const table of ['sessions', 'tasks']) {
          db.exec(`ALTER TABLE ${table} ADD COLUMN owner INTEGER REFERENCES accounts;
                   UPDATE ${table} SET owner=1;`)
        }
        run("DELETE FROM settings WHERE key IN ('password','first')")
      } else set('vapid', JSON.stringify(generateVAPIDKeys()))
    })
  }
  db.exec(
    'CREATE INDEX IF NOT EXISTS tasks_owner ON tasks(owner); CREATE INDEX IF NOT EXISTS sessions_owner ON sessions(owner)',
  )
  const add = (owner, task) =>
    run('INSERT INTO tasks(owner,content) VALUES (?,?)', owner, JSON.stringify(task)).lastInsertRowid
  function seed(owner, day) {
    if (owner === 1 && !get('seeded'))
      transaction(() => {
        const ids = defaults(day).map((task) => add(owner, task))
        set('shower', String(ids[1]))
        set('shave', String(ids[2]))
        set('seeded', '1')
      })
  }
  function tasks(owner) {
    const list = rows('SELECT id,content FROM tasks WHERE owner=?', owner).map(({ id, content }) => ({
      id,
      ...JSON.parse(content),
    }))
    const byId = new Map(list.map((t) => [t.id, t]))
    for (const { task, day, content } of rows(
      'SELECT * FROM overrides WHERE task IN (SELECT id FROM tasks WHERE owner=?)',
      owner,
    )) {
      const item = byId.get(task)
      item.overrides ??= {}
      item.overrides[day] = JSON.parse(content)
    }
    return list
  }

  function setOverride(task, day, change) {
    transaction(() => {
      if (Object.keys(change).length) {
        run('INSERT OR REPLACE INTO overrides VALUES (?,?,?)', task.id, day, JSON.stringify(change))
      } else {
        run('DELETE FROM overrides WHERE task=? AND day=?', task.id, day)
      }
      if (occurrence(task, day).time !== (change.time ?? task.time)) {
        run('DELETE FROM deliveries WHERE task=? AND day=?', task.id, day)
      }
    })
  }

  function updateTask(prev, next) {
    run('UPDATE tasks SET content=? WHERE id=?', JSON.stringify(next), prev.id)
    if (prev.time !== next.time) {
      // A date with an explicit time has not moved, even when the default time changes.
      run(
        `DELETE FROM deliveries WHERE task=? AND day NOT IN (
        SELECT day FROM overrides WHERE task=? AND json_extract(content, '$.time') IS NOT NULL
      )`,
        prev.id,
        prev.id,
      )
    }
    for (const day of Object.keys(prev.overrides ?? {})) {
      if (!occurrence(next, day)) run('DELETE FROM overrides WHERE task=? AND day=?', prev.id, day)
    }
  }
  return {
    db,
    rows,
    run,
    get,
    account,
    transaction,
    add,
    seed,
    tasks,
    setOverride,
    updateTask,
    keys: JSON.parse(get('vapid')),
  }
}
