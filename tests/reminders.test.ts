import { rrulestr } from 'rrule'
import { describe, expect, it } from 'vitest'
import { buildReminder, googleReminderLink, reminderSeries } from '../shared/ics'
import { addDays, addMonths, createItem, daysBetween, occurrences } from '../shared/schedule'
import { ItemInput, REMINDER_DAYS } from '../shared/types'

const make = (patch: Partial<ItemInput>) => createItem(ItemInput.parse({ name: 'Rent', amount: 10, currency: 'USD', unit: 'month', every: 1, firstDate: '2026-01-05', category: 'Other', ...patch }), 'id', '2026-01-01')
const expand = (series: { date: string; rule: string }, to: string) =>
  rrulestr(`DTSTART:${series.date.replaceAll('-', '')}T000000Z\n${series.rule}`).between(new Date(`${series.date}T00:00:00Z`), new Date(`${to}T00:00:00Z`), true).map((d) => d.toISOString().slice(0, 10))

describe('repeating calendar reminders', () => {
  it('ring close to the right day before every charge, whatever the billing day', () => {
    const today = '2026-02-10', to = '2030-02-10'
    for (const every of [1, 3]) for (let day = 1; day <= 31; day++) for (const days of REMINDER_DAYS) {
      const item = make({ every, firstDate: `2026-01-${String(day).padStart(2, '0')}` })
      const series = reminderSeries(item, days, today)!
      const rings = expand(series, to)
      const due = occurrences(item, series.date, addMonths(to, 3))
      const where = `day ${day}, ${days} before, every ${every}`
      expect(rings[0], where).toBe(series.date)
      expect(series.date >= today, where).toBe(true)
      // Charges that follow the first reminder each have exactly one, at most 3 days off in short months.
      const first = due.findIndex((d) => Math.abs(daysBetween(series.date, d) - days) <= 3)
      rings.forEach((ring, i) => {
        const off = daysBetween(ring, due[first + i]) - days
        expect(Math.abs(off), `${where}: ${ring} for ${due[first + i]}`).toBeLessThanOrEqual(3)
      })
    }
  })

  it('handles weekly, yearly, ended and paused expenses', () => {
    const weekly = reminderSeries(make({ unit: 'week', every: 2 }), 3, '2026-02-01')!
    expect(expand(weekly, '2026-03-20')).toEqual(['2026-02-13', '2026-02-27', '2026-03-13'])
    expect(expand(reminderSeries(make({ unit: 'year' }), 14, '2026-02-01')!, '2028-06-30')).toEqual(['2026-12-22', '2027-12-22'])
    const ending = reminderSeries(make({ endsOn: '2026-04-05' }), 3, '2026-02-10')!
    expect(expand(ending, '2027-01-01')).toEqual(['2026-03-02', '2026-04-02'])
    expect(reminderSeries(make({ status: 'cancelled' }), 3, '2026-02-10')).toBeUndefined()
    expect(reminderSeries(make({ endsOn: '2026-02-01' }), 0, '2026-02-10')).toBeUndefined()
  })

  it('fills in Google Calendar and writes an Apple Calendar event', () => {
    const item = make({ name: 'A & B', remindDays: [1, 3], autoPay: false })
    const url = new URL(googleReminderLink(item, 3, '2026-02-10')!)
    expect(url.origin + url.pathname).toBe('https://calendar.google.com/calendar/render')
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ text: 'A & B is due in 3 days (10.00 USD)', dates: '20260302T090000/20260302T091500', recur: 'RRULE:FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=2' })
    const text = buildReminder(item, '2026-02-10')!
    expect(text).toContain('DTSTART;VALUE=DATE:20260305\r\nDTEND;VALUE=DATE:20260306\r\nRRULE:FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=5')
    expect(text.match(/TRIGGER:.*/g)).toEqual(['TRIGGER:-PT15H', 'TRIGGER:-PT63H'])
    expect(addDays('2026-03-05', -3)).toBe('2026-03-02')
  })
})
