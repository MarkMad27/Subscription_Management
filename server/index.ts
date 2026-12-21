import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import express from 'express'
import { createApp } from './app'
import { Vault } from './crypto'
import { openDb } from './db'
import { refreshRates } from './rates'
import { sendDueReminders, setUpPush } from './reminders'
import { Store } from './store'

if (existsSync('.env')) process.loadEnvFile('.env')
const production = process.env.NODE_ENV === 'production'
const dataDir = path.resolve('.data')

function encryptionKey() {
  if (process.env.APP_ENCRYPTION_KEY) return process.env.APP_ENCRYPTION_KEY
  if (production) throw new Error('Set APP_ENCRYPTION_KEY. See .env.example.')
  const file = path.join(dataDir, 'dev.key')
  if (!existsSync(file)) {
    mkdirSync(dataDir, { recursive: true })
    writeFileSync(file, randomBytes(48).toString('base64'), { mode: 0o600 })
  }
  return readFileSync(file, 'utf8')
}
if (production && !process.env.DATABASE_URL) throw new Error('Set DATABASE_URL. See .env.example.')

const db = await openDb(process.env.DATABASE_URL, path.join(dataDir, 'db'))
const store = new Store(db, new Vault(encryptionKey()))
const pushKey = await setUpPush(store, process.env.PUSH_CONTACT || 'mailto:admin@example.com')
const app = createApp(store, { production, pushKey, trustProxy: Number(process.env.TRUST_PROXY ?? 0) })

if (production) {
  const client = path.resolve('dist/client')
  app.use('/assets', express.static(path.join(client, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }))
  app.use(express.static(client, { setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }))
  app.get('/{*page}', (_req, res) => { res.set('Cache-Control', 'no-cache').sendFile(path.join(client, 'index.html')) })
} else {
  const { createServer } = await import('vite')
  app.use((await createServer({ server: { middlewareMode: true }, appType: 'spa' })).middlewares)
}

let busy = false
async function remind() {
  if (busy) return
  busy = true
  await sendDueReminders(store).catch((err) => console.error('Reminders failed:', err))
  busy = false
}
void refreshRates()
setInterval(refreshRates, 6 * 3_600_000)
void remind()
setInterval(remind, 10 * 60_000)

const port = Number(process.env.PORT ?? 3000)
const server = app.listen(port, () => console.log(`Ready on http://localhost:${port}`))
process.on('SIGTERM', () => {
  server.closeAllConnections()
  server.close(() => void db.close().then(() => process.exit(0)))
})
