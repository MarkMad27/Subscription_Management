import { mkdirSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import pg from 'pg'

export type Row = Record<string, any>
export type Query = (sql: string, params?: unknown[]) => Promise<Row[]>
export interface Db {
  query: Query
  tx<T>(work: (query: Query) => Promise<T>): Promise<T>
  close(): Promise<void>
}

const SCHEMA = `
create table if not exists users (
  id text primary key, email_index text unique not null, profile text not null,
  password_hash text not null, recovery_hash text not null, created_at timestamptz not null default now());
create table if not exists sessions (
  token_hash text primary key, user_id text not null references users on delete cascade, expires_at timestamptz not null);
create table if not exists households (
  id text primary key, wrapped_key text not null, settings text not null, created_at timestamptz not null default now());
create table if not exists memberships (
  household_id text not null references households on delete cascade, user_id text not null references users on delete cascade,
  role text not null, feed_hash text unique not null, feed_token text not null, joined_at timestamptz not null default now(),
  primary key (household_id, user_id));
create index if not exists memberships_user on memberships (user_id);
create table if not exists invites (
  token_hash text primary key, household_id text not null references households on delete cascade,
  role text not null, expires_at timestamptz not null);
create table if not exists items (
  id text primary key, household_id text not null references households on delete cascade, data text not null);
create index if not exists items_household on items (household_id);
create table if not exists activity (
  id text primary key, household_id text not null references households on delete cascade,
  data text not null, at timestamptz not null default now());
create index if not exists activity_household on activity (household_id, at desc);
create table if not exists push_subscriptions (
  endpoint_hash text primary key, user_id text not null references users on delete cascade, data text not null);
create table if not exists reminders_sent (
  user_id text not null references users on delete cascade, item_id text not null references items on delete cascade,
  due date not null, days integer not null, primary key (user_id, item_id, due, days));
create table if not exists app_state (key text primary key, value text not null);
`

/** Uses Postgres when a connection string is given, otherwise an embedded Postgres in `dataDir` (or in memory). */
export async function openDb(url?: string, dataDir?: string): Promise<Db> {
  if (url) {
    const pool = new pg.Pool({ connectionString: url, max: 8 })
    pool.on('error', (err) => console.error('Database connection lost:', err.message))
    await pool.query(SCHEMA)
    return {
      query: async (sql, params) => (await pool.query(sql, params)).rows,
      async tx(work) {
        const client = await pool.connect()
        try {
          await client.query('begin')
          const result = await work(async (sql, params) => (await client.query(sql, params)).rows)
          await client.query('commit')
          return result
        } catch (err) {
          await client.query('rollback').catch(() => {})
          throw err
        } finally {
          client.release()
        }
      },
      close: () => pool.end(),
    }
  }
  if (dataDir) mkdirSync(dataDir, { recursive: true })
  const lite = await PGlite.create(dataDir)
  await lite.exec(SCHEMA)
  return {
    query: async (sql, params) => (await lite.query<Row>(sql, params)).rows,
    tx: (work) => lite.transaction((t) => work(async (sql, params) => (await t.query<Row>(sql, params)).rows)),
    close: () => lite.close(),
  }
}
