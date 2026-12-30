import { generateVAPIDKeys, sendNotification, setVapidDetails, type VapidKeys } from 'web-push'
import { addDays, charges, todayIn } from '../shared/schedule'
import type { Store } from './store'

export interface PushTarget { endpoint: string; keys: { p256dh: string; auth: string } }
export type SendPush = (target: PushTarget, payload: string) => Promise<unknown>

// Only the browsers' own push services, so the server can never be pointed at another address.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.apple\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/]
export function isPushEndpoint(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.port && PUSH_HOSTS.some((host) => host.test(url.hostname))
  } catch { return false }
}

/** Creates this installation's push identity once and keeps it, encrypted, in the database. */
export async function setUpPush({ db, vault }: Store, contact: string) {
  const fresh = vault.sealAccount(generateVAPIDKeys(), 'push-identity')
  await db.query("insert into app_state (key, value) values ('push-identity', $1) on conflict do nothing", [fresh])
  const [row] = await db.query("select value from app_state where key = 'push-identity'")
  let keys: VapidKeys
  try {
    keys = vault.openAccount(row.value, 'push-identity')
  } catch {
    throw new Error('This database was set up with a different APP_ENCRYPTION_KEY. Use the key it was first set up with.')
  }
  setVapidDetails(contact, keys.publicKey, keys.privateKey)
  return keys.publicKey
}

export const sendPush: SendPush = (target, payload) => sendNotification(target, payload, { TTL: 12 * 3600, timeout: 10_000 })

export async function pushToUser({ db, vault }: Store, userId: string, message: { title: string; body: string }, send: SendPush) {
  const rows = await db.query('select endpoint_hash, data from push_subscriptions where user_id = $1', [userId])
  let delivered = 0
  for (const row of rows) {
    try {
      await send(vault.openAccount<PushTarget>(row.data, `push:${userId}`), JSON.stringify(message))
      delivered++
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode
      if (status === 404 || status === 410) await db.query('delete from push_subscriptions where endpoint_hash = $1', [row.endpoint_hash])
      else console.warn('A push notification was not delivered:', status ?? (err as Error).message)
    }
  }
  return delivered
}

/** Sends each due reminder once per person, from 9 in the morning in the household's time zone. */
export async function sendDueReminders(store: Store, send: SendPush = sendPush, now = new Date()) {
  const { db } = store
  const rows = await db.query(
    'select distinct m.household_id, m.user_id from memberships m join push_subscriptions p on p.user_id = m.user_id')
  const people = Map.groupBy(rows, (r) => r.household_id as string)
  for (const [householdId, members] of people) {
    const household = await store.household(householdId)
    if (!household) continue
    const { timezone, name } = household.settings
    const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', hourCycle: 'h23' }).format(now))
    if (hour < 9) continue
    const today = todayIn(timezone, now)
    for (const charge of charges(await household.items(), today, addDays(today, 30))) {
      const days = charge.item.remindDays.find((d) => addDays(today, d) === charge.date)
      if (days === undefined || charge.paid) continue
      const when = days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`
      const price = new Intl.NumberFormat('en', { style: 'currency', currency: charge.currency }).format(charge.amount)
      const message = { title: `${charge.item.name} ${charge.item.autoPay ? 'renews' : 'is due'} ${when}`, body: `${price} · ${name}` }
      for (const { user_id } of members) {
        const key = [user_id, charge.item.id, charge.date, days]
        const claimed = await db.query(
          'insert into reminders_sent (user_id, item_id, due, days) values ($1, $2, $3, $4) on conflict do nothing returning user_id', key)
        if (!claimed.length) continue
        const delivered = await pushToUser(store, user_id, message, send)
        if (!delivered) await db.query('delete from reminders_sent where user_id = $1 and item_id = $2 and due = $3 and days = $4', key)
      }
    }
  }
  await db.query("delete from reminders_sent where due < current_date - 60")
}
