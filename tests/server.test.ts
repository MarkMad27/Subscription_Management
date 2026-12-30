import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../server/app'
import { open, seal, Vault } from '../server/crypto'
import { openDb, type Db } from '../server/db'
import { isPushEndpoint, sendDueReminders, setUpPush } from '../server/reminders'
import { Store } from '../server/store'
import { addDays, todayIn } from '../shared/schedule'
import type { Item, Me, Snapshot } from '../shared/types'

let db: Db, store: Store, server: Server, base: string
const pushed: string[] = []
const send = async (_target: unknown, payload: string) => { pushed.push(JSON.parse(payload).title) }

beforeAll(async () => {
  db = await openDb()
  store = new Store(db, new Vault('test-secret-that-is-long-enough-to-use'))
  const app = createApp(store, { production: false, pushKey: 'key', send, signInLimit: 1000 })
  server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)) })
  base = `http://localhost:${(server.address() as AddressInfo).port}`
}, 60_000)
afterAll(async () => { server.closeAllConnections(); server.close(); await db.close() })

class Browser {
  cookie = ''
  async send(method: string, path: string, body?: unknown, headers: Record<string, string> = { 'X-Requested-With': 'duekeeper' }) {
    const res = await fetch(`${base}/api${path}`, { method, headers: { ...headers, 'Content-Type': 'application/json', cookie: this.cookie }, body: body === undefined ? undefined : JSON.stringify(body) })
    const set = res.headers.get('set-cookie')
    if (set) this.cookie = set.split(';')[0]
    return { status: res.status, body: (await res.json()) as any }
  }
  async signUp(name: string) {
    const res = await this.send('POST', '/auth/signup', { name, email: `${name}@Example.com`, password: 'a long password', household: { name: `${name} home`, currency: 'USD', timezone: 'UTC' } })
    expect(res.status).toBe(201)
    return { me: res.body.me as Me, id: res.body.me.households[0].id as string, code: res.body.recoveryCode as string }
  }
  home = async (id: string) => (await this.send('GET', `/households/${id}`)).body as Snapshot
}
const today = todayIn('UTC')
const expense = (patch = {}) => ({ name: 'Secretflix', amount: 12.5, currency: 'USD', unit: 'month', every: 1, firstDate: today, category: 'Streaming', ...patch })

describe('encryption', () => {
  it('ties each value to its place and key', () => {
    const key = Buffer.alloc(32, 1)
    const sealed = seal(key, { a: 1 }, 'here')
    expect(open(key, sealed, 'here')).toEqual({ a: 1 })
    expect(() => open(key, sealed, 'elsewhere')).toThrow()
    expect(() => open(Buffer.alloc(32, 2), sealed, 'here')).toThrow()
  })

  it('keeps deriving the same keys, so existing data stays readable', () => {
    expect(new Vault('test-secret-that-is-long-enough-to-use').emailIndex('a@example.com')).toBe('9243fb1a62b2d78e633d8799214303e788a4537e2584b3af5c11c59923627d65')
  })

  it('refuses to start on a database that belongs to another key', async () => {
    await setUpPush(store, 'mailto:a@example.com')
    await expect(setUpPush(new Store(db, new Vault('another-secret-that-is-long-enough')), 'mailto:a@example.com')).rejects.toThrow('different APP_ENCRYPTION_KEY')
    await setUpPush(store, 'mailto:a@example.com')
  })

  it('stores nothing readable in the database', async () => {
    const browser = new Browser()
    const { id } = await browser.signUp('Zebediah')
    await browser.send('POST', `/households/${id}/items`, expense())
    await browser.send('GET', `/households/${id}`)
    let dump = ''
    for (const table of ['users', 'sessions', 'households', 'memberships', 'items', 'activity']) dump += JSON.stringify(await db.query(`select * from ${table}`))
    for (const secret of ['Secretflix', 'Zebediah', 'zebediah', 'example.com', '12.5', browser.cookie.split('=')[1]]) expect(dump).not.toContain(secret)
  })
})

describe('accounts', () => {
  it('signs in, refuses wrong passwords and recovers with the code once', async () => {
    const browser = new Browser()
    const { code } = await browser.signUp('Rosa')
    const other = new Browser()
    expect((await other.send('POST', '/auth/login', { email: 'rosa@example.com', password: 'wrong password' })).status).toBe(401)
    expect((await other.send('POST', '/auth/login', { email: 'ROSA@example.com', password: 'a long password' })).status).toBe(200)
    const recover = { email: 'rosa@example.com', code: code.toLowerCase(), password: 'another password' }
    expect((await other.send('POST', '/auth/recover', recover)).status).toBe(200)
    expect((await browser.send('GET', '/me')).status).toBe(401)
    expect((await other.send('POST', '/auth/recover', recover)).status).toBe(401)
    expect((await browser.send('POST', '/auth/signup', { name: 'R', email: 'rosa@example.com', password: 'a long password', household: { name: 'x', currency: 'USD', timezone: 'UTC' } })).status).toBe(409)
  })

  it('refuses changes sent by another website', async () => {
    expect((await new Browser().send('POST', '/auth/logout', {}, {})).status).toBe(403)
  })

  it('deletes the account and households nobody else uses', async () => {
    const browser = new Browser()
    const { id } = await browser.signUp('Gone')
    expect((await browser.send('DELETE', '/me', { password: 'nope' })).status).toBe(403)
    expect((await browser.send('DELETE', '/me', { password: 'a long password' })).status).toBe(200)
    expect(await db.query('select 1 from households where id = $1', [id])).toHaveLength(0)
  })
})

describe('households', () => {
  it('keeps households apart, and gives each role its own rights', async () => {
    const [owner, guest, stranger] = [new Browser(), new Browser(), new Browser()]
    const { id, me } = await owner.signUp('Olga')
    const guestAccount = await guest.signUp('Gus')
    await stranger.signUp('Sam')
    const { body: item } = await owner.send('POST', `/households/${id}/items`, expense())

    expect((await stranger.send('GET', `/households/${id}`)).status).toBe(404)
    expect((await stranger.send('PUT', `/households/${id}/items/${item.id}`, { ...item, name: 'x' })).status).toBe(404)
    const strangerHome = (await stranger.send('GET', '/me')).body.households[0].id
    expect((await stranger.send('PUT', `/households/${strangerHome}/items/${item.id}`, { ...expense(), rev: 1 })).status).toBe(404)

    const { token } = (await owner.send('POST', `/households/${id}/invites`, { role: 'viewer' })).body
    expect((await guest.send('GET', `/invites/${token}`)).body).toEqual({ household: 'Olga home', role: 'viewer' })
    expect((await guest.send('POST', `/invites/${token}/accept`)).body.id).toBe(id)
    expect((await stranger.send('POST', `/invites/${token}/accept`)).status).toBe(404)
    expect((await guest.home(id)).items[0].name).toBe('Secretflix')
    expect((await guest.send('POST', `/households/${id}/items`, expense())).status).toBe(403)
    expect((await guest.send('POST', `/households/${id}/invites`, { role: 'owner' })).status).toBe(403)

    await owner.send('PATCH', `/households/${id}/members/${guestAccount.me.id}`, { role: 'editor' })
    expect((await guest.send('POST', `/households/${id}/items`, expense({ ownerId: guestAccount.me.id }))).status).toBe(201)
    expect((await guest.send('PATCH', `/households/${id}/members/${guestAccount.me.id}`, { role: 'owner' })).status).toBe(403)
    expect((await owner.send('DELETE', `/households/${id}/members/${me.id}`)).status).toBe(409)

    const { feedPath } = await guest.home(id)
    expect((await fetch(base + feedPath)).status).toBe(200)
    const reminder = `${base}${feedPath.replace('.ics', '')}/${item.id}.ics`
    expect(await (await fetch(reminder)).text()).toContain('RRULE:FREQ=MONTHLY')
    expect((await fetch(reminder.replace(item.id, 'other'))).status).toBe(404)
    await owner.send('DELETE', `/households/${id}/members/${guestAccount.me.id}`)
    expect((await guest.send('GET', `/households/${id}`)).status).toBe(404)
    expect((await fetch(base + feedPath)).status).toBe(404)
    expect((await fetch(reminder)).status).toBe(404)
    expect((await owner.home(id)).items.every((i) => i.ownerId === '')).toBe(true)
  })

  it('turns away rent and utilities, but lets stored ones be edited', async () => {
    const browser = new Browser()
    const { id } = await browser.signUp('Essie')
    const refused = await browser.send('POST', `/households/${id}/items`, expense({ name: 'Rent', category: 'Other' }))
    expect([refused.status, refused.body.error]).toEqual([400, expect.stringContaining('left out')])
    expect((await browser.send('POST', `/households/${id}/import`, { items: [expense(), expense({ category: 'Utilities' })] })).status).toBe(400)
    const { body } = await browser.send('POST', `/households/${id}/items`, expense())
    expect((await browser.send('PUT', `/households/${id}/items/${body.id}`, { ...body, category: 'Housing' })).status).toBe(400)
    await (await store.household(id))!.changeItem(body.id, (item) => ({ ...item, name: 'Rent', category: 'Housing' }))
    expect((await browser.send('PUT', `/households/${id}/items/${body.id}`, { ...body, name: 'Rent', category: 'Housing', status: 'paused' })).status).toBe(200)
  })

  it('gives a type to expenses saved before types existed', async () => {
    const browser = new Browser()
    const { id } = await browser.signUp('Olden')
    const { body } = await browser.send('POST', `/households/${id}/items`, expense({ category: 'Loans' }))
    expect(body.type).toBe('Non-discretionary')
    const household = (await store.household(id))!
    await household.changeItem(body.id, ({ type: _type, payee: _payee, ...old }) => old as Item)
    expect((await browser.home(id)).items[0]).toMatchObject({ type: 'Non-discretionary', payee: '' })
  })

  it('does not let two people overwrite each other', async () => {
    const browser = new Browser()
    const { id } = await browser.signUp('Edith')
    const { body: item } = await browser.send('POST', `/households/${id}/items`, expense())
    const path = `/households/${id}/items/${item.id}`
    const results = await Promise.all([browser.send('PUT', path, { ...item, amount: 1 }), browser.send('PUT', path, { ...item, amount: 2 })])
    expect(results.map((r) => r.status).sort()).toEqual([200, 409])
  })

  it('checks what it is given', async () => {
    const browser = new Browser()
    const { id } = await browser.signUp('Vera')
    for (const bad of [{ amount: -1 }, { firstDate: '2026-02-31' }, { url: 'javascript:alert(1)' }, { every: 0 }, { ownerId: 'someone' }, { endsOn: '2020-01-01' }]) {
      expect((await browser.send('POST', `/households/${id}/items`, expense(bad))).status, JSON.stringify(bad)).toBe(400)
    }
    expect((await browser.send('POST', `/households/${id}/import`, { items: [expense(), expense({ name: 'B' })] })).body).toEqual({ added: 2 })
    expect((await browser.home(id)).items).toHaveLength(2)
  })

  it('tells other screens when something changes, and stops after a removal', async () => {
    const [owner, guest] = [new Browser(), new Browser()]
    const { id } = await owner.signUp('Liv')
    const { me } = await guest.signUp('Max')
    const { token } = (await owner.send('POST', `/households/${id}/invites`, { role: 'editor' })).body
    await guest.send('POST', `/invites/${token}/accept`)
    const stream = await fetch(`${base}/api/households/${id}/events`, { headers: { cookie: guest.cookie } })
    const reader = stream.body!.pipeThrough(new TextDecoderStream()).getReader()
    await reader.read()
    await owner.send('POST', `/households/${id}/items`, expense())
    expect((await reader.read()).value).toContain('event: changed')
    await owner.send('DELETE', `/households/${id}/members/${me.id}`)
    let done = false
    while (!done) ({ done } = await reader.read())
    expect(done).toBe(true)
  })
})

describe('reminders', () => {
  it('only accepts the browsers’ own push services', () => {
    expect(isPushEndpoint('https://fcm.googleapis.com/fcm/send/abc')).toBe(true)
    expect(isPushEndpoint('https://web.push.apple.com/abc')).toBe(true)
    for (const bad of ['http://fcm.googleapis.com/x', 'https://localhost/x', 'https://fcm.googleapis.com.evil.test/x', 'https://169.254.169.254/']) expect(isPushEndpoint(bad)).toBe(false)
  })

  it('sends each reminder once, after 9 in the morning', async () => {
    const browser = new Browser()
    const { id } = await browser.signUp('Nora')
    const subscribed = await browser.send('POST', '/push/subscribe', { endpoint: 'https://fcm.googleapis.com/fcm/send/nora', keys: { p256dh: 'a', auth: 'b' } })
    expect(subscribed.body.delivered).toBe(1)
    await browser.send('POST', `/households/${id}/items`, expense({ name: 'Hosting', firstDate: addDays(today, 3), remindDays: [3], autoPay: false }))
    await browser.send('POST', `/households/${id}/items`, expense({ name: 'Later', firstDate: addDays(today, 5), remindDays: [3] }))
    pushed.length = 0
    await sendDueReminders(store, send, new Date(`${today}T08:00:00Z`))
    expect(pushed).toEqual([])
    await sendDueReminders(store, async () => { throw new Error('network down') }, new Date(`${today}T09:30:00Z`))
    await sendDueReminders(store, send, new Date(`${today}T10:00:00Z`))
    await sendDueReminders(store, send, new Date(`${today}T11:00:00Z`))
    expect(pushed).toEqual(['Hosting is due in 3 days'])
  })
})
