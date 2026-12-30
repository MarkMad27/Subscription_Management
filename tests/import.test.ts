import Papa from 'papaparse'
import readExcel from 'read-excel-file/node'
import { describe, expect, it } from 'vitest'
import writeExcel from 'write-excel-file/node'
import { guessDateOrder, guessMapping, parseAmount, parseCurrency, parseCycle, parseDate, readRows, toCsv, toTable, type Cell, parseCategory } from '../shared/import'
import { createItem } from '../shared/schedule'
import { ItemInput } from '../shared/types'

const opts = { order: 'dmy' as const, currency: 'EUR' as const, today: '2026-05-01', members: [{ id: 'm1', name: 'Leo' }], existing: [] }

describe('reading spreadsheets', () => {
  it.each([['1,234.50', 1234.5], ['1.234,50', 1234.5], ['€12', 12], ['12.99 USD', 12.99], ['-9,99', 9.99], ['1,200', 1200], ['0.125', 0.125], ['1.234.567', 1234567], [7.5, 7.5], ['free', undefined], ['', undefined]])('amount %s', (value, expected) => {
    expect(parseAmount(value)).toBe(expected)
  })
  it.each([['Monthly', 'month', 1], ['per year', 'year', 1], ['Annual', 'year', 1], ['every 3 months', 'month', 3], ['Quarterly', 'month', 3], ['bi-weekly', 'week', 2], ['Semi-annual', 'month', 6], ['6 mo', 'month', 6], ['/wk', 'week', 1]])('cycle %s', (value, unit, every) => {
    expect(parseCycle(value.replace('/', ''))).toEqual({ unit, every })
  })
  it('reads dates in both orders and refuses impossible ones', () => {
    expect(parseDate('03/04/2026', 'dmy')).toBe('2026-04-03')
    expect(parseDate('03/04/2026', 'mdy')).toBe('2026-03-04')
    expect(parseDate('2026-2-9', 'dmy')).toBe('2026-02-09')
    expect(parseDate('5 March 2026', 'dmy')).toBe('2026-03-05')
    expect(parseDate('Mar 5, 2026', 'dmy')).toBe('2026-03-05')
    expect(parseDate('31/02/2026', 'dmy')).toBeUndefined()
    expect(guessDateOrder(['03/04/2026', '03/25/2026'], 'dmy')).toBe('mdy')
  })
  it('finds currencies by code or symbol', () => {
    expect(parseCurrency('', '£4')).toBe('GBP')
    expect(parseCurrency('usd')).toBe('USD')
    expect(parseCurrency('', 'C$4')).toBe('CAD')
    expect(parseCurrency('', '4')).toBeUndefined()
  })
  it('maps other apps’ headings, and reports bad rows and duplicates', () => {
    const table: Cell[][] = [
      ['Service Name', 'Cost (monthly)', 'Billing Period', 'Next Billing Date', 'Type'],
      ['Netflix', '€15,49', 'monthly', '14/06/2026', 'Entertainment'], ['Netflix', '15.49', 'monthly', '14/06/2026', ''],
      ['', '3', '', '', ''], ['Gym', 'abc', '', '', ''], ['Wine club', '20', 'sometimes', '', ''], ['', '', '', '', ''],
    ]
    const rows = readRows(table.slice(1), guessMapping(table[0]), opts)
    expect(rows).toHaveLength(5)
    expect(rows[0].input).toMatchObject({ name: 'Netflix', amount: 15.49, currency: 'EUR', firstDate: '2026-06-14', category: 'Streaming', type: 'Discretionary' })
    expect(rows.map((r) => r.duplicate)).toEqual([false, true, false, false, false])
    expect(rows.slice(2).map((r) => r.problem)).toEqual(['No name', 'No amount we can read', 'Unknown billing cycle "sometimes"'])
  })
})

it('reads types, and falls back to the usual one for the category', () => {
  const table: Cell[][] = [['Name', 'Vendor', 'Amount', 'Category', 'Type'], ['A', 'X', 1, 'Loans', ''], ['B', '', 1, 'Loans', 'discretionary'], ['C', '', 1, 'Music', 'Non-Discretionary']]
  expect(readRows(table.slice(1), guessMapping(table[0]), opts).map((r) => [r.input!.type, r.input!.payee])).toEqual([['Non-discretionary', 'X'], ['Discretionary', ''], ['Non-discretionary', '']])
})

it('leaves out rent and utilities, but not things that only sound like them', () => {
  const out = ['Rent', 'Home rent', 'Water bill', 'Electricity', 'Gas']
  const kept = ['Mobile phone plan', 'Home security monitoring', 'Rent the Runway', 'Gym', 'Home insurance', 'Powerbeats club', 'TurboTax', 'Home internet', 'Tax software', 'Uber One']
  const rows = readRows([...out, ...kept].map((n) => [n, 5, n === 'Home insurance' ? 'Insurance' : '']), { name: 0, amount: 1, category: 2 }, opts)
  expect(rows.filter((r) => r.blocked).map((r) => r.label)).toEqual(out)
  expect(rows.filter((r) => r.input).map((r) => r.label)).toEqual(kept)
  expect(readRows([['Landlord Ltd', 5, 'Rent'], ['Garden box', 5, 'Home/Garden']], { name: 0, amount: 1, category: 2 }, opts).map((r) => r.blocked ?? false)).toEqual([true, false])
})

it('sorts insurance, phone and internet into their own categories', () => {
  const read = (category: string, name = '') => parseCategory(category, name)
  expect(['Health insurance', 'Auto Insurance', 'Insurance - Home', 'Life insurance', 'Broadband', 'Cell phone', 'Home security'].map((c) => read(c)))
    .toEqual(['Health insurance', 'Car insurance', 'Home insurance', 'Life insurance', 'Home internet', 'Mobile phone plan', 'Home security monitoring'])
  expect([read('Insurance', 'Car cover'), read('Insurance', 'Pet cover'), read('Phone & internet', 'Home internet'), read('Phone & internet', 'Acme')])
    .toEqual(['Car insurance', 'Insurance', 'Home internet', 'Phone & internet'])
})

describe('export and import again', () => {
  const inputs = [
    { name: 'Cover, "flat"', amount: 900, unit: 'month', every: 2, category: 'Insurance', type: 'Discretionary', payee: 'Insurer', ownerId: 'm1', autoPay: false, endsOn: '2027-01-01', remindDays: [1, 14], notes: 'Line one\nline two' },
    { name: 'Gym', amount: 1234.5, unit: 'week', every: 1, category: 'Fitness', status: 'paused', trial: true, remindDays: [], url: 'https://gym.example' },
  ].map((i) => ItemInput.parse({ currency: 'GBP', firstDate: '2026-01-31', ...i }))
  const table = toTable(inputs.map((i, n) => createItem(i, String(n), '2026-05-01')), opts.members)

  it('keeps everything in CSV', () => {
    const data = Papa.parse<string[]>(toCsv(table).slice(1), { skipEmptyLines: true }).data
    expect(readRows(data.slice(1), guessMapping(data[0]), opts).map((r) => r.input)).toEqual(inputs)
  })
  it('keeps everything in Excel', async () => {
    const buffer = await writeExcel(table.map((row) => row.map((value) => ({ value })))).toBuffer()
    const [{ data }] = await readExcel(buffer)
    expect(readRows((data as Cell[][]).slice(1), guessMapping(data[0] as Cell[]), opts).map((r) => r.input)).toEqual(inputs)
  })
  it('does not let a name run as a spreadsheet formula', () => {
    expect(toCsv([['=HYPERLINK("x")']])).toContain(`"'=HYPERLINK(""x"")"`)
  })
})
