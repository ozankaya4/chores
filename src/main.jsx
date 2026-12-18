import React, { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { IconBell, IconArrowRight } from '@tabler/icons-react'
import '@fontsource-variable/manrope'
import './style.css'
import { validDay } from '../schedule'
import { api, today, worker, installed, iosBrowser, syncDevice } from './client'
import { Auth, Brand, Sheet, Settings, PushPanel, Install, Users } from './account'
import { Planner, Navigation } from './planner'
import { Editor } from './editor'

const titles = {
  settings: 'Ayarlar',
  logout: 'Çıkış yap',
  users: 'Kullanıcılar',
  change: 'Şifre değiştir',
  push: 'Bildirimler',
  install: 'Ana ekrana ekle',
  new: 'Yeni iş',
  edit: 'İşi düzenle',
}
const params = new URLSearchParams(location.search)
const deep = params.get('day')
if (location.search) history.replaceState(null, '', '/')
function App() {
  const [data, set] = useState()
  const [now, setNow] = useState(today)
  const [day, select] = useState(validDay(deep) ? deep : now)
  const [target, focus] = useState(Number(params.get('task')))
  const [device, setDevice] = useState()
  const [page, tab] = useState('today')
  const [panel, open] = useState('')
  const [loggingOut, setLoggingOut] = useState(false)
  const [task, pick] = useState()
  const [editDay, setEditDay] = useState()
  const [toast, flash] = useState('')
  const initial = useRef('')
  const version = useRef(0)
  const active = useRef(new Set())
  const dateRef = useRef(now)
  function clear() {
    set(null)
    setDevice(undefined)
    open('')
    tab('today')
    initial.current = ''
  }
  function notify(msg) {
    flash(msg)
  }
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => flash(''), 2800)
      return () => clearTimeout(timer)
    }
  }, [toast])
  async function refresh(password) {
    const n = ++version.current
    const result = await api('state')
    if (n !== version.current) return
    if (result.first) {
      if (password) initial.current = password
    } else {
      initial.current = ''
      syncDevice(result.devices)
        .then((sub) => {
          if (n === version.current) setDevice(sub)
        })
        .catch(() => setDevice(null))
    }
    set(result)
  }
  useEffect(() => {
    function update() {
      if (document.hidden) return
      const current = today()
      if (dateRef.current !== current) {
        const prev = dateRef.current
        dateRef.current = current
        select((d) => (d === prev ? current : d))
        setNow(current)
      }
      refresh().catch(() => {})
    }
    function jump({ data }) {
      if (validDay(data?.day)) {
        // The first foreground event after midnight must not replace a notification's date.
        dateRef.current = today()
        setNow(dateRef.current)
        select(data.day)
        focus(data.id)
        tab('today')
        open('')
        update()
      }
    }
    window.addEventListener('signed-out', clear)
    document.addEventListener('visibilitychange', update)
    navigator.serviceWorker?.addEventListener('message', jump)
    worker.catch(() => {})
    const timer = setInterval(() => {
      if (!document.hidden && !active.current.size && document.querySelector('nav')) update()
    }, 60000)
    refresh().catch(() => set((old) => (old === undefined ? false : old)))
    return () => {
      window.removeEventListener('signed-out', clear)
      document.removeEventListener('visibilitychange', update)
      navigator.serviceWorker?.removeEventListener('message', jump)
      clearInterval(timer)
    }
  }, [])
  useEffect(() => {
    if (target && data?.tasks) {
      document.getElementById('task-' + target)?.scrollIntoView({ block: 'center' })
      const timer = setTimeout(() => focus(0), 3500)
      return () => clearTimeout(timer)
    }
  }, [target, data])
  function go(key) {
    if (key === 'settings' || key === 'new') return open(key)
    if (key === 'today') select(now)
    tab(key)
    window.scrollTo(0, 0)
  }
  async function mark(t, done) {
    const id = t.id
    if (active.current.has(id)) return
    active.current.add(id)
    function patch(value) {
      set((prev) =>
        prev?.tasks
          ? {
              ...prev,
              done: value
                ? [...prev.done, { task: id, day }]
                : prev.done.filter((d) => d.task !== id || d.day !== day),
            }
          : prev,
      )
    }
    patch(done)
    try {
      await api('done', { id, day, done })
      if (done && navigator.serviceWorker) {
        const reg = await worker
        const notes = await reg?.getNotifications?.({ tag: 'task-' + id + '-' + day }).catch(() => [])
        notes?.forEach((n) => n.close())
      }
    } catch {
      patch(!done)
      notify('Kaydedilemedi. Bağlantını kontrol et.')
    } finally {
      active.current.delete(id)
    }
  }
  const close = () => open('')
  async function confirmLogout() {
    if (loggingOut) return
    setLoggingOut(true)
    try {
      await api('logout', {})
      device?.unsubscribe().catch(() => {})
      clear()
    } catch {
      close()
      notify('Çıkış yapılamadı. Tekrar dene.')
    } finally {
      setLoggingOut(false)
    }
  }
  if (data === undefined)
    return (
      <div className="gate">
        <Brand />
      </div>
    )
  if (data === false)
    return (
      <div className="gate">
        <button className="primary" onClick={() => location.reload()}>
          Tekrar dene
        </button>
      </div>
    )
  if (!data || data.first)
    return (
      <Auth
        key={data ? 'first' : 'login'}
        mode={data ? 'first' : 'login'}
        refresh={refresh}
        username={data?.username}
        initial={initial.current}
      />
    )
  return (
    <div className="app">
      <header className="top">
        <Brand />
        <button className="round" aria-label="Bildirimler" onClick={() => open('push')}>
          <IconBell stroke={1.8} />
          {!device && <i />}
        </button>
      </header>
      <Planner
        {...{ page, data, day, now, select, mark, target }}
        restore={async (t) => {
          try {
            await api('occurrence', { id: t.id, day, action: 'restore' })
            await refresh()
            notify('İş geri alındı')
          } catch (e) {
            notify(e.message)
          }
        }}
        edit={(t) => {
          pick(data.tasks.find((base) => base.id === t.id))
          setEditDay(day)
          open('edit')
        }}
      />
      {device === null && page === 'today' && (
        <button className="prompt" onClick={() => open('push')}>
          <IconBell size={20} />
          {iosBrowser && !installed() ? 'Ana ekrana ekle' : 'Bildirimleri aç'}
          <IconArrowRight size={19} />
        </button>
      )}
      <Navigation page={page} go={go} />
      {panel && (
        <Sheet key={panel} title={titles[panel]} close={close}>
          {panel === 'settings' && (
            <Settings
              username={data.username}
              admin={data.admin}
              stopAtMidnight={data.stopAtMidnight}
              refresh={refresh}
              open={open}
            />
          )}
          {panel === 'logout' && (
            <div className="stack">
              <p>Çıkış yapmak istediğine emin misin? Bu cihazdaki bildirimler de duracak.</p>
              <button className="quiet danger" disabled={loggingOut} onClick={confirmLogout}>
                {loggingOut ? 'Çıkış yapılıyor…' : 'Evet, çıkış yap'}
              </button>
              <button className="primary" disabled={loggingOut} onClick={() => open('settings')}>
                Vazgeç
              </button>
            </div>
          )}
          {panel === 'change' && (
            <Auth
              username={data.username}
              mode="change"
              refresh={refresh}
              close={() => {
                close()
                notify('Şifre değiştirildi')
              }}
            />
          )}
          {panel === 'users' && data.admin && <Users />}
          {panel === 'install' && <Install />}
          {panel === 'push' && <PushPanel {...{ device, data, refresh }} />}
          {['new', 'edit'].includes(panel) && (
            <Editor
              stopAtMidnight={data.stopAtMidnight}
              partner={
                panel === 'edit' && task.id === data.pair[0]
                  ? data.tasks.find((t) => t.id === data.pair[1])
                  : null
              }
              task={panel === 'edit' ? task : null}
              dated={page !== 'list' && panel === 'edit'}
              day={panel === 'edit' ? editDay : page === 'list' ? now : day}
              finish={async (msg) => {
                await refresh()
                close()
                notify(msg)
              }}
            />
          )}
        </Sheet>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')).render(<App />)
