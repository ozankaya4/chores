import { mkdirSync, readFileSync } from 'node:fs'
import { openStore } from './store.js'
import { notifier } from './push.js'
import { createApp } from './api.js'

const {
  PORT = 3000,
  DATA_DIR = 'data',
  ORIGIN = 'http://localhost:' + PORT,
  INITIAL_PASSWORD_FILE,
} = process.env
mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 })
const password = INITIAL_PASSWORD_FILE
  ? readFileSync(INITIAL_PASSWORD_FILE, 'utf8').trim()
  : process.env.INITIAL_PASSWORD
const store = await openStore(DATA_DIR + '/chores.sqlite', password)
const push = notifier(store, process.env.VAPID_SUBJECT || ORIGIN)
const app = createApp(store, push, ORIGIN)
const check = () => push.tick().catch((e) => console.error('Reminder error', e.code || e.name))
app.listen(Number(PORT), process.env.HOST || '127.0.0.1', () => {
  console.log('Listening at ' + ORIGIN)
  check()
  setInterval(check, 30000)
})
