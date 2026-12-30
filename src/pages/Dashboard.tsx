import { useMemo } from 'react'
import { AlertTriangle, Hourglass, PiggyBank, TrendingUp } from 'lucide-react'
import { addDays, addMonths, cycleLabel, daysBetween, isFree, isTrial, monthKey, overdue, payeeOf, perMonth } from '../../shared/schedule'
import type { Item } from '../../shared/types'
import { Pie } from '../components/Pie'
import { Empty, Panel, Tile } from '../components/ui'
import { formatDate, formatMoney, useHousehold } from '../household'

export const whenLabel = (today: string, date: string) => {
  const days = daysBetween(today, date)
  if (days < 0) return days === -1 ? 'Yesterday' : `${-days} days ago`
  return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`
}

const monthName = (month: string) => formatDate(`${month}-01`, { month: 'long', year: 'numeric' })

/** Chooses the month that the figures and charts describe. An empty value means the current month. */
export function PeriodPicker({ value, onChange }: { value: string; onChange(month: string): void }) {
  const { today } = useHousehold()
  const first = `${monthKey(today)}-01`
  const month = (offset: number) => monthKey(addMonths(first, offset))
  const option = (m: string) => <option key={m} value={m}>{monthName(m)}</option>
  return (
    <>
      <label>Month <select id="period" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">This month</option>
        <optgroup label="Previous months">{Array.from({ length: 12 }, (_, i) => option(month(-1 - i)))}</optgroup>
        <optgroup label="Planned">{Array.from({ length: 6 }, (_, i) => option(month(i + 1)))}</optgroup>
      </select></label>
      {value && <button className="button small" onClick={() => onChange('')}>Back to this month</button>}
    </>
  )
}

/** The next 30 days as a row of dates, with a tile standing on every day that money leaves. */
function Runway({ onOpen }: { onOpen(item: Item): void }) {
  const { today, chargesBetween, money, settings } = useHousehold()
  const list = chargesBetween(today, addDays(today, 29))
  const total = list.reduce((sum, c) => sum + c.home, 0)
  const biggest = list.reduce<(typeof list)[number] | undefined>((max, c) => (!max || c.home > max.home ? c : max), undefined)
  const endsTrial = (c: (typeof list)[number]) => c.item.trial && c.date === c.item.firstDate
  const days = Array.from({ length: 30 }, (_, i) => addDays(today, i))
  return (
    <section className="runway" aria-label="The next 30 days">
      <div className="runway-text">
        <h2>Next 30 days</h2>
        <p className="figure">{money(total)}</p>
        <p>{biggest
          ? <>{list.length} {list.length === 1 ? 'charge' : 'charges'}. The biggest is {biggest.item.name}, {formatMoney(biggest.amount, biggest.currency)} on {formatDate(biggest.date)}.</>
          : 'Nothing is due.'}{list.some((c) => c.currency !== settings.currency) && ' Other currencies are converted.'}{list.some(endsTrial) && <> <span className="trial-key" />A free trial ends.</>}</p>
      </div>
      <div className="runway-strip" tabIndex={0} role="group" aria-label="Charges by day">
        {days.map((day, i) => {
          const due = list.filter((c) => c.date === day).sort((a, b) => Number(endsTrial(b)) - Number(endsTrial(a)))
          return (
            <div key={day} className={i === 0 ? 'day now' : 'day'}>
              <div className="stack">
                {due.length > 2 && <span className="more">+{due.length - 1}</span>}
                {due.slice(0, due.length > 2 ? 1 : 2).map((c) => {
                  const text = `${c.item.name}, ${formatMoney(c.amount, c.currency)}, ${formatDate(day)}${endsTrial(c) ? ', free trial ends' : ''}`
                  return <button key={c.item.id} className={endsTrial(c) ? 'trial' : ''} onClick={() => onOpen(c.item)} title={text} aria-label={text}><Tile name={c.item.name} small /></button>
                })}
              </div>
              <span className="date">{i === 0 || day.endsWith('-01') ? formatDate(day) : Number(day.slice(8))}</span>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function MonthChart({ selected, onSelect }: { selected: string; onSelect(month: string): void }) {
  const { today, chargesBetween, money, settings } = useHousehold()
  const current = monthKey(today)
  const months = useMemo(() => {
    // Five months back and six ahead, moved back when an older month is chosen.
    const usual = addMonths(`${current}-01`, -5)
    const first = `${selected}-01` < usual ? `${selected}-01` : usual
    return Array.from({ length: 12 }, (_, i) => {
      const start = addMonths(first, i)
      const list = chargesBetween(start, addDays(addMonths(start, 1), -1))
      return { key: monthKey(start), count: list.length, total: list.reduce((sum, c) => sum + c.home, 0) }
    })
  }, [current, selected, chargesBetween])
  const max = Math.max(...months.map((m) => m.total), settings.monthlyBudget)
  if (!max) return <Empty title="No charges yet">Your months will appear here.</Empty>
  const shown = months.find((m) => m.key === selected)!
  return (
    <>
      <p className="chart-readout"><strong>{money(shown.total)}</strong> {monthName(shown.key)}, {shown.count} {shown.count === 1 ? 'charge' : 'charges'}</p>
      <div className="month-chart">
        {settings.monthlyBudget > 0 && <div className="budget-line" style={{ bottom: `calc(28px + (100% - 28px) * ${settings.monthlyBudget / max})` }}><span>Budget {money(settings.monthlyBudget, { whole: true })}</span></div>}
        {months.map((m) => (
          <button key={m.key} className={`month-col ${m.key === current ? 'now' : m.key > current ? 'ahead' : ''} ${m.key === selected ? 'on' : ''}`}
            onClick={() => onSelect(m.key === current ? '' : m.key)} aria-pressed={m.key === selected} aria-label={`${monthName(m.key)}: ${money(m.total)}`}>
            <span className="month-tip"><b>{money(m.total)}</b>{monthName(m.key)}</span>
            <span className="bar-space"><span className="bar" style={{ height: `${(m.total / max) * 100}%` }} /></span>
            <span className="tick">{formatDate(`${m.key}-01`, { month: 'short' })}</span>
          </button>
        ))}
      </div>
      <p className="legend"><span><i className="key past" />Past months</span><span><i className="key now" />This month</span><span><i className="key ahead" />Planned</span><span>Choose a bar to see that month</span></p>
    </>
  )
}

export interface BarRow { label: string; value: number }
export const share = (part: number) => (part > 0 && part < 0.005 ? '<1%' : `${Math.round(part * 100)}%`)

/** The total, then labelled horizontal bars. `note` says which period the total covers. */
export function Bars({ rows, note }: { rows: BarRow[]; note: string }) {
  const { money } = useHousehold()
  const total = rows.reduce((sum, r) => sum + r.value, 0)
  const max = Math.max(...rows.map((r) => r.value))
  return (
    <>
      <p className="chart-readout"><strong>{money(total)}</strong> {note}</p>
      {rows.length === 0 ? <p className="muted">Nothing was charged.</p> : (
        <ul className="bars">
          {rows.map((r) => (
            <li key={r.label}>
              <span className="bar-label">{r.label}</span>
              <span className="bar-value">{money(r.value)} <small>{share(r.value / total)}</small></span>
              <span className="bar-track"><span style={{ width: `${(r.value / max) * 100}%` }} /></span>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

/** Adds up charges per label, largest first. */
export const sumBy = (list: { item: Item; home: number }[], label: (item: Item) => string): BarRow[] =>
  [...Map.groupBy(list, (c) => label(c.item))].map(([key, rows]) => ({ label: key, value: rows.reduce((sum, c) => sum + c.home, 0) })).sort((a, b) => b.value - a.value)

/** Keeps the largest rows and adds the others together. */
export const shorten = (rows: BarRow[]) =>
  rows.length > 7 ? [...rows.slice(0, 6), { label: 'Everything else', value: rows.slice(6).reduce((sum, r) => sum + r.value, 0) }] : rows

const sum = (list: { home: number }[]) => list.reduce((total, c) => total + c.home, 0)

function Trials({ trials, onOpen }: { trials: Item[]; onOpen(item: Item): void }) {
  const { today, money, toHome } = useHousehold()
  return (
    <Panel title="Free trials" className="trials" aside={<span>{trials.length} running</span>}>
      <ul className="rows">
        {trials.map((item) => (
          <li key={item.id}><button onClick={() => onOpen(item)}>
            <span className="days-left"><b>{daysBetween(today, item.firstDate)}</b>{daysBetween(today, item.firstDate) === 1 ? 'day' : 'days'}</span>
            <span className="grow"><strong>{item.name}</strong><small>First charge {formatDate(item.firstDate)}</small></span>
            <span className="end"><b>{formatMoney(item.amount, item.currency)}</b><small>{cycleLabel(item)}</small></span>
          </button></li>
        ))}
      </ul>
      <p className="muted">Keeping {trials.length === 1 ? 'it' : 'them all'} costs {money(trials.reduce((total, i) => total + toHome(perMonth(i), i.currency) * 12, 0))} a year.</p>
    </Panel>
  )
}

export function Dashboard({ period, onPeriod, onOpen, onAdd, onImport }: { period: string; onPeriod(month: string): void; onOpen(item: Item): void; onAdd(): void; onImport(): void }) {
  const h = useHousehold()
  const { today, items, allItems, money, settings, activity, personName, chargesBetween } = h

  if (!allItems.length) {
    return (
      <div className="start">
        <h1>Add your first subscription</h1>
        <p>Streaming, music, software, news, storage, insurance: anything that keeps renewing. Your dashboard, renewals and calendar fill in as you go.</p>
        {h.canEdit ? <div className="row"><button className="button primary" onClick={onAdd}>Add an expense</button><button className="button" onClick={onImport}>Import from Excel or CSV</button></div>
          : <p>An owner or editor of this household can add expenses.</p>}
      </div>
    )
  }

  const current = monthKey(today)
  const month = period || current
  const isNow = month === current
  const start = `${month}-01`
  const end = addDays(addMonths(start, 1), -1)
  const inMonth = chargesBetween(start, end)
  const cost = sum(inMonth)
  const following = sum(chargesBetween(addDays(end, 1), addDays(addMonths(start, 2), -1)))
  const year = month.slice(0, 4)
  const annual = sum(chargesBetween(`${year}-01-01`, `${year}-12-31`))
  const toDate = sum(chargesBetween(`${year}-01-01`, isNow ? today : end))
  const note = isNow ? `this month, ${money(sum(inMonth.filter((c) => c.date <= today)))} so far` : monthName(month)

  const active = items.filter((i) => i.status === 'active')
  const free = active.filter((i) => isFree(i, today))
  const trials = items.filter((i) => isTrial(i, today)).sort((a, b) => a.firstDate.localeCompare(b.firstDate))
  const upcoming = chargesBetween(today, addDays(today, 45)).slice(0, trials.length ? 4 : 6)
  const usage = settings.monthlyBudget ? cost / settings.monthlyBudget : 0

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
      <div className="stats">
        <div><span>Active subscriptions</span><strong>{active.length}</strong><small>{free.length} free{trials.length > 0 && `, ${trials.length} of them on trial`}</small></div>
        <div><span>Monthly cost</span><strong>{money(cost)}</strong><small>{isNow ? 'Next month' : 'The month after'} {money(following)}</small></div>
        <div><span>Annual cost</span><strong>{money(annual)}</strong><small>{isNow ? 'YTD' : `YTD ${formatDate(end)}`} {money(toDate)}</small></div>
        <div>
          <span>Monthly budget</span>
          {settings.monthlyBudget ? (
            <><strong>{Math.round(usage * 100)}% used</strong>
              <span className={usage > 1 ? 'meter over' : 'meter'} role="img" aria-label={`${money(cost)} of ${money(settings.monthlyBudget)}`}><i style={{ width: `${Math.min(100, usage * 100)}%` }} /></span></>
          ) : h.role === 'owner' ? <a className="button small" href="#household"><PiggyBank size={16} />Set a budget</a> : <strong>Not set</strong>}
        </div>
      </div>
      <Runway onOpen={onOpen} />
      {alerts.length > 0 && (
        <ul className="alerts" aria-label="Needs a look">
          {alerts.map(({ id, icon: Icon, tone, item, title, text }) => (
            <li key={id}><button className={tone} onClick={() => onOpen(item)}><Icon size={20} aria-hidden="true" /><span><strong>{title}</strong>{text}</span></button></li>
          ))}
        </ul>
      )}
      <div className="grid">
        <Panel title="Month by month" className="span-2 months"><MonthChart selected={month} onSelect={onPeriod} /></Panel>
        <div className="panel-stack">
          {trials.length > 0 && <Trials trials={trials} onOpen={onOpen} />}
          <Panel title="Coming up" aside={<a href="#renewals">All renewals</a>}>
            {upcoming.length ? (
              <ul className="rows">
                {upcoming.map((c) => (
                  <li key={c.item.id + c.date}><button onClick={() => onOpen(c.item)}><Tile name={c.item.name} /><span className="grow"><strong>{c.item.name}</strong><small>{whenLabel(today, c.date)}, {formatDate(c.date)}</small></span><b>{formatMoney(c.amount, c.currency)}</b></button></li>
                ))}
              </ul>
            ) : <Empty title="Nothing in the next 45 days" />}
          </Panel>
        </div>
        <Panel title="By Payee"><Bars note={note} rows={shorten(sumBy(inMonth, payeeOf))} /></Panel>
        <Panel title="By Category"><Bars note={note} rows={shorten(sumBy(inMonth, (i) => i.category))} /></Panel>
        <div className="panel-stack">
          <Panel title="By User"><Pie note={note} rows={shorten(sumBy(inMonth, (i) => personName(i.ownerId)))} /></Panel>
          <Panel title="By Payment method"><Bars note={note} rows={shorten(sumBy(inMonth, (i) => i.payWith || 'Not set'))} /></Panel>
        </div>
        <Panel title="Latest changes" className="span-all" aside={<span className={h.live ? 'live on' : 'live'}>{h.live ? 'Live' : 'Reconnecting'}</span>}>
          {activity.length ? (
            <ul className="feed">
              {activity.slice(0, 6).map((a) => <li key={a.id}><span><strong>{a.who}</strong> {a.text}</span><time dateTime={a.at}>{timeAgo(a.at)}</time></li>)}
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
