import { useState } from 'react'
import { CalendarPlus, Check, ExternalLink } from 'lucide-react'
import { addDays, addMonths, cycleLabel, monthKey, overdue, priceOn } from '../../shared/schedule'
import type { Item } from '../../shared/types'
import { AddReminder } from '../components/AddReminder'
import { Empty, Tile } from '../components/ui'
import { formatDate, formatMoney, useHousehold } from '../household'
import { whenLabel } from './Dashboard'

export function Renewals({ onOpen }: { onOpen(item: Item): void }) {
  const { items, today, chargesBetween, money, toHome, backend, run, canEdit } = useHousehold()
  const [months, setMonths] = useState(3)
  const [reminding, setReminding] = useState<Item>()
  const late = items.flatMap((item) => overdue(item, today).map((date) => {
    const { amount, currency } = priceOn(item, date)
    return { item, date, amount, currency, paid: false, home: toHome(amount, currency) }
  })).sort((a, b) => a.date.localeCompare(b.date))
  const list = chargesBetween(today, addMonths(today, months))
  const weekEnd = addDays(today, 6)
  const groups = [
    { title: 'Not marked as paid', rows: late, late: true },
    { title: 'Next 7 days', rows: list.filter((c) => c.date <= weekEnd) },
    ...[...Map.groupBy(list.filter((c) => c.date > weekEnd), (c) => monthKey(c.date))].map(([month, rows]) => ({ title: formatDate(`${month}-01`, { month: 'long', year: 'numeric' }), rows })),
  ].filter((g) => g.rows.length)

  return (
    <>
      <div className="filters">
        <select id="renewals-range" aria-label="Time range" value={months} onChange={(e) => setMonths(Number(e.target.value))}>
          <option value={1}>Next month</option><option value={3}>Next 3 months</option><option value={6}>Next 6 months</option><option value={12}>Next 12 months</option>
        </select>
        <span className="muted">{list.length} {list.length === 1 ? 'charge' : 'charges'}, {money(list.reduce((s, c) => s + c.home, 0))}</span>
      </div>
      {groups.length ? groups.map((group) => (
        <section key={group.title} className="renewal-group">
          <header><h2 className={'late' in group ? 'late' : ''}>{group.title}</h2><span>{money(group.rows.reduce((s, c) => s + c.home, 0))}</span></header>
          <ul className="rows cards">
            {group.rows.map((c) => (
              <li key={c.item.id + c.date}>
                <button onClick={() => onOpen(c.item)}>
                  <span className="date-block"><b>{Number(c.date.slice(8))}</b>{formatDate(c.date, { month: 'short' })}</span>
                  <Tile name={c.item.name} />
                  <span className="grow"><strong>{c.item.name}{c.item.trial && c.date === c.item.firstDate && <small className="tag">Trial ends</small>}</strong><small>{whenLabel(today, c.date)}, {cycleLabel(c.item).toLowerCase()}</small></span>
                  <span className="end"><b>{formatMoney(c.amount, c.currency)}</b><small className="pay">{c.item.payWith}</small></span>
                </button>
                <button className="icon-button" onClick={() => setReminding(c.item)} aria-label={`Add ${c.item.name} to my calendar`} title="Add to my calendar"><CalendarPlus size={18} /></button>
                {c.item.url && <a className="icon-button wide-only" href={c.item.url} target="_blank" rel="noopener noreferrer" aria-label={`Open the ${c.item.name} website`}><ExternalLink size={18} /></a>}
                {!c.item.autoPay && canEdit && (
                  <button className={c.paid ? 'button small done' : 'button small'} aria-pressed={c.paid} onClick={() => void run(() => backend.setPaid(c.item.id, c.date, !c.paid), c.paid ? 'Marked as not paid' : `${c.item.name} marked as paid`)}>
                    <Check size={16} />{c.paid ? 'Paid' : 'Mark paid'}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )) : <Empty title="No renewals in this period" />}
      {reminding && <AddReminder item={reminding} onClose={() => setReminding(undefined)} />}
    </>
  )
}
