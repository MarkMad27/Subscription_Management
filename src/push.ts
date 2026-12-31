import { call } from './backend'

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
export const isInstalled = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
export const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

export async function currentPush() {
  if (!pushSupported()) return null
  return (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() ?? null
}

export async function turnOnPush() {
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked. Allow them for this site in your browser or phone settings.')
  const { key } = await call<{ key: string }>('GET', '/push/key')
  const registration = await navigator.serviceWorker.ready
  const bytes = Uint8Array.from(atob(key.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes })
  try {
    await call('POST', '/push/subscribe', subscription.toJSON())
  } catch (err) {
    await subscription.unsubscribe()
    throw err
  }
}

export async function turnOffPush() {
  const subscription = await currentPush()
  if (!subscription) return
  await call('POST', '/push/unsubscribe', { endpoint: subscription.endpoint }).catch(() => {})
  await subscription.unsubscribe()
}

/** Stops notifications on this device first, because that needs the sign-in. */
export async function signOut() {
  await turnOffPush().catch(() => {})
  await call('POST', '/auth/logout')
}
