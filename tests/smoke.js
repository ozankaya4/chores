import { chromium } from 'playwright'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { createApp } from '../server/api.js'
import { openStore, token } from '../server/store.js'

const initial = token(),
  password = token()
const origin = 'http://127.0.0.1:38781'
const store = await openStore(':memory:', initial)
const server = createApp(store, {}, origin).listen(38781, '127.0.0.1')
await once(server, 'listening')
const browser = await chromium.launch()
try {
  const p = await browser.newPage({
    viewport: { width: 360, height: 760 },
    timezoneId: 'Europe/Istanbul',
    isMobile: true,
  })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(5000)
  const button = (name) => p.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const submit = () => p.locator('form .primary').click()
  const fit = async () =>
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await p.goto(origin)
  await p.fill('[name=username]', 'ozan')
  await p.fill('[name=password]', initial)
  await submit()
  await p.fill('[name=confirm]', password)
  await p.fill('[name=password]', password)
  await submit()
  await p.waitForSelector('nav')
  await fit()
  assert.equal(store.tasks(1).length, 11)
  const first = p.getByRole('checkbox', { name: 'Duş al' })
  await Promise.all([p.waitForResponse('**/api/done'), first.click()])
  await p.reload()
  await first.waitFor()
  assert.equal(await first.getAttribute('aria-checked'), 'true')
  await click('Duş al düzenle')
  await p.locator('input[type=number]').first().fill('3')
  await submit()
  await p.waitForSelector('dialog', { state: 'detached' })
  assert.equal(store.tasks(1).find((t) => t.icon === 'Razor').every, 3)
  await click('Takvim')
  await click('Sonraki ay')
  await click('Önceki ay')
  await p.locator('nav [aria-label=Bugün]').click()
  await click('İş ekle')
  await p.fill('[aria-label="İş adı"]', 'Kediyi besle')
  await click('Simge seç')
  await click('Diğer')
  await click('Cat')
  await p.locator('select').first().selectOption('weekly')
  await fit()
  await submit()
  await p.waitForSelector('dialog', { state: 'detached' })
  await click('Tüm işler')
  await click('Kediyi besle düzenle')
  await p.fill('input[type=time]', '08:10')
  await submit()
  await p.waitForSelector('dialog', { state: 'detached' })
  assert.equal(store.tasks(1).at(-1).time, '08:10')
  await click('Kediyi besle düzenle')
  await click('İşi sil')
  await click('Evet, sil')
  await p.waitForSelector('dialog', { state: 'detached' })
  assert.equal(store.tasks(1).length, 11)
  await click('Ayarlar')
  await click('Çıkış yap')
  await p.waitForSelector('[name=username]')
  assert.equal(store.rows('SELECT * FROM sessions').length, 0)
  assert.deepEqual(errors, [])
  console.log('Mobile flow passed')
} finally {
  await browser.close()
  server.close()
  store.db.close()
}
