import { isBlocked } from './blocked'
import { cycleLabel } from './schedule'
import { CATEGORIES, CURRENCIES, ItemInput, REMINDER_DAYS, type ExpenseType, type Item, type Member, type Unit, usualType } from './types'

export type Cell = string | number | boolean | Date | null | undefined
export type DateOrder = 'dmy' | 'mdy'

/** Columns we understand, with the headings people and other apps commonly use for them. */
export const FIELDS = {
  name: { label: 'Name', aliases: ['name', 'service', 'subscription', 'merchant', 'vendor', 'title', 'item', 'description', 'provider', 'expense', 'bill'] },
  amount: { label: 'Amount', aliases: ['amount', 'price', 'cost', 'value', 'fee', 'total', 'payment'] },
  currency: { label: 'Currency', aliases: ['currency', 'currency code'] },
  cycle: { label: 'Billing cycle', aliases: ['cycle', 'billing cycle', 'frequency', 'billing', 'period', 'interval', 'recurrence', 'billing period', 'repeats', 'billing frequency'] },
  firstDate: { label: 'Charge date', aliases: ['charge date', 'first charge', 'next charge', 'next billing date', 'next payment', 'next renewal', 'renewal date', 'renewal', 'due date', 'start date', 'billing date', 'date', 'next date', 'next billing', 'due'] },
  category: { label: 'Category', aliases: ['category', 'group', 'tag'] },
  type: { label: 'Type', aliases: ['type', 'expense type', 'discretionary'] },
  payee: { label: 'Paid to', aliases: ['paid to', 'payee', 'vendor', 'merchant', 'company', 'provider'] },
  payWith: { label: 'Paid with', aliases: ['paid with', 'payment method', 'card', 'account', 'method'] },
  owner: { label: 'For', aliases: ['for', 'owner', 'member', 'person', 'user', 'who'] },
  status: { label: 'Status', aliases: ['status', 'state', 'active'] },
  endsOn: { label: 'Ends on', aliases: ['ends on', 'end date', 'expires', 'until'] },
  autoPay: { label: 'Automatic payment', aliases: ['automatic payment', 'auto pay', 'autopay', 'auto renew', 'autorenew', 'auto-renew'] },
  trial: { label: 'Free trial', aliases: ['free trial', 'trial'] },
  remindDays: { label: 'Remind days before', aliases: ['remind days before', 'reminder', 'reminders', 'reminder days'] },
  url: { label: 'Website', aliases: ['website', 'url', 'link', 'site'] },
  notes: { label: 'Notes', aliases: ['notes', 'note', 'comment', 'comments', 'memo'] },
} as const
export type Field = keyof typeof FIELDS
export type Mapping = Partial<Record<Field, number>>

const clean = (value: Cell) => (value instanceof Date ? value.toISOString().slice(0, 10) : String(value ?? '').trim())
const simplify = (text: string) => text.toLowerCase().replace(/\(.*?\)/g, '').replace(/[_\s]+/g, ' ').replace(/[^\p{L}\p{N} -]/gu, '').trim()

export function guessMapping(headings: Cell[]): Mapping {
  const names = headings.map((h) => simplify(clean(h)))
  const mapping: Mapping = {}
  const used = new Set<number>()
  const claim = (test: (name: string, alias: string) => boolean) => {
    for (const field of Object.keys(FIELDS) as Field[]) {
      if (mapping[field] !== undefined) continue
      for (const alias of FIELDS[field].aliases) {
        const index = names.findIndex((name, i) => !used.has(i) && test(name, alias))
        if (index >= 0) { mapping[field] = index; used.add(index); break }
      }
    }
  }
  claim((name, alias) => name === alias)
  claim((name, alias) => alias.length > 3 && name.split(/[ -]/).includes(alias))
  return mapping
}

/** Reads "1,234.50", "1.234,50", "€12", "12.99 USD" and "-9.99". */
export function parseAmount(value: Cell): number | undefined {
  if (typeof value === 'number') return Math.abs(value)
  let text = clean(value).replace(/[^\d.,]/g, '').replace(/[.,]$/, '')
  if (!/\d/.test(text)) return undefined
  const decimal = Math.max(text.lastIndexOf('.'), text.lastIndexOf(','))
  if (decimal >= 0) {
    const mark = text[decimal]
    const digitsAfter = text.length - decimal - 1
    const bothMarks = text.includes('.') && text.includes(',')
    const repeated = text.indexOf(mark) !== decimal
    // A lone mark followed by exactly three digits separates thousands: "1,200" is twelve hundred.
    const isDecimal = !repeated && (bothMarks || digitsAfter !== 3 || /^0?[.,]/.test(text))
    text = isDecimal ? `${text.slice(0, decimal).replace(/[.,]/g, '')}.${text.slice(decimal + 1)}` : text.replace(/[.,]/g, '')
  }
  const amount = Number(text)
  return Number.isFinite(amount) ? amount : undefined
}

const SYMBOLS: [RegExp, ItemInput['currency']][] = [
  [/C\$|CA\$/i, 'CAD'], [/A\$|AU\$/i, 'AUD'], [/NZ\$/i, 'NZD'], [/HK\$/i, 'HKD'], [/S\$/i, 'SGD'], [/R\$/i, 'BRL'],
  [/€/, 'EUR'], [/£/, 'GBP'], [/¥/, 'JPY'], [/₹/, 'INR'], [/₺/, 'TRY'], [/zł/i, 'PLN'], [/Kč/i, 'CZK'],
]
export function parseCurrency(...values: Cell[]): ItemInput['currency'] | undefined {
  for (const value of values) {
    const text = clean(value)
    const code = CURRENCIES.find((c) => new RegExp(`(^|[^A-Z])${c}([^A-Z]|$)`, 'i').test(text))
    const found = code ?? SYMBOLS.find(([symbol]) => symbol.test(text))?.[1]
    if (found) return found
  }
}

export function parseCycle(value: Cell): { unit: Unit; every: number } | undefined {
  const text = clean(value).toLowerCase()
  if (!text) return undefined
  const counted = text.match(/(\d+)\s*[- ]?\s*(day|week|month|year|d|wk|w|mo|m|yr|y)/)
  if (counted) {
    const every = Number(counted[1])
    const unit = ({ d: 'day', w: 'week', m: 'month', y: 'year' } as const)[counted[2][0] as 'd' | 'w' | 'm' | 'y']
    return every >= 1 && every <= 366 ? { unit, every } : undefined
  }
  if (/semi-?\s?annual|half-?\s?year|bi-?annual|twice a year/.test(text)) return { unit: 'month', every: 6 }
  if (/bi-?\s?week|fortnight|every other week/.test(text)) return { unit: 'week', every: 2 }
  if (/bi-?\s?month|every other month/.test(text)) return { unit: 'month', every: 2 }
  if (/quarter/.test(text)) return { unit: 'month', every: 3 }
  if (/year|annual|^yr?$|p\.?a\.?$/.test(text)) return { unit: 'year', every: 1 }
  if (/month|^mo?$/.test(text)) return { unit: 'month', every: 1 }
  if (/week|^wk?$/.test(text)) return { unit: 'week', every: 1 }
  if (/dai?ly|day|^d$/.test(text)) return { unit: 'day', every: 1 }
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
export function parseDate(value: Cell, order: DateOrder): string | undefined {
  const build = (y: number, m: number, d: number) => {
    const year = y < 100 ? 2000 + y : y
    const date = new Date(Date.UTC(year, m - 1, d))
    return year >= 1900 && year < 2200 && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date.toISOString().slice(0, 10) : undefined
  }
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value.toISOString().slice(0, 10)
  const text = clean(value).toLowerCase()
  const iso = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
  if (iso) return build(+iso[1], +iso[2], +iso[3])
  const numeric = text.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})\b/)
  if (numeric) {
    const [a, b, y] = numeric.slice(1).map(Number)
    return order === 'dmy' ? build(y, b, a) : build(y, a, b)
  }
  const month = MONTHS.findIndex((m) => new RegExp(`\\b${m}`).test(text)) + 1
  const year = text.match(/\b(\d{4})\b/)
  const day = text.match(/\b(\d{1,2})(st|nd|rd|th)?\b/)
  if (month && year && day) return build(+year[1], month, +day[1])
}

/** Day-first or month-first, judged from the dates themselves when any of them can only be read one way. */
export function guessDateOrder(values: Cell[], fallback: DateOrder): DateOrder {
  for (const value of values) {
    const parts = clean(value).match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ]\d{2,4}/)
    if (parts && +parts[1] > 12) return 'dmy'
    if (parts && +parts[2] > 12) return 'mdy'
  }
  return fallback
}

const CATEGORY_WORDS: [RegExp, ItemInput['category']][] = [
  [/(?=.*insur).*\b(car|auto|vehicle|motor)/i, 'Car insurance'], [/(?=.*insur).*\b(health|medical|dental)/i, 'Health insurance'],
  [/(?=.*insur).*\blife\b/i, 'Life insurance'], [/(?=.*insur).*\b(home|house|property|contents|renter)/i, 'Home insurance'], [/insur/i, 'Insurance'],
  [/(home|house) (security|alarm)|security (monitoring|system)|alarm (monitoring|system)/i, 'Home security monitoring'],
  [/stream|video|tv|entertain|movie/i, 'Streaming'], [/music|audio|podcast/i, 'Music'], [/cloud|storage|backup/i, 'Cloud storage'],
  [/game|gaming/i, 'Gaming'], [/news|read|book|magazine/i, 'News & reading'], [/fit|gym|health|sport/i, 'Fitness'],
  [/shop|retail/i, 'Shopping'], [/food|meal|grocer|delivery/i, 'Food & delivery'],
  [/phone.*internet|internet.*phone|telecom/i, 'Phone & internet'], [/internet|broadband|wi-?fi/i, 'Home internet'], [/phone|mobile|cellular/i, 'Mobile phone plan'],
  [/utilit|electric|\bwater|\bgas\b|energy/i, 'Utilities'], [/housing|\brent\b/i, 'Housing'],
  [/transport|transit|commut|fuel|parking/i, 'Transport'], [/educat|school|course|learn/i, 'Education'], [/child ?care|day ?care|nursery/i, 'Childcare'],
  [/\bloan|\bdebt|mortgage/i, 'Loans'], [/donat|charit/i, 'Donations'], [/software|app|product|saas|tool|ai\b/i, 'Software'],
]
const byWords = (text: string) => CATEGORY_WORDS.find(([words]) => words.test(text))?.[1]

/** The name settles which kind it is when the file only says "Insurance" or "Phone & internet". */
export function parseCategory(value: Cell, name = ''): ItemInput['category'] {
  const text = clean(value)
  const found = CATEGORIES.find((c) => c.toLowerCase() === text.toLowerCase()) ?? byWords(text) ?? 'Other'
  const exact = found === 'Insurance' ? byWords(`${name} insurance`) : found === 'Phone & internet' ? byWords(name) : undefined
  return exact && usualType(exact) === 'Non-discretionary' ? exact : found
}

/** Undefined when the text is something else, such as another app's own kind of type. */
export function parseType(value: Cell): ExpenseType | undefined {
  const text = clean(value).toLowerCase()
  if (/non-?\s?discretionary|essential|fixed|^need/.test(text)) return 'Non-discretionary'
  if (/discretionary|^want/.test(text)) return 'Discretionary'
}

const isYes = (text: string) => /^(y|yes|true|1|on|auto|automatic)$/i.test(text)
const isNo = (text: string) => /^(n|no|false|0|off|manual|none)$/i.test(text)

export interface ImportRow { line: number; input?: ItemInput; problem?: string; blocked?: boolean; duplicate: boolean; label: string }

export function readRows(
  rows: Cell[][], mapping: Mapping,
  opts: { order: DateOrder; currency: ItemInput['currency']; today: string; members: Pick<Member, 'id' | 'name'>[]; existing: Pick<Item, 'name' | 'amount' | 'currency'>[] },
): ImportRow[] {
  const key = (i: { name: string; amount: number; currency: string }) => `${i.name.trim().toLowerCase()}|${i.amount}|${i.currency}`
  const seen = new Set(opts.existing.map(key))
  return rows.flatMap((row, index): ImportRow[] => {
    if (row.every((cell) => clean(cell) === '')) return []
    const get = (field: Field) => (mapping[field] === undefined ? undefined : row[mapping[field]])
    const line = index + 2
    const name = clean(get('name'))
    const fail = (problem: string): ImportRow[] => [{ line, problem, duplicate: false, label: name || `Row ${line}` }]
    if (!name) return fail('No name')
    const amount = parseAmount(get('amount'))
    if (amount === undefined) return fail('No amount we can read')
    const cycleCell = get('cycle')
    const cycle = clean(cycleCell) ? parseCycle(cycleCell) : ({ unit: 'month', every: 1 } as const)
    if (!cycle) return fail(`Unknown billing cycle "${clean(cycleCell)}"`)
    const dateCell = get('firstDate')
    const firstDate = clean(dateCell) ? parseDate(dateCell, opts.order) : opts.today
    if (!firstDate) return fail(`Unknown date "${clean(dateCell)}"`)
    const status = clean(get('status')).toLowerCase()
    const auto = clean(get('autoPay'))
    const url = clean(get('url'))
    const owner = clean(get('owner')).toLowerCase()
    const reminders = clean(get('remindDays'))
    const parsed = ItemInput.safeParse({
      ...cycle, name: name.slice(0, 100), amount: Math.round(amount * 100) / 100, firstDate,
      currency: parseCurrency(get('currency'), get('amount')) ?? opts.currency,
      endsOn: parseDate(get('endsOn'), opts.order) ?? '',
      // Some files call their categories "Type".
      category: parseCategory(get('category') ?? (parseType(get('type')) ? '' : get('type')), clean(get('name'))),
      type: parseType(get('type')),
      payee: clean(get('payee')).slice(0, 60),
      payWith: clean(get('payWith')).slice(0, 60),
      ownerId: opts.members.find((m) => m.name.toLowerCase() === owner)?.id ?? '',
      status: /cancel|inactive|ended|expired/.test(status) || isNo(status) ? 'cancelled' : /pause|hold/.test(status) ? 'paused' : 'active',
      autoPay: !isNo(auto), trial: isYes(clean(get('trial'))),
      remindDays: mapping.remindDays === undefined ? [3] : REMINDER_DAYS.filter((d) => reminders.split(/\D+/).includes(String(d))),
      url: !url ? '' : /^https?:\/\//i.test(url) ? url : `https://${url}`,
      notes: clean(get('notes')).slice(0, 1000),
    })
    if (!parsed.success) return fail(parsed.error.issues[0].message)
    if (isBlocked(parsed.data, clean(get('category')))) return [{ line, problem: 'Left out: rent and utilities are blocked', blocked: true, duplicate: false, label: name }]
    const duplicate = seen.has(key(parsed.data))
    seen.add(key(parsed.data))
    return [{ line, input: parsed.data, duplicate, label: name }]
  })
}

/** The same headings the importer reads, so an export can be edited and brought back in. */
export function toTable(items: Item[], members: Pick<Member, 'id' | 'name'>[]): (string | number)[][] {
  return [
    Object.values(FIELDS).map((f) => f.label),
    ...items.map((i) => [
      i.name, i.amount, i.currency, cycleLabel(i), i.firstDate, i.category, i.type, i.payee, i.payWith,
      members.find((m) => m.id === i.ownerId)?.name ?? '', i.status, i.endsOn, i.autoPay ? 'Yes' : 'No', i.trial ? 'Yes' : 'No',
      i.remindDays.length ? i.remindDays.join(' ') : 'None', i.url, i.notes,
    ]),
  ]
}

/** Text that starts like a formula gets a leading quote, so spreadsheet apps show it instead of running it. */
export const toCsv = (table: (string | number)[][]) =>
  '\uFEFF' + table.map((row) => row.map((cell) => {
    if (typeof cell === 'number') return String(cell)
    const safe = /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : cell
    return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
  }).join(',')).join('\r\n') + '\r\n'
