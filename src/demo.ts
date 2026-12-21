import { addDays, addMonths, createItem, todayIn, updateItem } from '../shared/schedule'
import { ItemInput, type Me, type Snapshot } from '../shared/types'
import type { Backend } from './backend'

export const demoMe: Me = { id: 'ana', name: 'Ana', email: 'ana@example.com', households: [{ id: 'demo', name: 'Sample household', role: 'owner' }] }

type Sample = Partial<ItemInput> & Pick<ItemInput, 'name' | 'amount' | 'category'> & { in: number; raisedFrom?: number }

/** `in` is how many days from today the next charge falls. */
const SAMPLES: Sample[] = [
  { name: 'Rent', amount: 1450, category: 'Housing', in: 11, payWith: 'Joint account', autoPay: false, remindDays: [3] },
  { name: 'Electricity', amount: 86, category: 'Utilities', in: -2, payWith: 'Joint account', autoPay: false },
  { name: 'Home internet', amount: 55, category: 'Phone & internet', in: 6, payWith: 'Joint account' },
  { name: 'Mobile phone', amount: 38, category: 'Phone & internet', in: 14, ownerId: 'ana', payWith: 'Visa 4411' },
  { name: 'Netflix', amount: 17.99, category: 'Streaming', in: 3, payWith: 'Visa 4411', raisedFrom: 15.49, url: 'https://netflix.com' },
  { name: 'Spotify', amount: 19.99, category: 'Music', in: 8, payWith: 'Visa 4411', url: 'https://spotify.com' },
  { name: 'Disney+', amount: 11.99, category: 'Streaming', in: 5, trial: true, payWith: 'Visa 4411', url: 'https://disneyplus.com', remindDays: [1, 3] },
  { name: 'iCloud+', amount: 9.99, category: 'Cloud storage', in: 17, ownerId: 'ana', payWith: 'Visa 4411' },
  { name: 'Gym membership', amount: 42, category: 'Fitness', in: 1, ownerId: 'leo', payWith: 'Mastercard 0923' },
  { name: 'Car insurance', amount: 312, category: 'Insurance', in: 24, unit: 'month', every: 6, payWith: 'Joint account', remindDays: [14, 3] },
  { name: 'Amazon Prime', amount: 139, category: 'Shopping', in: 72, unit: 'year', payWith: 'Visa 4411' },
  { name: 'Microsoft 365', amount: 99.99, category: 'Software', in: 128, unit: 'year', ownerId: 'leo', payWith: 'Mastercard 0923' },
  { name: 'HelloFresh', amount: 62, category: 'Food & delivery', in: 4, unit: 'week', payWith: 'Visa 4411' },
  { name: 'Swimming lessons', amount: 120, category: 'Childcare', in: 20, unit: 'month', every: 3, ownerId: 'mia', payWith: 'Joint account', autoPay: false },
  { name: 'The Economist', amount: 24.9, category: 'News & reading', in: 9, ownerId: 'leo', status: 'paused', payWith: 'Mastercard 0923' },
]

function build(): Snapshot {
  const today = todayIn()
  const startedOn = addMonths(today, -8)
  const items = SAMPLES.map(({ in: days, raisedFrom, ...sample }, i) => {
    const input = ItemInput.parse({ currency: 'USD', unit: 'month', every: 1, ...sample, firstDate: today })
    const next = addDays(today, days)
    // Step back whole cycles, so the schedule started months ago and lands on `next`.
    const months = input.unit === 'year' ? 12 : input.unit === 'month' ? input.every : 0
    const firstDate = input.trial ? next : months ? addMonths(next, -Math.ceil(8 / months) * months) : addDays(next, -7 * 34)
    const item = createItem({ ...input, firstDate }, `sample-${i}`, startedOn)
    if (raisedFrom) item.prices = [{ ...item.prices[0], amount: raisedFrom }, { from: addDays(today, -40), amount: input.amount, currency: 'USD' }]
    if (input.status === 'paused') item.gaps = [{ from: addDays(today, -50) }]
    if (item.name === 'Electricity') item.createdOn = addDays(today, -20)
    if (item.name === 'Rent') item.createdOn = today
    if (item.name === 'Swimming lessons') item.createdOn = today
    return item
  })
  const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString()
  return {
    id: 'demo', role: 'owner', feedPath: '/calendar/sample.ics',
    settings: { name: 'Sample household', currency: 'USD', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', monthlyBudget: 2300 },
    members: [
      { id: 'ana', name: 'Ana', email: 'ana@example.com', role: 'owner' }, { id: 'leo', name: 'Leo', email: 'leo@example.com', role: 'editor' },
      { id: 'mia', name: 'Mia', email: 'mia@example.com', role: 'viewer' },
    ],
    items, rates: { base: 'EUR', date: '', live: false, rates: { USD: 1.15, GBP: 0.87 } },
    activity: [
      { id: 'a1', at: ago(2), who: 'Leo', text: 'paused The Economist' }, { id: 'a2', at: ago(26), who: 'Ana', text: 'added Disney+' },
      { id: 'a3', at: ago(75), who: 'Leo', text: 'changed the price of Netflix' }, { id: 'a4', at: ago(170), who: 'Mia', text: 'joined the household' },
    ],
  }
}

/** Runs the same rules as the server on made-up data that lives only in this tab. */
export function demoBackend(): Backend {
  let data = build()
  let changed = () => {}
  const today = () => todayIn()
  async function act(next: Partial<Snapshot>, text: string) {
    data = { ...data, ...next, activity: [{ id: crypto.randomUUID(), at: new Date().toISOString(), who: 'Ana', text }, ...data.activity] }
    changed()
  }
  const name = (id: string) => data.items.find((i) => i.id === id)?.name
  return {
    demo: true,
    load: async () => data,
    watch(onChange, onStatus) { changed = onChange; onStatus(true); return () => { changed = () => {} } },
    addItem: (input) => act({ items: [...data.items, createItem(input, crypto.randomUUID(), today())] }, `added ${input.name}`),
    importItems: (inputs) => act({ items: [...data.items, ...inputs.map((i) => createItem(i, crypto.randomUUID(), today()))] }, `imported ${inputs.length} expenses`),
    updateItem: (item, input, correction) => act({ items: data.items.map((i) => (i.id === item.id ? updateItem(i, input, today(), correction) : i)) }, `updated ${input.name}`),
    setPaid: (id, date, paid) => act({
      items: data.items.map((i) => (i.id === id ? { ...i, rev: i.rev + 1, paid: paid ? [...i.paid, date] : i.paid.filter((d) => d !== date) } : i)),
    }, `marked ${name(id)} as ${paid ? 'paid' : 'not paid'}`),
    deleteItem: (id) => act({ items: data.items.filter((i) => i.id !== id) }, `deleted ${name(id)}`),
    saveSettings: (settings) => act({ settings }, 'changed the household settings'),
    invite: async () => ({ token: 'sample-invitation' }),
    setRole: (id, role) => act({ members: data.members.map((m) => (m.id === id ? { ...m, role } : m)) }, "changed a member's access"),
    removeMember: (id) => act({ members: data.members.filter((m) => m.id !== id), items: data.items.map((i) => (i.ownerId === id ? { ...i, ownerId: '' } : i)) }, 'removed a member'),
    resetFeed: async () => {},
  }
}
