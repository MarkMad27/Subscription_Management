import { describe, expect, it } from 'vitest'
import { buildCalendar } from '../shared/ics'
import { addMonths, charges, convert, createItem, isFree, isTrial, nextDate, occurrences, overdue, perMonth, todayIn, updateItem } from '../shared/schedule'
import { ItemInput, type Item } from '../shared/types'

const input = (patch: Partial<ItemInput> = {}) => ItemInput.parse({ name: 'Test', amount: 10, currency: 'USD', unit: 'month', every: 1, firstDate: '2026-01-31', category: 'Other', ...patch })
const make = (patch: Partial<ItemInput> = {}, today = '2026-01-01') => createItem(input(patch), 'id', today)

describe('schedule', () => {
  it('keeps the billing day after short months', () => {
    expect(occurrences(make(), '2026-01-01', '2026-05-31')).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31'])
    expect(addMonths('2024-02-29', 12)).toBe('2025-02-28')
    expect(occurrences(make({ unit: 'year', firstDate: '2024-02-29' }), '2027-01-01', '2028-12-31')).toEqual(['2027-02-28', '2028-02-29'])
  })

  it('finds the same dates from any starting point', () => {
    for (const unit of ['day', 'week', 'month', 'year'] as const) {
      for (const every of [1, 2, 3, 7]) {
        const item = make({ unit, every, firstDate: '2020-08-31' })
        const all = occurrences(item, '2020-01-01', '2027-12-31')
        for (const from of ['2021-02-28', '2023-03-01', '2026-08-31']) {
          expect(occurrences(item, from, '2027-12-31')).toEqual(all.filter((d) => d >= from))
        }
      }
    }
  })

  it('stops at the end date and finds the next charge', () => {
    const item = make({ endsOn: '2026-03-01' })
    expect(nextDate(item, '2026-02-01')).toBe('2026-02-28')
    expect(nextDate(item, '2026-03-01')).toBeUndefined()
    expect(nextDate(make({ firstDate: '2026-09-09' }), '2026-02-01')).toBe('2026-09-09')
  })

  it('leaves out charges while paused and starts again after', () => {
    let item = make({ firstDate: '2026-01-10' })
    item = updateItem(item, input({ firstDate: '2026-01-10', status: 'paused' }), '2026-02-15')
    expect(nextDate(item, '2026-02-15')).toBeUndefined()
    item = updateItem(item, input({ firstDate: '2026-01-10' }), '2026-04-05')
    expect(occurrences(item, '2026-01-01', '2026-05-31')).toEqual(['2026-01-10', '2026-02-10', '2026-04-10', '2026-05-10'])
  })

  it('keeps old prices for past months, unless the edit is a correction', () => {
    const item = make({ firstDate: '2026-01-10' })
    const amounts = (i: Item) => charges([i], '2026-01-01', '2026-04-30').map((c) => c.amount)
    const raised = updateItem(item, input({ firstDate: '2026-01-10', amount: 15 }), '2026-03-01')
    expect(amounts(raised)).toEqual([10, 10, 15, 15])
    expect(amounts(updateItem(item, input({ firstDate: '2026-01-10', amount: 15 }), '2026-03-01', true))).toEqual([15, 15, 15, 15])
    expect(updateItem(raised, input({ firstDate: '2026-01-10', amount: 16 }), '2026-03-01').prices).toHaveLength(2)
  })

  it('spreads costs over a month and converts currencies', () => {
    expect(perMonth({ amount: 120, unit: 'year', every: 1 })).toBeCloseTo(10)
    expect(perMonth({ amount: 30, unit: 'month', every: 3 })).toBeCloseTo(10)
    expect(perMonth({ amount: 10, unit: 'week', every: 1 })).toBeCloseTo(43.48, 1)
    const rates = { base: 'EUR' as const, date: '', live: true, rates: { USD: 1.2, GBP: 0.8 } }
    expect(convert(12, 'USD', 'GBP', rates)).toBeCloseTo(8)
    expect(convert(10, 'EUR', 'USD', rates)).toBeCloseTo(12)
  })

  it('lists unpaid bills only when they are paid by hand', () => {
    const item = make({ firstDate: '2026-01-10', autoPay: false })
    expect(overdue(item, '2026-02-12')).toEqual(['2026-01-10', '2026-02-10'])
    expect(overdue({ ...item, paid: ['2026-02-10'] }, '2026-02-12')).toEqual(['2026-01-10'])
    expect(overdue({ ...item, autoPay: true }, '2026-02-12')).toEqual([])
  })

  it('knows what day it is in another time zone', () => {
    const now = new Date('2026-06-01T23:30:00Z')
    expect(todayIn('Asia/Tokyo', now)).toBe('2026-06-02')
    expect(todayIn('America/New_York', now)).toBe('2026-06-01')
  })
})

describe('free plans and trials', () => {
  it('counts them as free, and leaves zero amounts out of charges', () => {
    const plan = make({ amount: 0 })
    const trial = make({ trial: true, firstDate: '2026-02-10' })
    expect([isFree(plan, '2026-02-01'), isFree(trial, '2026-02-01'), isTrial(trial, '2026-02-01')]).toEqual([true, true, true])
    expect([isFree(trial, '2026-02-10'), isFree({ ...trial, status: 'cancelled' }, '2026-02-01')]).toEqual([false, false])
    expect(charges([plan, trial], '2026-01-01', '2026-03-31').map((c) => c.date)).toEqual(['2026-02-10', '2026-03-10'])
  })
})

describe('calendar file', () => {
  const text = buildCalendar('Home, sweet', [make({ name: 'Café; été, ' + 'é'.repeat(60), firstDate: '2026-01-10', remindDays: [0, 3], notes: '' })], '2026-01-05')
  it('writes one event per charge with alarms at 9 in the morning', () => {
    expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(12)
    expect(text).toContain('DTSTART;VALUE=DATE:20260110')
    expect(text).toContain('TRIGGER:PT9H')
    expect(text).toContain('TRIGGER:-PT63H')
  })
  it('escapes text and keeps lines within 75 bytes', () => {
    expect(text).toContain('SUMMARY:Café\\; été\\, ')
    expect(text).toContain('X-WR-CALNAME:Home\\, sweet renewals')
    for (const line of text.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75)
  })
})
