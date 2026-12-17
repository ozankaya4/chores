import { localTime } from '../schedule'
export const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
export const today = () => localTime(zone()).day
export async function api(path, data) {
  const result = await fetch(
    '/api/' + path,
    data
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        }
      : {},
  )
  if (!result.ok) {
    if (result.status === 401 && path !== 'login') window.dispatchEvent(new Event('signed-out'))
    if (path === 'admin/users' && result.status === 409) throw new Error('Bu kullanıcı adı alınmış.')
    if (path === 'admin/users' && result.status === 400) throw new Error('Kullanıcı adını kontrol et.')
    const msg =
      result.status === 429
        ? 'Çok fazla deneme. 10 dakika sonra tekrar dene.'
        : result.status === 401
          ? 'Kullanıcı adı veya şifre yanlış.'
          : path === 'password'
            ? 'Mevcut şifreyi kontrol et. Yeni şifren farklı olmalı.'
            : path === 'test'
              ? 'Bildirim gönderilemedi. Bildirimleri yeniden açmayı dene.'
              : 'Kaydedilemedi. Bilgileri kontrol et.'
    throw new Error(msg)
  }
  return result.json()
}

export const iosBrowser =
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
export const installed = () => navigator.standalone || matchMedia('(display-mode: standalone)').matches
export const supported =
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
export const worker =
  'serviceWorker' in navigator
    ? navigator.serviceWorker
        .register('/sw.js')
        .then(() => navigator.serviceWorker.ready)
        .catch(() => null)
    : Promise.resolve(null)
export async function subscribe(key) {
  if ((await Notification.requestPermission()) !== 'granted')
    throw new Error('Telefon ayarlarından bildirimlere izin ver.')
  const reg = await worker
  if (!reg) throw new Error('Sayfayı yenileyip tekrar dene.')
  const sub =
    (await reg.pushManager.getSubscription()) ||
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) =>
        c.charCodeAt(0),
      ),
    }))
  await api('subscribe', { subscription: sub, zone: zone() })
  return sub
}
export async function syncDevice(devices) {
  if (!supported || Notification.permission !== 'granted') return null
  const reg = await worker
  const sub = await reg?.pushManager.getSubscription()
  const saved = sub && devices.find((d) => d.endpoint === sub.endpoint)
  if (!saved) return null
  if (saved.zone !== zone()) await api('subscribe', { subscription: sub, zone: zone() })
  return sub
}
