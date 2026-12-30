import { randomUUID } from 'node:crypto'
import { HouseholdSettings, usualType, type Activity, type Item, type Member, type Role } from '../shared/types'
import { hashToken, newToken, open, seal, type Vault } from './crypto'
import type { Db, Query } from './db'

export interface Profile { name: string; email: string }

/** Reads and writes everything that is stored encrypted. */
export class Store {
  constructor(readonly db: Db, readonly vault: Vault) {}

  profile = (userId: string, sealed: string) => this.vault.openAccount<Profile>(sealed, `user:${userId}`)
  sealProfile = (userId: string, profile: Profile) => this.vault.sealAccount(profile, `user:${userId}`)

  async createHousehold(query: Query, userId: string, settings: HouseholdSettings) {
    const id = randomUUID()
    const { key, wrapped } = this.vault.newHouseholdKey(id)
    await query('insert into households (id, wrapped_key, settings) values ($1, $2, $3)', [id, wrapped, seal(key, settings, `settings:${id}`)])
    await this.addMember(query, id, userId, 'owner')
    return id
  }

  async addMember(query: Query, householdId: string, userId: string, role: Role) {
    const token = newToken()
    const added = await query(
      'insert into memberships (household_id, user_id, role, feed_hash, feed_token) values ($1, $2, $3, $4, $5) on conflict do nothing returning user_id',
      [householdId, userId, role, hashToken(token), this.vault.sealAccount(token, `feed:${householdId}:${userId}`)])
    return added.length > 0
  }

  async household(id: string, query: Query = this.db.query) {
    const [row] = await query('select wrapped_key, settings from households where id = $1', [id])
    if (!row) return undefined
    const key = this.vault.openHouseholdKey(row.wrapped_key, id)
    return new Household(id, key, open<HouseholdSettings>(key, row.settings, `settings:${id}`), this)
  }
}

export class Household {
  constructor(readonly id: string, private key: Buffer, readonly settings: HouseholdSettings, private store: Store) {}

  private get query() { return this.store.db.query }
  private openItem = (row: { id: string; data: string }) => {
    const item = open<Item>(this.key, row.data, `item:${this.id}:${row.id}`)
    // Expenses saved before types and payees existed.
    return { ...item, type: item.type ?? usualType(item.category), payee: item.payee ?? '' }
  }
  private sealItem = (item: Item) => seal(this.key, item, `item:${this.id}:${item.id}`)

  async items(): Promise<Item[]> {
    return (await this.query('select id, data from items where household_id = $1', [this.id])).map((r) => this.openItem(r as any))
  }

  async insertItems(items: Item[]) {
    await this.store.db.tx(async (query) => {
      for (const item of items) await query('insert into items (id, household_id, data) values ($1, $2, $3)', [item.id, this.id, this.sealItem(item)])
    })
  }

  /** Locks the row while `change` runs, so two people editing at once cannot overwrite each other. */
  async changeItem(id: string, change: (item: Item) => Item) {
    return this.store.db.tx(async (query) => {
      const [row] = await query('select id, data from items where id = $1 and household_id = $2 for update', [id, this.id])
      if (!row) return undefined
      const next = change(this.openItem(row as any))
      await query('update items set data = $1 where id = $2', [this.sealItem(next), id])
      return next
    })
  }

  async deleteItem(id: string) {
    const [row] = await this.query('delete from items where id = $1 and household_id = $2 returning id, data', [id, this.id])
    return row && this.openItem(row as any)
  }

  async saveSettings(settings: HouseholdSettings) {
    await this.query('update households set settings = $1 where id = $2', [seal(this.key, settings, `settings:${this.id}`), this.id])
  }

  async members(): Promise<Member[]> {
    const rows = await this.query(
      'select u.id, u.profile, m.role from memberships m join users u on u.id = m.user_id where m.household_id = $1 order by m.joined_at', [this.id])
    return rows.map((r) => ({ id: r.id, role: r.role, ...this.store.profile(r.id, r.profile) }))
  }

  async activity(): Promise<Activity[]> {
    const rows = await this.query('select id, data, at from activity where household_id = $1 order by at desc limit 30', [this.id])
    return rows.map((r) => ({ id: r.id, at: new Date(r.at).toISOString(), ...open<{ who: string; text: string }>(this.key, r.data, `activity:${this.id}:${r.id}`) }))
  }

  async log(who: string, text: string) {
    const id = randomUUID()
    await this.query('insert into activity (id, household_id, data) values ($1, $2, $3)', [id, this.id, seal(this.key, { who, text }, `activity:${this.id}:${id}`)])
  }
}
