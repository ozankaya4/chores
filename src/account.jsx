import React, { useState } from 'react'
import {
  IconArrowRight,
  IconEye,
  IconEyeOff,
  IconLogout,
  IconUsers,
  IconCopy,
  IconUserPlus,
  IconBell,
  IconBellOff,
  IconLock,
  IconX,
  IconDeviceMobile,
  IconChevronRight,
  IconCheck,
} from '@tabler/icons-react'
import { api, zone, iosBrowser, installed, supported, subscribe } from './client'

export const Brand = () => (
  <div className="brand">
    <img src="/icon.svg" alt="" width="36" height="36" />
    Chores
  </div>
)
export function Sheet({ title, close, children }) {
  const ref = React.useRef()
  React.useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <section>
        <header>
          <h2>{title}</h2>
          <button className="round" aria-label="Kapat" onClick={close}>
            <IconX size={21} />
          </button>
        </header>
        {children}
      </section>
    </dialog>
  )
}
function Password({ label, name, create = false }) {
  const [show, set] = useState(false)
  return (
    <label>
      {label}
      <span className="password">
        <input
          name={name}
          autoComplete={create ? 'new-password' : 'current-password'}
          minLength={create ? 10 : 1}
          maxLength={256}
          required
          type={show ? 'text' : 'password'}
          placeholder={create ? 'En az 10 karakter' : 'Şifren'}
        />
        <button
          type="button"
          aria-label={show ? 'Şifreyi gizle' : 'Şifreyi göster'}
          onClick={() => set(!show)}
        >
          {show ? <IconEyeOff /> : <IconEye />}
        </button>
      </span>
    </label>
  )
}
const requestEmail = 'hikmetozankaya@gmail.com'
const requestLink =
  'mailto:' +
  requestEmail +
  '?subject=' +
  encodeURIComponent('Chores hesap talebi') +
  '&body=' +
  encodeURIComponent('Merhaba,\n\nchores.ozankaya.net için hesap açabilir misiniz?\n\nTeşekkürler.')

export function Auth({ mode, refresh, close, username, initial = '' }) {
  const [error, set] = useState('')
  const [busy, working] = useState(false)
  const login = mode === 'login'
  async function submit(event) {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(event.target))
    if (!login && data.password !== data.confirm) return set('Şifreler eşleşmiyor.')
    working(true)
    try {
      await api(login ? 'login' : 'password', {
        ...data,
        current: initial || data.current,
        zone: zone(),
      })
      await refresh(login ? data.password : '')
      close?.()
    } catch (e) {
      set(e.message)
    } finally {
      working(false)
    }
  }
  const form = (
    <form onSubmit={submit}>
      {login ? (
        <label>
          Kullanıcı adı
          <input
            name="username"
            autoCapitalize="none"
            autoComplete="username"
            required
            placeholder="Kullanıcı adın"
          />
        </label>
      ) : (
        <>
          <input type="hidden" name="username" autoComplete="username" value={username} />
          {!initial && <Password name="current" label="Mevcut şifre" />}
        </>
      )}
      <Password label={login ? 'Şifre' : 'Yeni şifre'} name="password" create={!login} />
      {!login && <Password name="confirm" label="Yeni şifre tekrar" create />}
      {error && <p role="alert">{error}</p>}
      <button disabled={busy} className="primary">
        {login ? 'Giriş yap' : 'Şifreyi kaydet'}
        <IconArrowRight size={20} />
      </button>
    </form>
  )
  if (mode === 'change') return form
  return (
    <div className="gate">
      <div className="login">
        <div className="banner">
          <Brand />
        </div>
        <div className="inner">
          <h1>{login ? 'Hoş geldin' : 'Yeni şifreni belirle'}</h1>
          {form}
          {login && (
            <p className="accountRequest">
              Hesap talebi için <a href={requestLink}>{requestEmail}</a>
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

export function Settings({ open, username, admin, stopAtMidnight, refresh }) {
  const [pending, setPending] = useState(null)
  const checked = pending ?? stopAtMidnight
  const [error, setError] = useState('')
  async function changeCutoff(event) {
    const next = event.target.checked
    setPending(next)
    setError('')
    try {
      await api('preferences', { stopAtMidnight: next })
      await refresh()
    } catch {
      setError('Ayar güncellenemedi. Bağlantını kontrol et.')
    } finally {
      setPending(null)
    }
  }
  return (
    <div className="stack">
      <div className="userRow">
        <strong>{username}</strong>
        {admin && <small>Süper admin</small>}
      </div>
      {admin && (
        <button className="menu" onClick={() => open('users')}>
          <IconUsers />
          Kullanıcılar
          <IconChevronRight />
        </button>
      )}
      <button className="menu" onClick={() => open('push')}>
        <IconBell />
        Bildirimler
        <IconChevronRight />
      </button>
      <div className="midnight">
        <label className="switch">
          Gece yarısında bildirimleri durdur
          <input
            type="checkbox"
            checked={checked}
            disabled={pending !== null}
            onChange={changeCutoff}
            aria-describedby="midnight-info"
          />
        </label>
        <small id="midnight-info" role="status">
          {checked
            ? 'Tekrarlar her cihazda yerel saatle 00.00’da durur.'
            : 'İşi tamamlayana veya bir sonraki zamanı gelene kadar hatırlatmalar sürer.'}
        </small>
        {error && <p role="alert">{error}</p>}
      </div>
      <button className="menu" onClick={() => open('install')}>
        <IconDeviceMobile />
        Ana ekrana ekle
        <IconChevronRight />
      </button>
      <button className="menu" onClick={() => open('change')}>
        <IconLock />
        Şifre değiştir
        <IconChevronRight />
      </button>
      <button className="menu danger" onClick={() => open('logout')}>
        <IconLogout />
        Çıkış yap
      </button>
    </div>
  )
}
export function Install() {
  return installed() ? (
    <p>Chores ana ekranından çalışıyor.</p>
  ) : (
    <p>
      {iosBrowser
        ? 'Safari’de Paylaş → Ana Ekrana Ekle → Ekle.'
        : 'Chrome menüsünden “Ana ekrana ekle” veya “Uygulamayı yükle” seçeneğine dokun.'}{' '}
      Sonra Chores’u ana ekranından aç.
    </p>
  )
}
export function PushPanel({ device, data, refresh }) {
  const [busy, set] = useState(false)
  const [message, say] = useState('')
  async function act(action) {
    set(true)
    say('')
    try {
      if (action === 'on') await subscribe(data.key)
      else {
        await api(action, { endpoint: device.endpoint })
        if (action === 'unsubscribe') await device.unsubscribe()
        else say('Deneme bildirimi gönderildi.')
      }
      await refresh()
    } catch (e) {
      say(e.message)
    } finally {
      set(false)
    }
  }
  if (iosBrowser && !installed()) return <Install />
  if (!supported)
    return <p>Bu tarayıcı bildirimleri desteklemiyor. Güncel Safari veya Chrome ile dene.</p>
  if (Notification.permission === 'denied')
    return <p>Bu cihazda bildirim izni kapalı. Ayarlardan Chores için bildirimlere izin ver.</p>
  return (
    <div className="stack">
      {device ? (
        <>
          <strong className="status">
            <IconCheck />
            Bu cihazda açık
          </strong>
          <p>{zone()} · Saat dilimi uygulama açıldığında güncellenir.</p>
          <button className="primary" disabled={busy} onClick={() => act('test')}>
            Deneme bildirimi gönder
          </button>
          <button className="quiet" disabled={busy} onClick={() => act('unsubscribe')}>
            <IconBellOff />
            Bildirimleri kapat
          </button>
        </>
      ) : (
        <>
          <p>İşlerin zamanı geldiğinde bu cihazda hatırlat.</p>
          <button className="primary" disabled={busy} onClick={() => act('on')}>
            <IconBell />
            Bildirimleri aç
          </button>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  )
}

export function Users() {
  const [users, list] = useState([])
  const [created, show] = useState(null)
  const [copied, copy] = useState(false)
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  React.useEffect(() => {
    api('admin/users')
      .then(list)
      .catch((e) => warn(e.message))
  }, [created])
  async function reissue(username) {
    if (!window.confirm(username + ' için eski geçici şifre iptal edilip yenisi oluşturulsun mu?'))
      return
    wait(true)
    warn('')
    try {
      show({ ...(await api('admin/reissue', { username })), renewed: true })
    } catch (e) {
      warn(e.message)
    } finally {
      wait(false)
    }
  }
  async function create(e) {
    e.preventDefault()
    const username = new FormData(e.target).get('username')
    warn('')
    wait(true)
    try {
      show(await api('admin/users', { username }))
    } catch (e) {
      warn(e.message)
    } finally {
      wait(false)
    }
  }
  async function copyLogin() {
    try {
      await navigator.clipboard.writeText(
        [
          location.origin,
          'Kullanıcı adı: ' + created.username,
          'Geçici şifre: ' + created.password,
        ].join('\n'),
      )
      copy(true)
    } catch {
      warn('Bilgileri seçerek kopyalayabilirsin.')
    }
  }
  if (created)
    return (
      <div className="stack">
        <strong className="status">
          <IconCheck />
          {created.renewed ? 'Geçici şifre yenilendi' : 'Hesap açıldı'}
        </strong>
        <div className="credentials">
          <small>Kullanıcı adı</small>
          <strong>{created.username}</strong>
          <small>Geçici şifre</small>
          <code>{created.password}</code>
        </div>
        <p>Bu şifre yalnızca burada görünür. Kullanıcı ilk girişte kendi şifresini belirler.</p>
        {error && <p role="alert">{error}</p>}
        <button className="primary" onClick={copyLogin}>
          {copied ? (
            <>
              <IconCheck />
              Kopyalandı
            </>
          ) : (
            <>
              <IconCopy size={21} />
              Giriş bilgilerini kopyala
            </>
          )}
        </button>
        <button
          className="quiet"
          onClick={() => {
            show(null)
            copy(false)
            warn('')
          }}
        >
          Listeye dön
        </button>
      </div>
    )
  return (
    <div className="stack">
      <form onSubmit={create}>
        <label>
          Kullanıcı adı
          <input
            name="username"
            placeholder="Örn. deniz"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck="false"
            required
            minLength={3}
            maxLength={32}
            pattern="[a-zA-Z0-9][a-zA-Z0-9_.\-]{2,31}"
          />
        </label>
        <small>3–32 karakter · a–z, 0–9, nokta, tire veya alt çizgi</small>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          <IconUserPlus size={21} />
          Hesap aç
        </button>
      </form>
      {users.map((user) => (
        <div className="userRow" key={user.username}>
          <div>
            <strong>{user.username}</strong>
            <small>{user.first ? 'İlk giriş bekleniyor' : 'Aktif'}</small>
          </div>
          {!!user.first && (
            <button disabled={busy} className="link" onClick={() => reissue(user.username)}>
              Geçici şifreyi yenile
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
