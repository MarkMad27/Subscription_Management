import { useState } from 'react'
import { toCsv, toTable } from '../../shared/import'
import { addDays, addMonths, cycleLabel, monthKey, payeeOf } from '../../shared/schedule'
import { DownloadMenu } from '../components/DownloadMenu'
import { Pie, useUserColors } from '../components/Pie'
import { Empty, Panel, saveFile } from '../components/ui'
import { saveExcel, savePdf, type Section } from '../export'
import { formatDate, formatMoney, useHousehold } from '../household'
import { Bars, shorten, sumBy, type BarRow } from './Dashboard'

/** Numbers as people read them, for formats without cell styles. */
const plain = (value: string | number, kind: string) =>
  typeof value === 'string' ? value : kind === 'share' ? `${(value * 100).toFixed(1)}%` : Math.round(value * 100) / 100

export function Reports() {
  const { today, settings, items, members, rates, scope, chargesBetween, money, personName, say } = useHousehold()
  const { print } = useUserColors()
  const year = today.slice(0, 4)
  const thisMonth = `${monthKey(today)}-01`
  const lastDay = (month: string) => addDays(addMonths(month, 1), -1)
  const lastMonth = addMonths(thisMonth, -1)
  const ranges: Record<string, [string, string, string]> = {
    month: ['This month', thisMonth, lastDay(thisMonth)],
    lastMonth: ['Last month', lastMonth, lastDay(lastMonth)],
    ytd: ['Year to date', `${year}-01-01`, today],
    year: [`${year}, whole year`, `${year}-01-01`, `${year}-12-31`],
    last: [`${Number(year) - 1}, whole year`, `${Number(year) - 1}-01-01`, `${Number(year) - 1}-12-31`],
    past12: ['Last 12 months', addMonths(thisMonth, -12), addDays(thisMonth, -1)],
    next12: ['Next 12 months', thisMonth, addDays(addMonths(thisMonth, 12), -1)],
  }
  const [range, setRange] = useState('year')
  const [custom, setCustom] = useState<[string, string]>([thisMonth, lastDay(thisMonth)])
  const [title, from, to] = range === 'custom' ? ['Chosen dates', ...custom] : ranges[range]
  const valid = from && to && from <= to && from >= '2000' && to <= '2100'
  const list = valid ? chargesBetween(from, to) : []
  const total = list.reduce((s, c) => s + c.home, 0)
  const period = valid ? `${formatDate(from, { dateStyle: 'medium' })} to ${formatDate(to, { dateStyle: 'medium' })}` : ''

  const charts: { title: string; column: string; rows: BarRow[]; pie?: boolean }[] = [
    { title: 'By Payee', column: 'Payee', rows: sumBy(list, payeeOf) },
    { title: 'By Category', column: 'Category', rows: sumBy(list, (i) => i.category) },
    {
      title: 'By Month', column: 'Month',
      rows: [...Map.groupBy(list, (c) => monthKey(c.date))].map(([month, rows]) => ({ label: formatDate(`${month}-01`, { month: 'long', year: 'numeric' }), value: rows.reduce((s, c) => s + c.home, 0) })),
    },
    { title: 'By User', column: 'User', rows: sumBy(list, (i) => personName(i.ownerId)), pie: true },
    { title: 'By Payment method', column: 'Payment method', rows: sumBy(list, (i) => i.payWith || 'Not set') },
    ...(scope === 'all' ? [{ title: 'By Type', column: 'Type', rows: sumBy(list, (i) => i.type) }] : []),
  ]
  const services = [...Map.groupBy(list, (c) => c.item.id).values()].map((rows) => ({ item: rows[0].item, count: rows.length, value: rows.reduce((s, c) => s + c.home, 0) })).sort((a, b) => b.value - a.value)

  const chartSection = ({ title, column, rows, pie }: (typeof charts)[number]): Section => ({
    title, total, columns: [{ label: column, kind: 'text' }, { label: 'Amount', kind: 'money' }, { label: 'Share', kind: 'share' }],
    rows: rows.map((r) => [r.label, r.value, r.value / total]),
    colors: pie ? rows.map((r) => print(r.label)) : undefined,
  })
  const expenseSection: Section = {
    title: 'By Expense', total,
    columns: [{ label: 'Name', kind: 'text' }, { label: 'Type', kind: 'text' }, { label: 'Repeats', kind: 'text' }, { label: 'Charges', kind: 'count' }, { label: 'Price now', kind: 'money' }, { label: 'Currency', kind: 'code' }, { label: 'Total', kind: 'money' }],
    rows: services.map((s) => [s.item.name, s.item.type, cycleLabel(s.item), s.count, s.item.amount, s.item.currency, s.value]),
  }
  const chargeSection: Section = {
    title: 'Charges', total,
    columns: [...['Date', 'Name', 'Paid to', 'Type', 'Category', 'User', 'Paid with'].map((label) => ({ label, kind: 'text' as const })), { label: 'Amount', kind: 'money' }, { label: 'Currency', kind: 'code' }, { label: `In ${settings.currency}`, kind: 'money' }],
    rows: list.map((c) => [c.date, c.item.name, payeeOf(c.item), c.item.type, c.item.category, personName(c.item.ownerId), c.item.payWith, c.amount, c.currency, Math.round(c.home * 100) / 100]),
  }
  const table = toTable(items, members)
  const listSection: Section = { title: 'Expenses', columns: table[0].map((label, i) => ({ label: String(label), kind: i === 1 ? 'money' : 'text' })), rows: table.slice(1) }

  const attempt = async (work: Promise<unknown>) => {
    try { await work } catch (err) { say((err as Error).message || 'The file could not be saved.', true) }
  }
  const info = (name: string) => ({ file: `duekeeper-${name}-${from}-to-${to}`, household: settings.name, period, currency: settings.currency })
  const slug = (text: string) => text.toLowerCase().replaceAll(' ', '-')
  const csv = (section: Section, name: string) => saveFile(`${info(name).file}.csv`, new Blob([toCsv([section.columns.map((c) => c.label), ...section.rows.map((row) => row.map((value, i) => plain(value, section.columns[i].kind)))])], { type: 'text/csv' }))
  const downloads = (section: Section) => {
    const name = slug(section.title)
    return <DownloadMenu label={`Download ${section.title}`} options={[
      ['Excel', () => void attempt(saveExcel([section], info(name)))],
      ['PDF', () => void attempt(savePdf([section], info(name)))],
      ['CSV', () => void attempt(csv(section, name))],
    ]} />
  }
  const charted = charts.map(chartSection)
  const panels = charts.map((chart, i) => <Panel key={chart.title} title={chart.title} aside={downloads(charted[i])}>{chart.pie ? <Pie rows={shorten(chart.rows)} note={title} /> : <Bars rows={chart.rows} note={title} />}</Panel>)

  return (
    <div className="report">
      <div className="filters no-print">
        <select id="report-range" aria-label="Period" value={range} onChange={(e) => setRange(e.target.value)}>{Object.entries(ranges).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}<option value="custom">Choose dates…</option></select>
        {range === 'custom' && <><input type="date" aria-label="From" value={custom[0]} onChange={(e) => setCustom([e.target.value, custom[1]])} /><input type="date" aria-label="To" value={custom[1]} onChange={(e) => setCustom([custom[0], e.target.value])} /></>}
        {list.length > 0 && (
          <span className="push whole-report">
            <span className="muted">Whole report</span>
            <DownloadMenu label="Download the whole report" options={[
              ['Excel', () => void attempt(saveExcel([...charted, expenseSection, chargeSection, listSection], info('report')))],
              ['PDF', () => void attempt(savePdf([...charted, expenseSection], info('report')))],
              ['CSV, every charge', () => void attempt(csv(chargeSection, 'charges'))],
            ]} />
          </span>
        )}
      </div>
      {!valid ? <Empty title="Choose a start date before the end date" /> : !list.length ? <Empty title="No charges in this period" /> : (
        <>
          <header className="report-head"><h2>{title}: {money(total)}</h2><p>{settings.name}, {period}. {list.length} scheduled charges.</p></header>
          <div className="grid">
            {panels.slice(0, 3)}
            <div className="panel-stack">{panels.slice(3)}</div>
          </div>
          <Panel title="By Expense" aside={downloads(expenseSection)}>
            <p className="chart-readout"><strong>{money(total)}</strong> {title}</p>
            <div className="scroll"><table>
              <thead><tr><th>Name</th><th>Repeats</th><th className="num">Charges</th><th className="num">Price now</th><th className="num">Total</th></tr></thead>
              <tbody>{services.map((s) => <tr key={s.item.id}><td>{s.item.name}</td><td>{cycleLabel(s.item)}</td><td className="num">{s.count}</td><td className="num">{formatMoney(s.item.amount, s.item.currency)}</td><td className="num">{money(s.value)}</td></tr>)}</tbody>
            </table></div>
          </Panel>
          <p className="muted">Totals come from your billing schedules, not from bank records.{items.some((i) => i.currency !== settings.currency) && (rates.live ? ` Converted with reference rates from ${formatDate(rates.date, { dateStyle: 'medium' })}.` : ' Converted with built-in approximate rates, because current ones are not available.')}</p>
        </>
      )}
    </div>
  )
}
