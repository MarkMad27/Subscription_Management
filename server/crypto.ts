import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

/** Part of every derived key. It is the app's first name and must never change, or stored data becomes unreadable. */
const KEY_SALT = 'duebook'

/**
 * Two layers of AES-256-GCM. Each household has its own random key, and that key is stored only
 * after being encrypted with a key derived from APP_ENCRYPTION_KEY, which never enters the database.
 */
export class Vault {
  private wrapKey: Buffer
  private accountKey: Buffer
  private indexKey: Buffer

  constructor(secret: string) {
    if (secret.length < 32) throw new Error('APP_ENCRYPTION_KEY must be at least 32 characters')
    const derive = (use: string) => Buffer.from(hkdfSync('sha256', secret, KEY_SALT, use, 32))
    this.wrapKey = derive('household-keys')
    this.accountKey = derive('accounts')
    this.indexKey = derive('email-index')
  }

  newHouseholdKey(householdId: string) {
    const key = randomBytes(32)
    return { key, wrapped: seal(this.wrapKey, key.toString('base64'), `household:${householdId}`) }
  }
  openHouseholdKey(wrapped: string, householdId: string) {
    return Buffer.from(open<string>(this.wrapKey, wrapped, `household:${householdId}`), 'base64')
  }

  sealAccount = (value: unknown, context: string) => seal(this.accountKey, value, context)
  openAccount = <T>(sealed: string, context: string) => open<T>(this.accountKey, sealed, context)

  /** Lets us find an account by email without storing the email in readable form. */
  emailIndex = (email: string) => createHmac('sha256', this.indexKey).update(email.trim().toLowerCase()).digest('hex')
}

/** `context` ties the ciphertext to its row, so an encrypted value cannot be moved to another one. */
export function seal(key: Buffer, value: unknown, context: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(context))
  const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
  return `v1.${Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url')}`
}

export function open<T>(key: Buffer, sealed: string, context: string): T {
  const raw = Buffer.from(sealed.slice(3), 'base64url')
  const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12), { authTagLength: 16 }).setAAD(Buffer.from(context))
  decipher.setAuthTag(raw.subarray(12, 28))
  return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8'))
}

export const newToken = () => randomBytes(32).toString('base64url')
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

const scryptAsync = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize('NFKC'), salt, 32, { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 2 ** 20 }, (err, key) => (err ? reject(err) : resolve(key))))

export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  return `${salt.toString('base64')}.${(await scryptAsync(password, salt)).toString('base64')}`
}
export async function checkPassword(password: string, stored: string) {
  const [salt, hash] = stored.split('.').map((part) => Buffer.from(part, 'base64'))
  return timingSafeEqual(await scryptAsync(password, salt), hash)
}

/** 100 bits, in groups that are easy to write down. Letters that look alike are left out. */
export function newRecoveryCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  return [...randomBytes(20)].map((b) => alphabet[b % 32]).join('').replace(/.{4}(?=.)/g, '$&-')
}
export const normalizeRecoveryCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '')
