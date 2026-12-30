import type { Item, ItemInput, Rates, Unit } from './types'

const DAY = 86_400_000
const toMs = (date: string) => Date.parse(`${date}T00:00:00Z`)
const toDate = (ms: number) => new Date(ms).toISOString().slice(0, 10)

export const addDays = (date: string, days: number) => toDate(toMs(date) + days * DAY)
export const daysBetween = (from: string, to: string) => Math.round((toMs(to) - toMs(from)) / DAY)
export const monthKey = (date: string) => date.slice(0, 7)

/** Today's date as people in `timeZone` see it (this device's zone when left out). */
export const todayIn = (timeZone?: string, now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)

/** Adds months and keeps the day, or uses the month's last day when it is shorter (31 Jan → 28 Feb). */
export function addMonths(date: string, months: number) {
  const [y, m, d] = date.split('-').map(Number)
  const lastDay = new Date(Date.UTC(y, m + months, 0)).getUTCDate()
  return toDate(Date.UTC(y, m - 1 + months, Math.min(d, lastDay)))
}

type Cycle = Pick<Item, 'unit' | 'every' | 'firstDate'>

/** The nth date of a cycle, always counted from the first date so that short months never shift later ones. */
function nth({ unit, every, firstDate }: Cycle, n: number) {
  if (unit === 'day') return addDays(firstDate, n * every)
  if (unit === 'week') return addDays(firstDate, n * every * 7)
  return addMonths(firstDate, n * every * (unit === 'year' ? 12 : 1))
}

const APPROX_DAYS: Record<Unit, number> = { day: 1, week: 7, month: 30.4375, year: 365.25 }

const inGap = (item: Item, date: string) => item.gaps.some((g) => date > g.from && (!g.to || date < g.to))

/** Every charge date from `from` to `to`, both included. */
export function occurrences(item: Item, from: string, to: string): string[] {
  const end = item.endsOn && item.endsOn < to ? item.endsOn : to
  const start = from > item.firstDate ? from : item.firstDate
  if (start > end) return []
  const step = APPROX_DAYS[item.unit] * item.every
  const dates: string[] = []
  for (let n = Math.max(0, Math.floor(daysBetween(item.firstDate, start) / step) - 1); ; n++) {
    const date = nth(item, n)
    if (date > end) return dates
    if (date >= start && !inGap(item, date)) dates.push(date)
  }
}

/** The next charge on or after `today`, or undefined when there will not be one. */
export function nextDate(item: Item, today: string) {
  if (item.status !== 'active') return undefined
  const start = item.firstDate > today ? item.firstDate : today
  return occurrences(item, start, addDays(start, Math.ceil(APPROX_DAYS[item.unit] * item.every) + 5))[0]
}

/** By-hand bills that were due in the last 45 days, are not marked paid, and fell after the item was added. */
export function overdue(item: Item, today: string) {
  if (item.autoPay || item.status !== 'active') return []
  const earliest = addDays(today, -45)
  const from = item.createdOn > earliest ? item.createdOn : earliest
  return occurrences(item, from, addDays(today, -1)).filter((d) => !item.paid.includes(d))
}

export function priceOn(item: Item, date: string) {
  return item.prices.findLast((p) => p.from <= date) ?? item.prices[0] ?? { from: item.firstDate, amount: item.amount, currency: item.currency }
}

/** Cost spread evenly over a year, divided by 12. */
export const perMonth = (item: Pick<Item, 'amount' | 'unit' | 'every'>) => {
  const perYear = { day: 365.25, week: 365.25 / 7, month: 12, year: 1 }[item.unit]
  return (item.amount * perYear) / item.every / 12
}

export function convert(amount: number, from: string, to: string, { rates }: Rates) {
  if (from === to) return amount
  const a = from === 'EUR' ? 1 : rates[from]
  const b = to === 'EUR' ? 1 : rates[to]
  return a && b ? (amount / a) * b : amount
}

export const isTrial = (item: Item, today: string) => item.trial && item.status === 'active' && item.firstDate > today
/** Active and costing nothing right now: a free plan, or a trial that is still running. */
export const isFree = (item: Item, today: string) => item.status === 'active' && (item.amount === 0 || isTrial(item, today))
export const payeeOf = (item: Item) => item.payee || item.name

export interface Charge { item: Item; date: string; amount: number; currency: string; paid: boolean }

/** Every charge in a period, in date order. Free plans have nothing to charge, so they are left out. */
export function charges(items: Item[], from: string, to: string): Charge[] {
  return items
    .flatMap((item) => occurrences(item, from, to).map((date) => {
      const price = priceOn(item, date)
      return { item, date, amount: price.amount, currency: price.currency, paid: item.paid.includes(date) }
    }))
    .filter((c) => c.amount > 0)
    .sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount)
}

export function cycleLabel({ unit, every }: Pick<Item, 'unit' | 'every'>) {
  if (every === 1) return { day: 'Daily', week: 'Weekly', month: 'Monthly', year: 'Yearly' }[unit]
  if (unit === 'month' && every === 3) return 'Quarterly'
  return `Every ${every} ${unit}s`
}

export function createItem(input: ItemInput, id: string, today: string): Item {
  return {
    ...input, id, rev: 1, paid: [], createdOn: today,
    prices: [{ from: input.firstDate, amount: input.amount, currency: input.currency }],
    gaps: input.status === 'active' ? [] : [{ from: today }],
  }
}

/**
 * Applies an edit. A new price counts from today and keeps the old one in history, unless it is a
 * correction. Pausing or cancelling opens a gap; making it active again closes the gap.
 */
export function updateItem(prev: Item, input: ItemInput, today: string, correction = false): Item {
  let prices = prev.prices
  if (input.amount !== prev.amount || input.currency !== prev.currency) {
    const point = { amount: input.amount, currency: input.currency }
    if (correction) prices = [...prices.slice(0, -1), { ...prices[prices.length - 1], ...point }]
    else prices = [...prices.filter((p) => p.from < today), { from: prices.some((p) => p.from < today) ? today : prices[0].from, ...point }]
  }
  let gaps = prev.gaps
  if (prev.status === 'active' && input.status !== 'active') gaps = [...gaps, { from: today }]
  if (prev.status !== 'active' && input.status === 'active') gaps = gaps.map((g) => (g.to ? g : { ...g, to: today }))
  return { ...prev, ...input, rev: prev.rev + 1, prices, gaps }
}
