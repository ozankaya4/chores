import test from 'node:test'
import assert from 'node:assert/strict'
import { generateRequestDetails } from 'web-push'
import { randomBytes, createECDH } from 'node:crypto'
import { openStore, token } from '../server/store.js'
import { notifier, validSubscription } from '../server/push.js'
import { defaults } from '../server/defaults.js'

const endpoint = 'https://web.push.apple.com/example'
const subscription = {
  endpoint,
  keys: {
    p256dh: createECDH('prime256v1').generateKeys('base64url'),
    auth: randomBytes(16).toString('base64url'),
  },
}
async function setup() {
  const store = await openStore(':memory:', token())
  store.run("INSERT INTO sessions(id,owner) VALUES ('test',1)")
  store.run(
    "INSERT INTO devices VALUES (?, 'test', 'Europe/Istanbul', ?)",
    endpoint,
    JSON.stringify(subscription),
  )
  const id = store.add(1, defaults('2026-12-17')[0])
  return { store, id }
}
test('subscription endpoints are restricted to browser push services', () => {
  assert(validSubscription(subscription))
  assert(!validSubscription({ ...subscription, endpoint: 'https://web.push.apple.com.example.org/' }))
  assert(!validSubscription({ ...subscription, endpoint: 'http://127.0.0.1/' }))
})
test('encrypt and sign reminders, deduplicate ticks, stop after completion', async () => {
  const { store, id } = await setup()
  const received = []
  const send = async (sub, body, options) => {
    const req = generateRequestDetails(sub, body, options)
    assert(req.body.length > 50)
    received.push(JSON.parse(body))
  }
  const service = () => notifier(store, 'https://example.org', send)
  const push = service()
  const at = (minute) => new Date('2026-12-17T19:' + minute + ':00Z')
  await push.tick(at(29))
  assert.equal(received.length, 0)
  await Promise.all([push.tick(at(30)), push.tick(at(30))])
  await service().tick(at(44))
  assert.equal(received.length, 1)
  assert.equal(received[0].id, id)
  await service().tick(at(45))
  assert.equal(received.length, 2)
  store.run('INSERT INTO done VALUES (?,?)', id, '2026-12-17')
  await push.tick(new Date('2026-12-17T20:30:00Z'))
  assert.equal(received.length, 2)
  await push.tick(new Date('2026-12-18T19:30:00Z'))
  assert.equal(received.length, 3)
  store.db.close()
})
test('expired devices are dropped and no repeat is sent past midnight', async () => {
  const { store } = await setup()
  const push = notifier(store, 'https://example.org', async () => {
    throw { statusCode: 410 }
  })
  await push.tick(new Date('2026-12-17T21:00:00Z'))
  assert.equal(store.rows('SELECT * FROM devices').length, 1)
  await push.tick(new Date('2026-12-18T20:00:00Z'))
  assert.equal(store.rows('SELECT * FROM devices').length, 0)
  store.db.close()
})
