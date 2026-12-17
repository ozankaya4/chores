import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanTask, occurs, localTime, shift } from '../schedule.js'
import { defaults } from '../server/defaults.js'

const seed = defaults('2026-12-17')
const [teeth, shower, shave, laundry, sheets, room, vacuum, mop, towel, bathroom, brush] = seed
test('eleven valid defaults and matching alternating days across the new year', () => {
  assert.equal(seed.length, 11)
  seed.forEach((t) => assert.deepEqual(cleanTask(t), t))
  for (let i = 0; i < 420; i++) {
    const date = shift(teeth.start, i)
    assert.equal(occurs(teeth, date), true)
    assert.equal(occurs(shower, date), i % 2 === 0)
    assert.equal(occurs(shave, date), occurs(shower, date))
  }
})
test('weekly, first weekday, last weekday and quarterly schedules', () => {
  for (const t of [laundry, room, towel]) assert(occurs(t, '2026-12-20'))
  for (const t of [vacuum, bathroom]) assert(occurs(t, '2026-12-19'))
  assert(occurs(sheets, '2027-01-01'))
  assert(!occurs(sheets, '2027-01-08'))
  assert(occurs(mop, '2027-01-02'))
  assert(occurs({ ...mop, nth: -1 }, '2027-01-30'))
  assert(!occurs(brush, '2027-01-03'))
  assert(occurs(brush, '2027-03-07'))
  assert(!occurs(shower, '2026-12-15'))
})
test('short months, leap day and every other week', () => {
  const end = { ...teeth, kind: 'monthly', start: '2028-01-31' }
  assert(occurs(end, '2028-02-29'))
  assert(!occurs(end, '2028-02-28'))
  assert(occurs(end, '2028-03-31'))
  const weekly = { ...laundry, every: 2, days: [0, 6] }
  assert(!occurs(weekly, '2026-12-21'))
  assert(occurs(weekly, '2026-12-28'))
})
test('time zones roll over independently with daylight saving', () => {
  const time = new Date('2026-07-23T21:30:00Z')
  assert.deepEqual(localTime('Europe/Istanbul', time), { day: '2026-07-24', minute: 30 })
  assert.deepEqual(localTime('Europe/London', time), { day: '2026-07-23', minute: 1350 })
})
test('invalid dates and repeat intervals are rejected', () => {
  for (const edit of [
    { time: '25:00' },
    { start: '2027-02-29' },
    { days: [] },
    { every: 0 },
    { repeat: -1 },
    { title: '  ' },
  ])
    assert.equal(cleanTask({ ...teeth, ...edit }), null)
})
