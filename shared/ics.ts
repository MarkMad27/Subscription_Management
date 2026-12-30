import { addDays, addMonths, charges, occurrences } from './schedule'
import { APP_NAME, type Item } from './types'

const escape = (text: string) => text.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1')
const compact = (date: string) => date.replaceAll('-', '')

/** Calendar lines may hold 75 bytes; longer ones continue on the next line after a space. */
function fold(line: string) {
  const bytes = new TextEncoder()
  let out = '', size = 0
  for (const char of line) {
    const length = bytes.encode(char).length
    if (size + length > 74) { out += '\r\n '; size = 1 }
    out += char
    size += length
  }
  return out
}

/** Alarms ring at 9 in the morning, `days` before an all-day event. */
const trigger = (days: number) => (days === 0 ? 'PT9H' : `-PT${days * 24 - 9}H`)

/**
 * A repeating reminder that sits in someone's own calendar: its first date and its repeat rule.
 * It rings `days` before each charge. Undefined when no reminder is left to give.
 */
export function reminderSeries(item: Item, days: number, today: string) {
  if (item.status !== 'active') return undefined
  const { unit, every } = item
  const until = item.endsOn ? `;UNTIL=${compact(addDays(item.endsOn, -days))}` : ''
  const dueDay = Number(item.firstDate.slice(8))
  // Counting back more than 28 days from a month's end would skip February, so ring slightly later instead.
  if (unit === 'month') days = Math.min(days, dueDay === 31 ? 27 : dueDay + 27)
  const day = dueDay - days
  // Long enough to find a month that has the 29th, 30th or 31st, or a leap year.
  const dates = occurrences(item, addDays(today, days), addMonths(addDays(today, days), unit === 'year' ? every * 96 : Math.max(14, every * 14)))
    .filter((d) => (unit !== 'month' && unit !== 'year') || Number(d.slice(8)) === dueDay)
  if (!dates.length) return undefined
  const repeat = `RRULE:FREQ=${{ day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' }[unit]};INTERVAL=${every}`
  let rule = repeat
  if (unit === 'month') {
    // Counting back from the month's end keeps short months right: day 0 is the last day of the month before.
    if (dueDay === 31) rule += `;BYMONTHDAY=${-1 - days}`
    else if (day < 1) rule += `;BYMONTHDAY=${day - 1}`
    else if (day > 28) rule += `;BYMONTHDAY=${Array.from({ length: day - 27 }, (_, i) => 28 + i).join(',')};BYSETPOS=-1`
    else rule += `;BYMONTHDAY=${day}`
  }
  return { date: addDays(dates[0], -days), rule: rule + until, days }
}

const priceOf = (item: Item) => `${item.amount.toFixed(2)} ${item.currency}`
const ahead = (days: number) => (days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`)

/** Opens Google Calendar with a repeating 9 in the morning reminder filled in, ready to save. */
export function googleReminderLink(item: Item, days: number, today: string) {
  const series = reminderSeries(item, days, today)
  if (!series) return undefined
  const day = compact(series.date)
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: 'TEMPLATE', text: `${item.name} ${item.autoPay ? 'renews' : 'is due'} ${ahead(series.days)} (${priceOf(item)})`,
    dates: `${day}T090000/${day}T091500`, recur: series.rule, details: `Reminder from ${APP_NAME}.`, crm: 'AVAILABLE',
  })}`
}

/** One repeating event for a single expense, with its reminders attached. */
export function buildReminder(item: Item, today: string, now = new Date()) {
  const series = reminderSeries(item, 0, today)
  if (!series) return undefined
  const title = escape(`${item.name}: ${priceOf(item)}`)
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${APP_NAME}//EN`, 'BEGIN:VEVENT', `UID:${item.id}@duekeeper`,
    `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d{3}/g, '')}`, `DTSTART;VALUE=DATE:${compact(series.date)}`, `DTEND;VALUE=DATE:${compact(addDays(series.date, 1))}`,
    series.rule, `SUMMARY:${title}`, 'TRANSP:TRANSPARENT',
    ...(item.remindDays.length ? item.remindDays : [1]).flatMap((days) => ['BEGIN:VALARM', 'ACTION:DISPLAY', `TRIGGER:${trigger(days)}`, `DESCRIPTION:${title}`, 'END:VALARM']),
    'END:VEVENT', 'END:VCALENDAR',
  ].map(fold).join('\r\n') + '\r\n'
}

/** One all-day event per charge, from a month ago to a year ahead, each with its own reminders. */
export function buildCalendar(name: string, items: Item[], today: string, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, '')
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${APP_NAME}//EN`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${escape(`${name} renewals`)}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H',
  ]
  for (const { item, date, amount, currency, paid } of charges(items, addDays(today, -31), addDays(today, 366))) {
    const price = `${amount.toFixed(2)} ${currency}`
    lines.push(
      'BEGIN:VEVENT', `UID:${item.id}-${compact(date)}@duekeeper`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(date)}`, `DTEND;VALUE=DATE:${compact(addDays(date, 1))}`,
      `SUMMARY:${escape(`${item.name}: ${price}${paid ? ' (paid)' : ''}`)}`,
      `DESCRIPTION:${escape([item.category, item.payWith && `Paid with ${item.payWith}`, item.autoPay ? 'Renews automatically' : 'Needs to be paid by hand', item.url].filter(Boolean).join('\n'))}`,
      'TRANSP:TRANSPARENT',
    )
    if (!paid && date >= today) {
      for (const days of item.remindDays) {
        lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `TRIGGER:${trigger(days)}`, `DESCRIPTION:${escape(`${item.name}: ${price}`)}`, 'END:VALARM')
      }
    }
    lines.push('END:VEVENT')
  }
  return [...lines, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n'
}
