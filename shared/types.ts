import { z } from 'zod'

export const APP_NAME = 'Duekeeper'

const WANTED = [
  'Streaming', 'Music', 'Software', 'Cloud storage', 'Gaming', 'News & reading', 'Fitness',
  'Shopping', 'Food & delivery', 'Education', 'Donations', 'Other',
] as const
const NEEDED = [
  'Home insurance', 'Car insurance', 'Health insurance', 'Life insurance', 'Mobile phone plan', 'Home internet', 'Home security monitoring',
] as const
/** No longer offered, but still valid for stored expenses and for imports that fit nothing more exact. */
const RETIRED = ['Insurance', 'Phone & internet', 'Transport', 'Childcare', 'Loans', 'Housing', 'Utilities'] as const

export const CATEGORIES = [...WANTED, ...NEEDED, ...RETIRED] as const
export const OFFERED_CATEGORIES = [...WANTED, ...NEEDED] as const

/** The level above categories. */
export const TYPES = ['Discretionary', 'Non-discretionary'] as const
export type ExpenseType = (typeof TYPES)[number]

/** The usual type for a category. Anyone can choose the other one for a single expense. */
export const usualType = (category: string): ExpenseType => ((WANTED as readonly string[]).includes(category) ? 'Discretionary' : 'Non-discretionary')

export const CURRENCIES = [
  'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'CHF', 'JPY', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK',
  'INR', 'SGD', 'HKD', 'ZAR', 'BRL', 'MXN', 'TRY',
] as const

export const REMINDER_DAYS = [0, 1, 3, 7, 14, 30] as const

const isRealDate = (value: string) => {
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}
export const DateString = z.string().regex(/^(19|20|21)\d{2}-\d{2}-\d{2}$/, 'Use a real date').refine(isRealDate, 'Use a real date')

export const Unit = z.enum(['day', 'week', 'month', 'year'])
export const Status = z.enum(['active', 'paused', 'cancelled'])
export const Role = z.enum(['owner', 'editor', 'viewer'])
export type Unit = z.infer<typeof Unit>
export type Status = z.infer<typeof Status>
export type Role = z.infer<typeof Role>

const Url = z.string().trim().max(500).refine((v) => v === '' || /^https?:\/\//i.test(v), 'Links must start with http:// or https://')

/** What a person fills in for one recurring expense. */
export const ItemInput = z.object({
  name: z.string().trim().min(1, 'Give it a name').max(100),
  amount: z.number().min(0, 'Use a positive amount').max(100_000_000),
  currency: z.enum(CURRENCIES),
  unit: Unit,
  every: z.number().int().min(1).max(366),
  /** The first charge, or any known charge. The schedule counts forward from here. */
  firstDate: DateString,
  endsOn: z.union([DateString, z.literal('')]).default(''),
  category: z.enum(CATEGORIES),
  type: z.enum(TYPES).optional(),
  /** Who receives the money, when that differs from the name: iCloud+ and Apple Music are both paid to Apple. */
  payee: z.string().trim().max(60).default(''),
  payWith: z.string().trim().max(60).default(''),
  /** A member's id, or empty when the whole household shares it. */
  ownerId: z.string().max(64).default(''),
  status: Status.default('active'),
  /** True when nothing is charged before firstDate because a free trial is running. */
  trial: z.boolean().default(false),
  /** False means someone has to pay it by hand, so it shows as due until marked paid. */
  autoPay: z.boolean().default(true),
  remindDays: z.array(z.union(REMINDER_DAYS.map((d) => z.literal(d)))).max(REMINDER_DAYS.length).default([3]),
  url: Url.default(''),
  notes: z.string().trim().max(1000).default(''),
}).transform((input) => ({ ...input, type: input.type ?? usualType(input.category) }))
export type ItemInput = z.infer<typeof ItemInput>

export interface PricePoint { from: string; amount: number; currency: ItemInput['currency'] }
/** A stretch with no charges: strictly after `from`, and before `to` when it has ended. */
export interface Gap { from: string; to?: string }

export interface Item extends ItemInput {
  id: string
  rev: number
  prices: PricePoint[]
  gaps: Gap[]
  /** Due dates that were marked as paid by hand. */
  paid: string[]
  createdOn: string
}

export const HouseholdSettings = z.object({
  name: z.string().trim().min(1, 'Give the household a name').max(60),
  currency: z.enum(CURRENCIES),
  timezone: z.string().max(60).refine((tz) => {
    try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true } catch { return false }
  }, 'Unknown time zone'),
  monthlyBudget: z.number().min(0).max(100_000_000).default(0),
})
export type HouseholdSettings = z.infer<typeof HouseholdSettings>

export interface Member { id: string; name: string; email: string; role: Role }
export interface Activity { id: string; at: string; who: string; text: string }
export interface Rates { base: 'EUR'; date: string; live: boolean; rates: Record<string, number> }

export interface Snapshot {
  id: string
  role: Role
  settings: HouseholdSettings
  members: Member[]
  items: Item[]
  activity: Activity[]
  rates: Rates
  feedPath: string
}

export interface Me {
  id: string
  name: string
  email: string
  households: { id: string; name: string; role: Role }[]
}
