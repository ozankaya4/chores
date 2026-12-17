import { DatabaseSync } from 'node:sqlite'
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { generateVAPIDKeys } from 'web-push'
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
    CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, content TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS done (
      task INTEGER REFERENCES tasks ON DELETE CASCADE, day TEXT, PRIMARY KEY(task,day));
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
  if (!get('password')) {
    if (!initialPassword || initialPassword.length < 12)
      throw Error('Set a strong INITIAL_PASSWORD for first start')
    const hash = await encode(initialPassword)
    transaction(() => {
      set('password', hash)
      set('first', '1')
      set('vapid', JSON.stringify(generateVAPIDKeys()))
    })
  }
  const add = (task) =>
    run('INSERT INTO tasks(content) VALUES (?)', JSON.stringify(task)).lastInsertRowid
  function seed(day) {
    if (!get('seeded'))
      transaction(() => {
        const ids = defaults(day).map(add)
        set('shower', String(ids[1]))
        set('shave', String(ids[2]))
        set('seeded', '1')
      })
  }
  const tasks = () =>
    rows('SELECT * FROM tasks').map(({ id, content }) => ({ id, ...JSON.parse(content) }))
  return { db, rows, run, get, set, transaction, add, seed, tasks, keys: JSON.parse(get('vapid')) }
}
