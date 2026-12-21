import { addDays, charges } from './schedule'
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
      'BEGIN:VEVENT', `UID:${item.id}-${compact(date)}@duebook`, `DTSTAMP:${stamp}`,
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
