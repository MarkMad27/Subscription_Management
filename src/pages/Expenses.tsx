import { useState } from 'react'
import { Search, Upload } from 'lucide-react'
import { cycleLabel, daysBetween, isFree, isTrial, nextDate, perMonth } from '../../shared/schedule'
import { CATEGORIES, type Item, type Status } from '../../shared/types'
import { Empty, Tile } from '../components/ui'
import { formatDate, formatMoney, useHousehold } from '../household'

const SORTS = { next: 'Next charge', cost: 'Highest cost', name: 'Name' }

export function Expenses({ onOpen, onImport }: { onOpen(item: Item): void; onImport(): void }) {
  const { items, members, today, money, toHome, personName, canEdit } = useHousehold()
  const [text, setText] = useState('')
  const [status, setStatus] = useState<Status | 'all' | 'trial' | 'free'>('active')
  const [category, setCategory] = useState('')
  const [person, setPerson] = useState('')
  const [sort, setSort] = useState<keyof typeof SORTS>('next')

  const query = text.trim().toLowerCase()
  const list = items
    .filter((i) => (status === 'all' || (status === 'trial' ? isTrial(i, today) : status === 'free' ? isFree(i, today) : i.status === status)) && (!category || i.category === category) && (!person || (person === 'shared' ? !i.ownerId : i.ownerId === person))
      && (!query || [i.name, i.payee, i.category, i.payWith, i.notes].some((v) => v.toLowerCase().includes(query))))
    .map((item) => ({ item, monthly: toHome(perMonth(item), item.currency), next: nextDate(item, today) }))
    .sort((a, b) => sort === 'name' ? a.item.name.localeCompare(b.item.name) : sort === 'cost' ? b.monthly - a.monthly : (a.next ?? '9999').localeCompare(b.next ?? '9999') || a.item.name.localeCompare(b.item.name))
  const used = CATEGORIES.filter((c) => items.some((i) => i.category === c))

  return (
    <>
      <div className="filters">
        <label className="search"><Search size={18} aria-hidden="true" /><input id="search" type="search" placeholder="Search" aria-label="Search expenses" value={text} onChange={(e) => setText(e.target.value)} /></label>
        <select id="filter-status" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}><option value="active">Active</option><option value="trial">Free trials</option><option value="free">Free right now</option><option value="paused">Paused</option><option value="cancelled">Cancelled</option><option value="all">Any status</option></select>
        <select id="filter-category" aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{used.map((c) => <option key={c}>{c}</option>)}</select>
        {members.length > 1 && <select id="filter-person" aria-label="Person" value={person} onChange={(e) => setPerson(e.target.value)}><option value="">All people</option><option value="shared">Everyone (shared)</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>}
        <select id="filter-sort" aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value as keyof typeof SORTS)}>{Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        {canEdit && <button className="button" onClick={onImport}><Upload size={18} />Import</button>}
      </div>
      {list.length ? (
        <>
          <ul className="rows cards">
            {list.map(({ item, monthly, next }) => (
              <li key={item.id}>
                <button onClick={() => onOpen(item)} className={item.status === 'active' ? '' : 'faded'}>
                  <Tile name={item.name} />
                  <span className="grow"><strong>{item.name}{item.status !== 'active' && <small className="tag">{item.status === 'paused' ? 'Paused' : 'Cancelled'}</small>}{isTrial(item, today) && <small className="tag trial">Trial, {daysBetween(today, item.firstDate)} days left</small>}</strong><small>{item.category}, {personName(item.ownerId)}</small></span>
                  <span className="wide-only"><strong>{next ? formatDate(next) : 'No next charge'}</strong><small>{item.payWith || 'No payment method'}</small></span>
                  <span className="end"><b>{formatMoney(item.amount, item.currency)}</b><small>{cycleLabel(item)}</small></span>
                </button>
                <span className="monthly wide-only">{money(monthly)} / month</span>
              </li>
            ))}
          </ul>
          <p className="muted total-line">{list.length} {list.length === 1 ? 'expense' : 'expenses'}, {money(list.reduce((s, l) => s + l.monthly, 0))} in an average month</p>
        </>
      ) : <Empty title={items.length ? 'Nothing matches these filters' : 'No expenses yet'}>{items.length > 0 && <button className="link" onClick={() => { setText(''); setStatus('all'); setCategory(''); setPerson('') }}>Clear filters</button>}</Empty>}
    </>
  )
}
