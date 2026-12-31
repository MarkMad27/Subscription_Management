import { useState } from 'react'
import { CalendarPlus, ChevronLeft, ChevronRight } from 'lucide-react'
import { buildCalendar } from '../../shared/ics'
import { addDays, addMonths, monthKey } from '../../shared/schedule'
import type { Item } from '../../shared/types'
import { Confirm, Dialog, Empty, Tile, download } from '../components/ui'
import { formatDate, formatMoney, useHousehold } from '../household'

const firstWeekday = () => {
  try {
    const locale = new Intl.Locale(navigator.language) as Intl.Locale & { getWeekInfo?(): { firstDay: number }; weekInfo?: { firstDay: number } }
    return ((locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1) % 7
  } catch { return 1 }
}

export function Calendar({ onOpen }: { onOpen(item: Item): void }) {
  const { today, chargesBetween, money } = useHousehold()
  const [month, setMonth] = useState(`${monthKey(today)}-01`)
  const [selected, setSelected] = useState(today)
  const [connecting, setConnecting] = useState(false)

  const lead = (new Date(`${month}T00:00:00Z`).getUTCDay() - firstWeekday() + 7) % 7
  const start = addDays(month, -lead)
  const last = addDays(addMonths(month, 1), -1)
  const days = Array.from({ length: Math.ceil((lead + Number(last.slice(8))) / 7) * 7 }, (_, i) => addDays(start, i))
  const byDay = Map.groupBy(chargesBetween(days[0], days[days.length - 1]), (c) => c.date)
  const total = chargesBetween(month, last).reduce((s, c) => s + c.home, 0)
  const chosen = byDay.get(selected) ?? []
  const go = (to: string) => { setMonth(to); setSelected(monthKey(to) === monthKey(today) ? today : to) }

  return (
    <>
      <div className="calendar-head">
        <button className="icon-button" aria-label="Previous month" onClick={() => go(addMonths(month, -1))}><ChevronLeft size={20} /></button>
        <h2 aria-live="polite">{formatDate(month, { month: 'long', year: 'numeric' })}</h2>
        <button className="icon-button" aria-label="Next month" onClick={() => go(addMonths(month, 1))}><ChevronRight size={20} /></button>
        {monthKey(month) !== monthKey(today) && <button className="button small" onClick={() => go(`${monthKey(today)}-01`)}>Today</button>}
        <span className="muted push">{money(total)} this month</span>
        <button className="button connect-calendar" onClick={() => setConnecting(true)}><CalendarPlus size={18} />Add to my calendar</button>
      </div>
      <div className="calendar-layout">
        <div className="calendar">
          {days.slice(0, 7).map((d) => <span key={d} className="weekday">{formatDate(d, { weekday: 'short' })}</span>)}
          {days.map((day) => {
            const due = byDay.get(day) ?? []
            const classes = ['cell', monthKey(day) !== monthKey(month) && 'outside', day === today && 'today', day === selected && 'selected'].filter(Boolean).join(' ')
            return (
              <button key={day} className={classes} aria-pressed={day === selected} onClick={() => setSelected(day)}
                aria-label={`${formatDate(day, { dateStyle: 'full' })}, ${due.length ? due.map((c) => c.item.name).join(', ') : 'nothing due'}`}>
                <span className="cell-date">{Number(day.slice(8))}</span>
                {due.slice(0, 2).map((c) => <span key={c.item.id} className="cell-item"><Tile name={c.item.name} small /><span>{c.item.name}</span></span>)}
                {due.length > 2 && <span className="cell-more">+{due.length - 2}</span>}
              </button>
            )
          })}
        </div>
        <section className="panel day-panel" aria-live="polite">
          <header className="panel-head"><h2>{formatDate(selected, { weekday: 'long', month: 'long', day: 'numeric' })}</h2>{chosen.length > 0 && <span>{money(chosen.reduce((s, c) => s + c.home, 0))}</span>}</header>
          {chosen.length ? (
            <ul className="rows">{chosen.map((c) => (
              <li key={c.item.id}><button onClick={() => onOpen(c.item)}><Tile name={c.item.name} /><span className="grow"><strong>{c.item.name}</strong><small>{c.item.category}{c.paid ? ', paid' : ''}</small></span><b>{formatMoney(c.amount, c.currency)}</b></button></li>
            ))}</ul>
          ) : <Empty title="Nothing due" />}
        </section>
      </div>
      {connecting && <ConnectCalendar onClose={() => setConnecting(false)} />}
    </>
  )
}

function ConnectCalendar({ onClose }: { onClose(): void }) {
  const { feedPath, settings, allItems: items, today, backend, run, say } = useHousehold()
  const [resetting, setResetting] = useState(false)
  const address = `${location.origin}${feedPath}`
  return (
    <Dialog title="Renewals in your own calendar" onClose={onClose}>
      <div className="dialog-body prose">
        {backend.demo ? <p>In your own household this window gives you a private link for Apple Calendar, Google Calendar or Outlook. New renewals then appear there by themselves.</p> : (
          <>
            <p>Subscribe once, and changes you make here reach your calendar by themselves. How quickly depends on your calendar app.</p>
            <a className="button primary" href={address.replace(/^https?/, 'webcal')}>Subscribe on this device</a>
            <p>For Google Calendar or Outlook on the web, choose “From URL” or “Subscribe from web” and paste this link:</p>
            <div className="copy-row"><input id="feed-address" readOnly value={address} aria-label="Private calendar link" onFocus={(e) => e.target.select()} />
              <button className="button" onClick={() => navigator.clipboard.writeText(address).then(() => say('Link copied'), () => say('Select the link and copy it by hand', true))}>Copy</button></div>
            <p className="note">Anyone with this link can see your renewals, so keep it to yourself. <button className="link" onClick={() => setResetting(true)}>Get a new link</button></p>
          </>
        )}
        <h3>Reminders</h3>
        <p>Each renewal carries the reminders you chose for it. Apple Calendar can play them if you leave “Remove Alerts” off when subscribing. Google Calendar does not play them for subscribed calendars. On Android, open Renewals and tap the calendar button next to an expense to add its reminder instead.</p>
        {!__PREVIEW__ && <button className="button" onClick={() => download('duekeeper-renewals.ics', buildCalendar(settings.name, items, today), 'text/calendar')}>Download as a file instead</button>}
      </div>
      {resetting && <Confirm title="Get a new calendar link?" action="Replace link" onClose={() => setResetting(false)} onConfirm={() => void run(() => backend.resetFeed(), 'Your old link no longer works')}>
        <p>Calendars that use the current link stop updating until you subscribe again.</p>
      </Confirm>}
    </Dialog>
  )
}
