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

test('device ownership, custom times, repeats, mute, skip and the next normal day', async () => {
  const { store, id } = await setup()
  const second = 'https://web.push.apple.com/second'
  store.run("INSERT INTO accounts(username,password,first) VALUES ('guest','unused',0)")
  store.run("INSERT INTO sessions(id,owner) VALUES ('guest-session',2)")
  store.run(
    "INSERT INTO devices VALUES (?, 'guest-session', 'Europe/Istanbul', ?)",
    second,
    JSON.stringify({ ...subscription, endpoint: second }),
  )
  const other = store.add(2, defaults('2026-12-17')[0])
  const inbox = []
  const push = notifier(store, 'https://example.org', async (sub, body) =>
    inbox.push([sub.endpoint, JSON.parse(body).id]),
  )
  const tick = (time) => push.tick(new Date('2026-12-' + time + ':00Z'))
  const task = store.tasks(1)[0]
  store.setOverride(task, '2026-12-17', { time: '23:00', repeat: 10 })
  store.setOverride(task, '2026-12-18', { skipped: true })
  store.setOverride(task, '2026-12-19', { notify: false })
  await tick('17T19:30')
  assert.deepEqual(inbox, [[second, other]])
  store.run("DELETE FROM sessions WHERE id='guest-session'")
  await tick('17T20:00')
  await tick('17T20:09')
  assert.equal(inbox.length, 2)
  await tick('17T20:10')
  await tick('18T19:30')
  await tick('19T19:30')
  assert.deepEqual(inbox.slice(1), [
    [endpoint, id],
    [endpoint, id],
  ])
  await tick('20T19:30')
  assert.equal(inbox.length, 4)
  store.db.close()
})

test('rescheduling a one-shot alert clears only that date delivery', async () => {
  const { store, id } = await setup()
  const sent = []
  const push = notifier(store, 'https://example.org', async (sub, body) =>
    sent.push(JSON.parse(body).body),
  )
  await push.tick(new Date('2026-12-17T19:30:00Z'))
  store.setOverride(store.tasks(1)[0], '2026-12-17', { time: '22:40', repeat: 0 })
  await push.tick(new Date('2026-12-17T19:39:00Z'))
  assert.equal(sent.length, 1)
  await push.tick(new Date('2026-12-17T19:40:00Z'))
  assert.match(sent[1], /22:40/)
  store.updateTask(store.tasks(1)[0], { ...defaults('2026-12-17')[0], time: '20:00' })
  await push.tick(new Date('2026-12-17T20:00:00Z'))
  assert.equal(sent.length, 2)
  store.db.close()
})

test('midnight follows device time and preserves the original day, delay and tag after restart', async () => {
  const { store, id } = await setup()
  const sent = []
  const tick = async (instant) =>
    notifier(store, 'https://example.org', async (sub, body, options) => {
      sent.push({ ...JSON.parse(body), ttl: options.TTL })
    }).tick(new Date(instant))
  store.setOverride(store.tasks(1)[0], '2026-12-17', { time: '23:57', repeat: 10 })
  store.setOverride(store.tasks(1)[0], '2026-12-18', { time: '23:57', repeat: 10 })
  await tick('2026-12-17T20:57:00Z')
  assert.equal(sent[0].ttl, 180)
  await tick('2026-12-17T21:07:00Z')
  assert.equal(sent.length, 1)
  await tick('2026-12-18T20:57:00Z')
  store.run('UPDATE accounts SET stop_at_midnight=0 WHERE id=1')
  await tick('2026-12-18T21:06:00Z')
  assert.equal(sent.length, 2)
  await tick('2026-12-18T21:07:00Z')
  assert.equal(sent.length, 3)
  assert.equal(sent[2].day, '2026-12-18')
  assert.equal(sent[2].tag, sent[1].tag)
  assert.match(sent[2].body, /18 .*23:57/)
  store.run('INSERT INTO done VALUES (?,?)', id, sent[2].day)
  await tick('2026-12-18T21:17:00Z')
  assert.equal(sent.length, 3)
  await tick('2026-12-19T19:30:00Z')
  assert.equal(sent[3].day, '2026-12-19')
  store.db.close()
})

test('the next scheduled time supersedes an overnight repeat and one-shot alerts never repeat', async () => {
  const { store, id } = await setup()
  store.run('UPDATE accounts SET stop_at_midnight=0 WHERE id=1')
  const task = store.tasks(1)[0]
  store.setOverride(task, '2026-12-18', { time: '00:45', repeat: 0 })
  const sent = []
  const push = notifier(store, 'https://example.org', async (sub, body) => sent.push(JSON.parse(body)))
  for (const hm of ['19:30', '21:30', '21:45', '22:15']) {
    await push.tick(new Date('2026-12-17T' + hm + ':00Z'))
  }
  assert.deepEqual(
    sent.map((n) => n.day),
    ['2026-12-17', '2026-12-17', '2026-12-18'],
  )
  assert.match(sent[2].body, /Vakti geldi/)
  assert.equal(store.rows('SELECT day FROM deliveries WHERE task=?', id).length, 1)
  store.db.close()
})

test('an infrequent job keeps repeating until the cutoff is restored', async () => {
  const { store, id } = await setup()
  store.run('UPDATE accounts SET stop_at_midnight=0 WHERE id=1')
  const task = store.tasks(1)[0]
  store.updateTask(task, { ...defaults('2026-12-17')[0], kind: 'once' })
  const sent = []
  const push = notifier(store, 'https://example.org', async (sub, body) => sent.push(JSON.parse(body)))
  await push.tick(new Date('2026-12-17T19:30:00Z'))
  await push.tick(new Date('2026-12-20T03:00:00Z'))
  assert.equal(sent[1].day, '2026-12-17')
  store.run('UPDATE accounts SET stop_at_midnight=1 WHERE id=1')
  await push.tick(new Date('2026-12-20T03:30:00Z'))
  assert.equal(sent.length, 2)
  store.db.close()
})

test('skipping yesterday after midnight stops its repeats without changing today', async () => {
  const { store, id } = await setup()
  store.run('UPDATE accounts SET stop_at_midnight=0 WHERE id=1')
  const sent = []
  const push = notifier(store, 'https://example.org', async (sub, body) =>
    sent.push(JSON.parse(body).day),
  )
  await push.tick(new Date('2026-12-17T19:30:00Z'))
  await push.tick(new Date('2026-12-17T21:00:00Z'))
  store.setOverride(store.tasks(1)[0], '2026-12-17', { skipped: true })
  await push.tick(new Date('2026-12-17T21:15:00Z'))
  await push.tick(new Date('2026-12-18T19:30:00Z'))
  assert.deepEqual(sent, ['2026-12-17', '2026-12-17', '2026-12-18'])
  store.db.close()
})
