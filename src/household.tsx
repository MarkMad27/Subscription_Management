import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { charges, convert, todayIn, type Charge } from '../shared/schedule'
import type { ExpenseType, Item, Me, Snapshot } from '../shared/types'
import { ApiError, type Backend } from './backend'

export type Scope = ExpenseType | 'all'

interface Household extends Snapshot {
  me: Me
  /** Everything in the household. `items` holds only the type being looked at. */
  allItems: Item[]
  scope: Scope
  setScope(scope: Scope): void
  backend: Backend
  today: string
  canEdit: boolean
  live: boolean
  /** Runs a change, refreshes, and reports problems. Resolves to true when it worked. */
  run(work: () => Promise<unknown>, done?: string): Promise<boolean>
  say(message: string, problem?: boolean): void
  /** Money in the household's own currency. */
  money(amount: number, opts?: { whole?: boolean }): string
  toHome(amount: number, currency: string): number
  chargesBetween(from: string, to: string): (Charge & { home: number })[]
  personName(id: string): string
}

const Context = createContext<Household | null>(null)
export function useHousehold() {
  const value = useContext(Context)
  if (!value) throw new Error('useHousehold needs a HouseholdProvider')
  return value
}

export const formatMoney = (amount: number, currency: string, whole = false) =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency, ...(whole && { maximumFractionDigits: 0 }) }).format(amount)

export const formatDate = (date: string, options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }) =>
  new Intl.DateTimeFormat(undefined, { ...options, timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))

export function HouseholdProvider({ backend, me, onSignedOut, onGone, children }: {
  backend: Backend; me: Me; onSignedOut(): void; onGone(): void; children: ReactNode
}) {
  const [data, setData] = useState<Snapshot>()
  const [error, setError] = useState('')
  const [live, setLive] = useState(false)
  const [scope, setScope] = useState<Scope>('Discretionary')
  const [toast, setToast] = useState<{ text: string; problem: boolean }>()
  const [today, setToday] = useState(todayIn())
  const latest = useRef(0)

  const refresh = useCallback(async () => {
    const turn = ++latest.current
    try {
      const next = await backend.load()
      if (turn === latest.current) { setData(next); setError('') }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onSignedOut()
      else if (err instanceof ApiError && err.status === 404) onGone()
      else if (turn === latest.current) setError((err as Error).message)
    }
  }, [backend])

  useEffect(() => {
    void refresh()
    const stop = backend.watch(() => void refresh(), setLive)
    const onWake = () => { if (document.visibilityState === 'visible') { setToday(todayIn()); void refresh() } }
    document.addEventListener('visibilitychange', onWake)
    window.addEventListener('online', onWake)
    const clock = setInterval(() => setToday(todayIn()), 60_000)
    return () => {
      stop()
      clearInterval(clock)
      document.removeEventListener('visibilitychange', onWake)
      window.removeEventListener('online', onWake)
    }
  }, [backend, refresh])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(undefined), toast.problem ? 7000 : 3500)
    return () => clearTimeout(timer)
  }, [toast])

  const value = useMemo<Household | undefined>(() => {
    if (!data) return undefined
    const say = (text: string, problem = false) => setToast({ text, problem })
    const home = data.settings.currency
    const toHome = (amount: number, currency: string) => convert(amount, currency, home, data.rates)
    const items = scope === 'all' ? data.items : data.items.filter((i) => i.type === scope)
    return {
      ...data, items, allItems: data.items, scope, setScope, me, backend, today, live, say, toHome,
      canEdit: data.role !== 'viewer',
      money: (amount, opts) => formatMoney(amount, home, opts?.whole),
      chargesBetween: (from, to) => charges(items, from, to).map((c) => ({ ...c, home: toHome(c.amount, c.currency) })),
      personName: (id) => data.members.find((m) => m.id === id)?.name ?? 'Everyone',
      async run(work, done) {
        try {
          await work()
          await refresh()
          if (done) say(done)
          return true
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) onSignedOut()
          else say((err as Error).message, true)
          return false
        }
      },
    }
  }, [data, me, backend, today, live, refresh, scope])

  if (!value) {
    return (
      <div className="center-page">
        {error ? <><p>{error}</p><button className="button" onClick={() => void refresh()}>Try again</button></> : <p role="status">Opening your household…</p>}
      </div>
    )
  }
  return (
    <Context value={value}>
      {children}
      <div className="toast-area" role="status" aria-live="polite">{toast && <div className={toast.problem ? 'toast problem' : 'toast'}>{toast.text}</div>}</div>
    </Context>
  )
}
