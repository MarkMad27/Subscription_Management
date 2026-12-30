import { randomUUID } from 'node:crypto'
import express, { type NextFunction, type Request, type RequestHandler, type Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import helmet from 'helmet'
import { z } from 'zod'
import { BLOCKED_MESSAGE, isBlocked } from '../shared/blocked'
import { buildCalendar, buildReminder } from '../shared/ics'
import { createItem, occurrences, todayIn, updateItem } from '../shared/schedule'
import { DateString, HouseholdSettings, ItemInput, Role, type Item, type Me, type Snapshot } from '../shared/types'
import { checkPassword, hashPassword, hashToken, newRecoveryCode, newToken, normalizeRecoveryCode } from './crypto'
import { announce, disconnect, listen } from './live'
import { getRates } from './rates'
import { isPushEndpoint, pushToUser, sendPush, type SendPush } from './reminders'
import type { Household, Store } from './store'

const SESSION_DAYS = 30
const MAX_ITEMS = 2000

class Problem extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

const Email = z.string().trim().toLowerCase().max(200).pipe(z.email('Enter a valid email address'))
const Password = z.string().min(10, 'Use at least 10 characters for the password').max(200)
const PersonName = z.string().trim().min(1, 'Enter your name').max(60)
const Token = z.string().min(20).max(100)
const RANK: Record<Role, number> = { viewer: 0, editor: 1, owner: 2 }

interface Options {
  production: boolean
  trustProxy?: number
  pushKey: string
  send?: SendPush
  /** Attempts allowed per window. Tests raise it. */
  signInLimit?: number
}

export function createApp(store: Store, { production, trustProxy = 0, pushKey, send = sendPush, signInLimit = 20 }: Options) {
  const { db, vault } = store
  const cookieName = production ? '__Host-session' : 'session'
  const app = express()
  app.set('trust proxy', trustProxy)
  app.use(helmet({
    contentSecurityPolicy: production && {
      directives: { defaultSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:', 'blob:'], objectSrc: ["'none'"], frameAncestors: ["'none'"] },
    },
    referrerPolicy: { policy: 'no-referrer' },
  }))

  app.get('/healthz', (_req, res) => { res.send('ok') })

  // Calendar apps cannot sign in, so each member gets a private address that works on its own.
  app.get('/calendar/:file', rateLimit({ windowMs: 60_000, limit: 60 }), async (req, res) => {
    const token = String(req.params.file).replace(/\.ics$/, '')
    const [row] = await db.query('select household_id from memberships where feed_hash = $1', [hashToken(token)])
    const household = row && (await store.household(row.household_id))
    if (!household) { res.status(404).send('This calendar link is no longer valid.'); return }
    res.type('text/calendar').set('Cache-Control', 'private, no-store')
    res.send(buildCalendar(household.settings.name, await household.items(), todayIn(household.settings.timezone)))
  })

  app.get('/calendar/:token/:file', rateLimit({ windowMs: 60_000, limit: 60 }), async (req, res) => {
    const [row] = await db.query('select household_id from memberships where feed_hash = $1', [hashToken(String(req.params.token))])
    const household = row && (await store.household(row.household_id))
    const item = (await household?.items())?.find((i) => `${i.id}.ics` === req.params.file)
    const reminder = item && household && buildReminder(item, todayIn(household.settings.timezone))
    if (!reminder) { res.status(404).send('There is no reminder to add for this expense.'); return }
    res.type('text/calendar').set('Cache-Control', 'private, no-store').send(reminder)
  })

  const api = express.Router()
  app.use('/api', api)
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')
    // Other websites cannot send this header, so they cannot act on behalf of someone who is signed in here.
    if (!['GET', 'HEAD'].includes(req.method) && req.get('X-Requested-With') !== 'duekeeper') throw new Problem(403, 'Request refused')
    next()
  })
  api.use(rateLimit({ windowMs: 60_000, limit: 600, message: { error: 'Too many requests. Wait a minute and try again.' } }))
  api.use(express.json({ limit: '2mb' }))

  const byAddress = rateLimit({ windowMs: 15 * 60_000, limit: signInLimit, message: { error: 'Too many attempts. Try again in 15 minutes.' } })
  const byAccount = rateLimit({
    windowMs: 15 * 60_000, limit: signInLimit, message: { error: 'Too many attempts. Try again in 15 minutes.' },
    keyGenerator: (req) => vault.emailIndex(String(req.body?.email ?? '')),
  })
  const guarded: RequestHandler[] = [byAddress, byAccount]

  // ---- Sessions

  const sessionToken = (req: Request) =>
    req.headers.cookie?.split(';').map((c) => c.trim().split('=')).find(([name]) => name === cookieName)?.[1]

  async function currentUser(req: Request) {
    const token = sessionToken(req)
    const sessionHash = token ? hashToken(token) : ''
    const [row] = token
      ? await db.query('select u.id, u.profile, u.password_hash from sessions s join users u on u.id = s.user_id where s.token_hash = $1 and s.expires_at > now()', [sessionHash])
      : []
    if (!row) throw new Problem(401, 'Please sign in')
    return { id: row.id as string, passwordHash: row.password_hash as string, sessionHash, ...store.profile(row.id, row.profile) }
  }

  const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: production, path: '/' } as const
  async function startSession(res: Response, userId: string) {
    const token = newToken()
    await db.query('delete from sessions where expires_at < now()')
    await db.query("insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + $3 * interval '1 day')", [hashToken(token), userId, SESSION_DAYS])
    res.cookie(cookieName, token, { ...cookieOptions, maxAge: SESSION_DAYS * 86_400_000 })
  }
  async function endSessions(userId: string, exceptHash = '') {
    await db.query('delete from sessions where user_id = $1 and token_hash <> $2', [userId, exceptHash])
    disconnect((l) => l.userId === userId && l.sessionHash !== exceptHash)
  }

  async function describe(userId: string, profile: { name: string; email: string }): Promise<Me> {
    const rows = await db.query('select household_id, role from memberships where user_id = $1 order by joined_at', [userId])
    const households = await Promise.all(rows.map(async (r) => ({
      id: r.household_id as string, role: r.role as Role, name: (await store.household(r.household_id))?.settings.name ?? '',
    })))
    return { id: userId, name: profile.name, email: profile.email, households }
  }

  // ---- Accounts

  api.post('/auth/signup', guarded, async (req: Request, res: Response) => {
    const body = z.object({
      name: PersonName, email: Email, password: Password,
      household: HouseholdSettings.pick({ name: true, currency: true, timezone: true }),
    }).parse(req.body)
    const id = randomUUID()
    const recoveryCode = newRecoveryCode()
    const passwordHash = await hashPassword(body.password)
    const profile = { name: body.name, email: body.email }
    await db.tx(async (query) => {
      const added = await query(
        'insert into users (id, email_index, profile, password_hash, recovery_hash) values ($1, $2, $3, $4, $5) on conflict do nothing returning id',
        [id, vault.emailIndex(body.email), store.sealProfile(id, profile), passwordHash, hashToken(normalizeRecoveryCode(recoveryCode))])
      if (!added.length) throw new Problem(409, 'There is already an account with this email. Sign in instead.')
      await store.createHousehold(query, id, { ...body.household, monthlyBudget: 0 })
    })
    await startSession(res, id)
    res.status(201).json({ me: await describe(id, profile), recoveryCode })
  })

  const decoyHash = hashPassword(newToken())
  api.post('/auth/login', guarded, async (req: Request, res: Response) => {
    const body = z.object({ email: z.string().max(200), password: z.string().max(200) }).parse(req.body)
    const [user] = await db.query('select id, profile, password_hash from users where email_index = $1', [vault.emailIndex(body.email)])
    // An unknown email takes as long as a wrong password, so timing does not reveal who has an account.
    const ok = await checkPassword(body.password, user?.password_hash ?? (await decoyHash))
    if (!user || !ok) throw new Problem(401, 'That email and password do not match')
    await startSession(res, user.id)
    res.json({ me: await describe(user.id, store.profile(user.id, user.profile)) })
  })

  api.post('/auth/recover', guarded, async (req: Request, res: Response) => {
    const body = z.object({ email: z.string().max(200), code: z.string().max(100), password: Password }).parse(req.body)
    const recoveryCode = newRecoveryCode()
    const [user] = await db.query(
      'update users set password_hash = $1, recovery_hash = $2 where email_index = $3 and recovery_hash = $4 returning id, profile',
      [await hashPassword(body.password), hashToken(normalizeRecoveryCode(recoveryCode)), vault.emailIndex(body.email), hashToken(normalizeRecoveryCode(body.code))])
    if (!user) throw new Problem(401, 'That email and recovery code do not match')
    await endSessions(user.id)
    await startSession(res, user.id)
    res.json({ me: await describe(user.id, store.profile(user.id, user.profile)), recoveryCode })
  })

  api.post('/auth/logout', async (req, res) => {
    const hash = hashToken(sessionToken(req) ?? '')
    await db.query('delete from sessions where token_hash = $1', [hash])
    disconnect((l) => l.sessionHash === hash)
    res.clearCookie(cookieName, cookieOptions).json({})
  })

  api.get('/me', async (req, res) => {
    const user = await currentUser(req)
    res.json(await describe(user.id, user))
  })

  api.patch('/me', async (req, res) => {
    const user = await currentUser(req)
    const { name } = z.object({ name: PersonName }).parse(req.body)
    await db.query('update users set profile = $1 where id = $2', [store.sealProfile(user.id, { name, email: user.email }), user.id])
    const me = await describe(user.id, { name, email: user.email })
    me.households.forEach((h) => announce(h.id))
    res.json(me)
  })

  api.post('/me/password', byAddress, async (req, res) => {
    const user = await currentUser(req)
    const body = z.object({ current: z.string().max(200), password: Password }).parse(req.body)
    if (!(await checkPassword(body.current, user.passwordHash))) throw new Problem(403, 'The current password is not right')
    const recoveryCode = newRecoveryCode()
    await db.query('update users set password_hash = $1, recovery_hash = $2 where id = $3', [await hashPassword(body.password), hashToken(normalizeRecoveryCode(recoveryCode)), user.id])
    await endSessions(user.id, user.sessionHash)
    res.json({ recoveryCode })
  })

  api.delete('/me', byAddress, async (req, res) => {
    const user = await currentUser(req)
    const { password } = z.object({ password: z.string().max(200) }).parse(req.body)
    if (!(await checkPassword(password, user.passwordHash))) throw new Problem(403, 'The password is not right')
    const touched = await db.tx(async (query) => {
      const households = await query('select household_id, role from memberships where user_id = $1', [user.id])
      for (const { household_id, role } of households) {
        await query('select id from households where id = $1 for update', [household_id])
        const others = await query('select role from memberships where household_id = $1 and user_id <> $2', [household_id, user.id])
        if (!others.length) await query('delete from households where id = $1', [household_id])
        else if (role === 'owner' && !others.some((o) => o.role === 'owner')) {
          throw new Problem(409, 'You are the only owner of a household with other members. Make someone else an owner first, or delete that household.')
        }
      }
      await query('delete from users where id = $1', [user.id])
      return households.map((h) => h.household_id as string)
    })
    disconnect((l) => l.userId === user.id)
    touched.forEach(announce)
    res.clearCookie(cookieName, cookieOptions).json({})
  })

  // ---- Households

  async function enter(req: Request, needed: Role = 'viewer') {
    const user = await currentUser(req)
    const id = String(req.params.id)
    const [membership] = await db.query('select role, feed_token from memberships where household_id = $1 and user_id = $2', [id, user.id])
    const household = membership && (await store.household(id))
    if (!household) throw new Problem(404, 'Household not found')
    const role = membership.role as Role
    if (RANK[role] < RANK[needed]) throw new Problem(403, needed === 'owner' ? 'Only an owner can do this' : 'You can look at this household but not change it')
    return { user, household, role, feedToken: membership.feed_token as string }
  }

  async function record(household: Household, who: string, text: string) {
    await household.log(who, text)
    announce(household.id)
  }

  api.post('/households', async (req, res) => {
    const user = await currentUser(req)
    const settings = HouseholdSettings.parse(req.body)
    const [{ count }] = await db.query('select count(*)::int as count from memberships where user_id = $1', [user.id])
    if (count >= 20) throw new Problem(400, 'You can belong to at most 20 households')
    const id = await db.tx((query) => store.createHousehold(query, user.id, settings))
    res.status(201).json({ id })
  })

  api.get('/households/:id', async (req, res) => {
    const { user, household, role, feedToken } = await enter(req)
    const [items, members, activity] = await Promise.all([household.items(), household.members(), household.activity()])
    const snapshot: Snapshot = {
      id: household.id, role, settings: household.settings, items, members, activity, rates: getRates(),
      feedPath: `/calendar/${vault.openAccount<string>(feedToken, `feed:${household.id}:${user.id}`)}.ics`,
    }
    res.json(snapshot)
  })

  api.get('/households/:id/events', async (req, res) => {
    const { user, household } = await enter(req)
    listen(household.id, { res, userId: user.id, sessionHash: user.sessionHash })
  })

  api.put('/households/:id/settings', async (req, res) => {
    const { user, household } = await enter(req, 'owner')
    await household.saveSettings(HouseholdSettings.parse(req.body))
    await record(household, user.name, 'changed the household settings')
    res.json({})
  })

  api.delete('/households/:id', async (req, res) => {
    const { household } = await enter(req, 'owner')
    await db.query('delete from households where id = $1', [household.id])
    announce(household.id)
    disconnect((_l, id) => id === household.id)
    res.json({})
  })

  api.post('/households/:id/feed', async (req, res) => {
    const { user, household } = await enter(req)
    const token = newToken()
    await db.query('update memberships set feed_hash = $1, feed_token = $2 where household_id = $3 and user_id = $4',
      [hashToken(token), vault.sealAccount(token, `feed:${household.id}:${user.id}`), household.id, user.id])
    res.json({})
  })

  // ---- Recurring expenses

  async function checkInput(household: Household, input: ItemInput) {
    if (input.ownerId && !(await household.members()).some((m) => m.id === input.ownerId)) throw new Problem(400, 'That person is no longer in this household')
    if (input.endsOn && input.endsOn < input.firstDate) throw new Problem(400, 'The end date is before the first charge')
  }

  async function add(household: Household, inputs: ItemInput[]) {
    if (inputs.some((input) => isBlocked(input))) throw new Problem(400, BLOCKED_MESSAGE)
    const [{ count }] = await db.query('select count(*)::int as count from items where household_id = $1', [household.id])
    if (count + inputs.length > MAX_ITEMS) throw new Problem(400, `A household can hold ${MAX_ITEMS} expenses`)
    const today = todayIn(household.settings.timezone)
    const items = inputs.map((input) => createItem(input, randomUUID(), today))
    await household.insertItems(items)
    return items
  }

  api.post('/households/:id/items', async (req, res) => {
    const { user, household } = await enter(req, 'editor')
    const input = ItemInput.parse(req.body)
    await checkInput(household, input)
    const [item] = await add(household, [input])
    await record(household, user.name, `added ${item.name}`)
    res.status(201).json(item)
  })

  api.post('/households/:id/import', async (req, res) => {
    const { user, household } = await enter(req, 'editor')
    const { items } = z.object({ items: z.array(ItemInput).min(1).max(500) }).parse(req.body)
    for (const input of items) await checkInput(household, input)
    await add(household, items)
    await record(household, user.name, `imported ${items.length} ${items.length === 1 ? 'expense' : 'expenses'}`)
    res.status(201).json({ added: items.length })
  })

  api.put('/households/:id/items/:itemId', async (req, res) => {
    const { user, household } = await enter(req, 'editor')
    const { rev, correction, ...rest } = z.object({ rev: z.number().int(), correction: z.boolean().default(false) }).loose().parse(req.body)
    const input = ItemInput.parse(rest)
    await checkInput(household, input)
    const today = todayIn(household.settings.timezone)
    let before: Item | undefined
    const item = await household.changeItem(String(req.params.itemId), (current) => {
      if (current.rev !== rev) throw new Problem(409, 'Someone else just changed this expense. Close this form and open it again to see their version.')
      before = current
      // One that was already stored can still be edited, paused or cancelled.
      if (isBlocked(input) && !isBlocked(current)) throw new Problem(400, BLOCKED_MESSAGE)
      return updateItem(current, input, today, correction)
    })
    if (!item || !before) throw new Problem(404, 'This expense was deleted')
    const verb = item.status === before.status ? (item.amount === before.amount && item.currency === before.currency ? 'updated' : 'changed the price of')
      : { active: 'resumed', paused: 'paused', cancelled: 'cancelled' }[item.status]
    await record(household, user.name, `${verb} ${item.name}`)
    res.json(item)
  })

  api.post('/households/:id/items/:itemId/paid', async (req, res) => {
    const { user, household } = await enter(req, 'editor')
    const { date, paid } = z.object({ date: DateString, paid: z.boolean() }).parse(req.body)
    const item = await household.changeItem(String(req.params.itemId), (current) => {
      if (paid && !occurrences(current, date, date).length) throw new Problem(400, 'Nothing is due on that date')
      const others = current.paid.filter((d) => d !== date)
      return { ...current, rev: current.rev + 1, paid: paid ? [...others, date].sort().slice(-400) : others }
    })
    if (!item) throw new Problem(404, 'This expense was deleted')
    await record(household, user.name, `marked ${item.name} as ${paid ? 'paid' : 'not paid'}`)
    res.json(item)
  })

  api.delete('/households/:id/items/:itemId', async (req, res) => {
    const { user, household } = await enter(req, 'editor')
    const item = await household.deleteItem(String(req.params.itemId))
    if (item) await record(household, user.name, `deleted ${item.name}`)
    res.json({})
  })

  // ---- People

  api.post('/households/:id/invites', async (req, res) => {
    const { household } = await enter(req, 'owner')
    const { role } = z.object({ role: Role }).parse(req.body)
    const token = newToken()
    await db.query('delete from invites where expires_at < now()')
    await db.query("insert into invites (token_hash, household_id, role, expires_at) values ($1, $2, $3, now() + interval '7 days')", [hashToken(token), household.id, role])
    res.status(201).json({ token })
  })

  const findInvite = 'select household_id, role from invites where token_hash = $1 and expires_at > now()'
  const deadInvite = 'This invitation was already used or has expired. Ask for a new link.'

  api.get('/invites/:token', async (req, res) => {
    const [invite] = await db.query(findInvite, [hashToken(Token.parse(req.params.token))])
    const household = invite && (await store.household(invite.household_id))
    if (!household) throw new Problem(404, deadInvite)
    res.json({ household: household.settings.name, role: invite.role })
  })

  api.post('/invites/:token/accept', async (req, res) => {
    const user = await currentUser(req)
    const hash = hashToken(Token.parse(req.params.token))
    const id = await db.tx(async (query) => {
      const [invite] = await query(`${findInvite} for update`, [hash])
      if (!invite) throw new Problem(404, deadInvite)
      if (!(await store.addMember(query, invite.household_id, user.id, invite.role))) throw new Problem(409, 'You are already in this household')
      await query('delete from invites where token_hash = $1', [hash])
      return invite.household_id as string
    })
    const household = await store.household(id)
    if (household) await record(household, user.name, 'joined the household')
    res.json({ id })
  })

  /** Changes or removes a member, but never leaves a household without an owner. */
  async function changeMember(householdId: string, memberId: string, role: Role | null) {
    await db.tx(async (query) => {
      await query('select id from households where id = $1 for update', [householdId])
      const members = await query('select user_id, role from memberships where household_id = $1', [householdId])
      if (!members.some((m) => m.user_id === memberId)) throw new Problem(404, 'That person is not in this household')
      if (role !== 'owner' && !members.some((m) => m.role === 'owner' && m.user_id !== memberId)) {
        throw new Problem(409, 'A household needs an owner. Make someone else an owner first.')
      }
      if (role) await query('update memberships set role = $1 where household_id = $2 and user_id = $3', [role, householdId, memberId])
      else await query('delete from memberships where household_id = $1 and user_id = $2', [householdId, memberId])
    })
  }

  api.patch('/households/:id/members/:memberId', async (req, res) => {
    const { user, household } = await enter(req, 'owner')
    const { role } = z.object({ role: Role }).parse(req.body)
    await changeMember(household.id, String(req.params.memberId), role)
    await record(household, user.name, "changed a member's access")
    res.json({})
  })

  api.delete('/households/:id/members/:memberId', async (req, res) => {
    const memberId = String(req.params.memberId)
    const { user } = await enter(req)
    const { household } = await enter(req, memberId === user.id ? 'viewer' : 'owner')
    const name = (await household.members()).find((m) => m.id === memberId)?.name
    await changeMember(household.id, memberId, null)
    // Their expenses stay, and become shared.
    for (const item of (await household.items()).filter((i) => i.ownerId === memberId)) {
      await household.changeItem(item.id, (current) => ({ ...current, ownerId: '', rev: current.rev + 1 }))
    }
    await record(household, user.name, memberId === user.id ? 'left the household' : `removed ${name}`)
    disconnect((l, id) => id === household.id && l.userId === memberId)
    res.json({})
  })

  // ---- Phone and browser notifications

  api.get('/push/key', (_req, res) => { res.json({ key: pushKey }) })

  api.post('/push/subscribe', async (req, res) => {
    const user = await currentUser(req)
    const target = z.object({
      endpoint: z.string().max(1000).refine(isPushEndpoint, 'This browser uses a notification service we do not support'),
      keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
    }).parse(req.body)
    await db.query(
      'insert into push_subscriptions (endpoint_hash, user_id, data) values ($1, $2, $3) on conflict (endpoint_hash) do update set user_id = $2, data = $3',
      [hashToken(target.endpoint), user.id, vault.sealAccount(target, `push:${user.id}`)])
    res.json({ delivered: await pushToUser(store, user.id, { title: 'Reminders are on', body: 'You will hear from us before a renewal.' }, send) })
  })

  api.post('/push/unsubscribe', async (req, res) => {
    const user = await currentUser(req)
    const { endpoint } = z.object({ endpoint: z.string().max(1000) }).parse(req.body)
    await db.query('delete from push_subscriptions where endpoint_hash = $1 and user_id = $2', [hashToken(endpoint), user.id])
    res.json({})
  })

  api.use((_req, _res, next) => next(new Problem(404, 'Not found')))
  api.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err)
    if (err instanceof Problem) return void res.status(err.status).json({ error: err.message })
    if (err instanceof z.ZodError) return void res.status(400).json({ error: err.issues[0]?.message ?? 'Check the form', field: err.issues[0]?.path.join('.') })
    const status = (err as { status?: number }).status
    if (status && status < 500) return void res.status(status).json({ error: status === 413 ? 'That is too much data at once' : 'The request could not be read' })
    console.error(err)
    res.status(500).json({ error: 'Something went wrong on our side. Try again.' })
  })
  return app
}
