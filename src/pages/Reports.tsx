import { useState } from 'react'
import { FileSpreadsheet, FileText, Printer } from 'lucide-react'
import { toCsv, toTable } from '../../shared/import'
import { addDays, addMonths, cycleLabel, monthKey } from '../../shared/schedule'
import { Empty, Panel, download } from '../components/ui'
import { formatDate, formatMoney, useHousehold } from '../household'
import { Bars } from './Dashboard'

export function Reports() {
  const { today, settings, items, members, rates, chargesBetween, money, personName, say } = useHousehold()
  const year = today.slice(0, 4)
  const thisMonth = `${monthKey(today)}-01`
  const ranges: Record<string, [string, string, string]> = {
    year: [`${year}, whole year`, `${year}-01-01`, `${year}-12-31`],
    last: [`${Number(year) - 1}, whole year`, `${Number(year) - 1}-01-01`, `${Number(year) - 1}-12-31`],
    past12: ['Last 12 months', addMonths(thisMonth, -12), addDays(thisMonth, -1)],
    next12: ['Next 12 months', thisMonth, addDays(addMonths(thisMonth, 12), -1)],
  }
  const [range, setRange] = useState('next12')
  const [custom, setCustom] = useState<[string, string]>([thisMonth, addDays(addMonths(thisMonth, 1), -1)])
  const [title, from, to] = range === 'custom' ? ['Chosen dates', ...custom] : ranges[range]
  const valid = from && to && from <= to && from >= '2000' && to <= '2100'
  const list = valid ? chargesBetween(from, to) : []
  const total = list.reduce((s, c) => s + c.home, 0)
  const sum = (key: (c: (typeof list)[number]) => string) => [...Map.groupBy(list, key)].map(([label, rows]) => ({ label, value: rows.reduce((s, c) => s + c.home, 0), count: rows.length }))
  const months = sum((c) => monthKey(c.date))
  const categories = sum((c) => c.item.category).sort((a, b) => b.value - a.value)
  const people = sum((c) => personName(c.item.ownerId)).sort((a, b) => b.value - a.value)
  const payments = sum((c) => c.item.payWith || 'Not set').sort((a, b) => b.value - a.value)
  const services = [...Map.groupBy(list, (c) => c.item.id).values()].map((rows) => ({ item: rows[0].item, count: rows.length, value: rows.reduce((s, c) => s + c.home, 0) })).sort((a, b) => b.value - a.value)
  const period = valid ? `${formatDate(from, { dateStyle: 'medium' })} to ${formatDate(to, { dateStyle: 'medium' })}` : ''
  const file = `duebook-${from}-to-${to}`
  const round = (n: number) => Math.round(n * 100) / 100

  const chargeTable = () => [
    ['Date', 'Name', 'Category', 'For', 'Paid with', 'Amount', 'Currency', `Amount in ${settings.currency}`],
    ...list.map((c) => [c.date, c.item.name, c.item.category, personName(c.item.ownerId), c.item.payWith, c.amount, c.currency, round(c.home)]),
  ]

  async function excel() {
    try {
      const { default: writeExcel } = await import('write-excel-file/browser')
      const sheet = (name: string, table: (string | number)[][], widths: number[]) => ({
        sheet: name, columns: widths.map((width) => ({ width })),
        data: table.map((row, i) => row.map((value) => (i === 0 ? { value: String(value), fontWeight: 'bold' as const } : { value }))),
      })
      const summary = [
        [settings.name, period], ['Total', round(total)], ['Currency', settings.currency], ['', ''],
        ['By category', ''], ...categories.map((c) => [c.label, round(c.value)]), ['', ''],
        ['By month', ''], ...months.map((m) => [m.label, round(m.value)]), ['', ''],
        ['By person', ''], ...people.map((p) => [p.label, round(p.value)]), ['', ''],
        ['By payment method', ''], ...payments.map((p) => [p.label, round(p.value)]),
      ]
      download(`${file}.xlsx`, await writeExcel([
        sheet('Summary', summary, [28, 28]), sheet('Charges', chargeTable(), [12, 26, 18, 14, 18, 12, 10, 16]),
        sheet('Expenses', toTable(items, members), [26, 12, 10, 16, 14, 18, 18, 14, 12, 14, 18, 12, 20, 28, 30]),
      ]).toBlob())
    } catch {
      say('The Excel file could not be made. Try CSV instead.', true)
    }
  }

  return (
    <div className="report">
      <div className="filters no-print">
        <select id="report-range" aria-label="Period" value={range} onChange={(e) => setRange(e.target.value)}>{Object.entries(ranges).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}<option value="custom">Choose dates…</option></select>
        {range === 'custom' && <><input type="date" aria-label="From" value={custom[0]} onChange={(e) => setCustom([e.target.value, custom[1]])} /><input type="date" aria-label="To" value={custom[1]} onChange={(e) => setCustom([custom[0], e.target.value])} /></>}
        {__PREVIEW__ ? <span className="muted">Excel, CSV and PDF export work in the real app, not in this preview.</span> : (
          <span className="push row">
            <button className="button" onClick={() => void excel()}><FileSpreadsheet size={18} />Excel</button>
            <button className="button" onClick={() => download(`${file}.csv`, toCsv(chargeTable()), 'text/csv')}><FileText size={18} />CSV</button>
            <button className="button" onClick={() => print()}><Printer size={18} />Print or PDF</button>
          </span>
        )}
      </div>
      {!valid ? <Empty title="Choose a start date before the end date" /> : !list.length ? <Empty title="No charges in this period" /> : (
        <>
          <header className="report-head"><h2>{title}: {money(total)}</h2><p>{settings.name}, {period}. {list.length} scheduled charges.</p></header>
          <div className="grid">
            <Panel title="By category"><Bars rows={categories} /></Panel>
            <Panel title="By month"><Bars rows={months.map((m) => ({ ...m, label: formatDate(`${m.label}-01`, { month: 'long', year: 'numeric' }) }))} /></Panel>
            <Panel title="By person"><Bars rows={people} /></Panel>
            <Panel title="By payment method"><Bars rows={payments} /></Panel>
          </div>
          <Panel title="By expense">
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
