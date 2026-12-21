import { useMemo, useState } from 'react'
import { AlertTriangle, Hourglass, PiggyBank, TrendingUp } from 'lucide-react'
import { addDays, addMonths, cycleLabel, daysBetween, monthKey, overdue, perMonth } from '../../shared/schedule'
import type { Item } from '../../shared/types'
import { Empty, Panel, Tile } from '../components/ui'
import { formatDate, formatMoney, useHousehold } from '../household'

export const whenLabel = (today: string, date: string) => {
  const days = daysBetween(today, date)
  if (days < 0) return days === -1 ? 'Yesterday' : `${-days} days ago`
  return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`
}

/** The next 30 days as a row of dates, with a tile standing on every day that money leaves. */
function Runway({ onOpen }: { onOpen(item: Item): void }) {
  const { today, chargesBetween, money, settings } = useHousehold()
  const list = chargesBetween(today, addDays(today, 29))
  const total = list.reduce((sum, c) => sum + c.home, 0)
  const biggest = list.reduce<(typeof list)[number] | undefined>((max, c) => (!max || c.home > max.home ? c : max), undefined)
  const days = Array.from({ length: 30 }, (_, i) => addDays(today, i))
  return (
    <section className="runway" aria-label="The next 30 days">
      <div className="runway-text">
        <h2>Next 30 days</h2>
        <p className="figure">{money(total)}</p>
        <p>{biggest
          ? <>{list.length} {list.length === 1 ? 'charge' : 'charges'}. The biggest is {biggest.item.name}, {formatMoney(biggest.amount, biggest.currency)} on {formatDate(biggest.date)}.</>
          : 'Nothing is due.'} {list.some((c) => c.currency !== settings.currency) && 'Other currencies are converted.'}</p>
      </div>
      <div className="runway-strip" tabIndex={0} role="group" aria-label="Charges by day">
        {days.map((day, i) => {
          const due = list.filter((c) => c.date === day)
          return (
            <div key={day} className={i === 0 ? 'day now' : 'day'}>
              <div className="stack">
                {due.length > 3 && <span className="more">+{due.length - 3}</span>}
                {due.slice(0, 3).map((c) => (
                  <button key={c.item.id} onClick={() => onOpen(c.item)} title={`${c.item.name}, ${formatMoney(c.amount, c.currency)}, ${formatDate(day)}`} aria-label={`${c.item.name}, ${formatMoney(c.amount, c.currency)}, ${formatDate(day)}`}><Tile name={c.item.name} small /></button>
                ))}
              </div>
              <span className="date">{Number(day.slice(8))}</span>
              <span className="month">{i === 0 || day.endsWith('-01') ? formatDate(day, { month: 'short' }) : ''}</span>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function MonthChart() {
  const { today, chargesBetween, money, settings } = useHousehold()
  const [active, setActive] = useState<number>()
  const months = useMemo(() => {
    const first = `${monthKey(today)}-01`
    return Array.from({ length: 12 }, (_, i) => {
      const start = addMonths(first, i - 5)
      const list = chargesBetween(start, addDays(addMonths(start, 1), -1))
      return { start, count: list.length, total: list.reduce((sum, c) => sum + c.home, 0) }
    })
  }, [today, chargesBetween])
  const max = Math.max(...months.map((m) => m.total), settings.monthlyBudget)
  if (!max) return <Empty title="No charges yet">Your months will appear here.</Empty>
  const shown = months[active ?? 5]
  return (
    <>
      <p className="chart-readout"><strong>{money(shown.total)}</strong> {formatDate(shown.start, { month: 'long', year: 'numeric' })}, {shown.count} {shown.count === 1 ? 'charge' : 'charges'}</p>
      <div className="month-chart" onPointerLeave={() => setActive(undefined)}>
        {settings.monthlyBudget > 0 && <div className="budget-line" style={{ bottom: `calc(28px + (100% - 28px) * ${settings.monthlyBudget / max})` }}><span>Budget {money(settings.monthlyBudget, { whole: true })}</span></div>}
        {months.map((m, i) => (
          <button key={m.start} className={`month-col ${i === 5 ? 'now' : i > 5 ? 'ahead' : ''} ${i === active ? 'on' : ''}`}
            onPointerEnter={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(undefined)} onClick={() => setActive(i)}
            aria-label={`${formatDate(m.start, { month: 'long', year: 'numeric' })}: ${money(m.total)}`}>
            <span className="bar-space"><span className="bar" style={{ height: `${(m.total / max) * 100}%` }} /></span>
            <span className="tick">{formatDate(m.start, { month: 'short' })}</span>
          </button>
        ))}
      </div>
      <p className="legend"><span><i className="key past" />Past months</span><span><i className="key now" />This month</span><span><i className="key ahead" />Planned</span></p>
    </>
  )
}

const share = (part: number) => (part > 0 && part < 0.005 ? '<1%' : `${Math.round(part * 100)}%`)

/** Labelled horizontal bars, largest first. */
export function Bars({ rows }: { rows: { label: string; value: number }[] }) {
  const { money } = useHousehold()
  const total = rows.reduce((sum, r) => sum + r.value, 0)
  const max = Math.max(...rows.map((r) => r.value))
  return (
    <ul className="bars">
      {rows.map((r) => (
        <li key={r.label}>
          <span className="bar-label">{r.label}</span>
          <span className="bar-value">{money(r.value)} <small>{share(r.value / total)}</small></span>
          <span className="bar-track"><span style={{ width: `${(r.value / max) * 100}%` }} /></span>
        </li>
      ))}
    </ul>
  )
}

export function useMonthly() {
  const { items, toHome } = useHousehold()
  return useMemo(() => {
    const active = items.filter((i) => i.status === 'active').map((item) => ({ item, monthly: toHome(perMonth(item), item.currency) }))
    const group = (key: (item: Item) => string) => [...Map.groupBy(active, (a) => key(a.item))]
      .map(([label, list]) => ({ label, value: list.reduce((sum, a) => sum + a.monthly, 0) }))
      .filter((g) => g.value > 0).sort((a, b) => b.value - a.value)
    return { active, total: active.reduce((sum, a) => sum + a.monthly, 0), group }
  }, [items, toHome])
}

export function Dashboard({ onOpen, onAdd, onImport }: { onOpen(item: Item): void; onAdd(): void; onImport(): void }) {
  const h = useHousehold()
  const { today, items, money, settings, activity, personName, chargesBetween } = h
  const { active, total, group } = useMonthly()

  if (!items.length) {
    return (
      <div className="start">
        <h1>Add your first expense</h1>
        <p>Subscriptions, rent, insurance, anything that comes back. Your dashboard, renewals and calendar fill in as you go.</p>
        {h.canEdit ? <div className="row"><button className="button primary" onClick={onAdd}>Add an expense</button><button className="button" onClick={onImport}>Import from Excel or CSV</button></div>
          : <p>An owner or editor of this household can add expenses.</p>}
      </div>
    )
  }

  const upcoming = chargesBetween(today, addDays(today, 45)).slice(0, 6)
  const byCategory = group((i) => i.category)
  const byPerson = group((i) => personName(i.ownerId))
  const byPayment = group((i) => i.payWith || 'Not set')
  const shownCategories = byCategory.length > 7 ? [...byCategory.slice(0, 6), { label: 'Everything else', value: byCategory.slice(6).reduce((s, c) => s + c.value, 0) }] : byCategory
  const nextMonth = addMonths(`${monthKey(today)}-01`, 1)
  const sumOf = (from: string, to: string) => chargesBetween(from, to).filter((c) => !c.paid).reduce((sum, c) => sum + c.home, 0)
  const automatic = active.filter((a) => a.item.autoPay).length
  const usage = settings.monthlyBudget ? total / settings.monthlyBudget : 0

  const alerts = [
    ...items.flatMap((item) => overdue(item, today).map((date) => ({ id: `${item.id}${date}`, icon: AlertTriangle, tone: 'bad', item, title: `${item.name} is not marked as paid`, text: `It was due ${whenLabel(today, date).toLowerCase()}.` }))),
    ...items.filter((i) => i.trial && i.status === 'active' && i.firstDate >= today && daysBetween(today, i.firstDate) <= 14).map((item) => ({
      id: `${item.id}trial`, icon: Hourglass, tone: 'warn', item, title: `${item.name} trial ends ${whenLabel(today, item.firstDate).toLowerCase()}`, text: `Then ${formatMoney(item.amount, item.currency)} ${cycleLabel(item).toLowerCase()}.`,
    })),
    ...items.filter((i) => i.status === 'active').flatMap((item) => {
      const [before, last] = item.prices.slice(-2)
      if (!last || last.from > today || daysBetween(last.from, today) > 90 || before.currency !== last.currency || last.amount <= before.amount) return []
      return [{ id: `${item.id}price`, icon: TrendingUp, tone: 'info', item, title: `${item.name} went up`, text: `From ${formatMoney(before.amount, before.currency)} to ${formatMoney(last.amount, last.currency)} on ${formatDate(last.from)}.` }]
    }),
  ]

  return (
    <div className="dashboard">
      <Runway onOpen={onOpen} />
      <div className="stats">
        <div><span>Average month</span><strong>{money(total)}</strong><small>{money(total * 12, { whole: true })} a year</small></div>
        <div><span>Left this month</span><strong>{money(sumOf(today, addDays(nextMonth, -1)))}</strong><small>Next month {money(sumOf(nextMonth, addDays(addMonths(nextMonth, 1), -1)))}</small></div>
        <div><span>Active expenses</span><strong>{active.length}</strong><small>{automatic} automatic, {active.length - automatic} by hand</small></div>
        <div>
          <span>Monthly budget</span>
          {settings.monthlyBudget ? (
            <><strong>{Math.round(usage * 100)}% used</strong>
              <span className={usage > 1 ? 'meter over' : 'meter'} role="img" aria-label={`${money(total)} of ${money(settings.monthlyBudget)}`}><i style={{ width: `${Math.min(100, usage * 100)}%` }} /></span></>
          ) : h.role === 'owner' ? <a className="button small" href="#household"><PiggyBank size={16} />Set a budget</a> : <strong>Not set</strong>}
        </div>
      </div>
      {alerts.length > 0 && (
        <ul className="alerts" aria-label="Needs a look">
          {alerts.map(({ id, icon: Icon, tone, item, title, text }) => (
            <li key={id}><button className={tone} onClick={() => onOpen(item)}><Icon size={20} aria-hidden="true" /><span><strong>{title}</strong>{text}</span></button></li>
          ))}
        </ul>
      )}
      <div className="grid">
        <Panel title="Month by month" className="span-2"><MonthChart /></Panel>
        <Panel title="Coming up" aside={<a href="#renewals">All renewals</a>}>
          {upcoming.length ? (
            <ul className="rows">
              {upcoming.map((c) => (
                <li key={c.item.id + c.date}><button onClick={() => onOpen(c.item)}><Tile name={c.item.name} /><span className="grow"><strong>{c.item.name}</strong><small>{whenLabel(today, c.date)}, {formatDate(c.date)}</small></span><b>{formatMoney(c.amount, c.currency)}</b></button></li>
              ))}
            </ul>
          ) : <Empty title="Nothing in the next 45 days" />}
        </Panel>
        <Panel title="Where it goes" aside={<span className="muted">average month</span>}><Bars rows={shownCategories} /></Panel>
        <div className="panel-stack">
          <Panel title="Who it is for" aside={<span className="muted">average month</span>}><Bars rows={byPerson} /></Panel>
          <Panel title="How it is paid" aside={<span className="muted">average month</span>}><Bars rows={byPayment} /></Panel>
        </div>
        <Panel title="Latest changes" aside={<span className={h.live ? 'live on' : 'live'}>{h.live ? 'Live' : 'Reconnecting'}</span>}>
          {activity.length ? (
            <ul className="feed">
              {activity.slice(0, 7).map((a) => <li key={a.id}><span><strong>{a.who}</strong> {a.text}</span><time dateTime={a.at}>{timeAgo(a.at)}</time></li>)}
            </ul>
          ) : <Empty title="No changes yet" />}
        </Panel>
      </div>
    </div>
  )
}

function timeAgo(at: string) {
  const minutes = Math.round((Date.now() - Date.parse(at)) / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} h ago`
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(at))
}
