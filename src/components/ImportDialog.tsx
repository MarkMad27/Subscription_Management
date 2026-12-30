import { useMemo, useState } from 'react'
import { FileSpreadsheet } from 'lucide-react'
import { BLOCKED_MESSAGE } from '../../shared/blocked'
import { cycleLabel } from '../../shared/schedule'
import { FIELDS, guessDateOrder, guessMapping, parseCurrency, readRows, toCsv, toTable, type Cell, type DateOrder, type Field as ImportField, type Mapping } from '../../shared/import'
import { createItem } from '../../shared/schedule'
import { ItemInput } from '../../shared/types'
import { formatDate, formatMoney, useHousehold } from '../household'
import { Dialog, Field, saveFile } from './ui'

const MAX_ROWS = 500

async function readFile(file: File): Promise<Cell[][]> {
  if (/\.xlsx$/i.test(file.name)) {
    const { default: readExcel } = await import('read-excel-file/universal-single-thread')
    const sheets = await readExcel(file)
    return (sheets.find((s) => guessMapping((s.data[0] ?? []) as Cell[]).name !== undefined) ?? sheets[0])?.data as Cell[][] ?? []
  }
  if (/\.xls$/i.test(file.name)) throw new Error('This is an older Excel format. Open it in Excel, save it as .xlsx or .csv, and try again.')
  const { default: Papa } = await import('papaparse')
  return Papa.parse<string[]>((await file.text()).replace(/^\uFEFF/, ''), { skipEmptyLines: 'greedy' }).data
}

export function ImportDialog({ onClose }: { onClose(): void }) {
  const { backend, run, settings, today, members, allItems: items } = useHousehold()
  const [table, setTable] = useState<Cell[][]>()
  const [mapping, setMapping] = useState<Mapping>({})
  const [order, setOrder] = useState<DateOrder>('mdy')
  const [skipped, setSkipped] = useState<Set<number>>(new Set())
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)

  const rows = useMemo(() => (table ? readRows(table.slice(1), mapping, { order, currency: settings.currency, today, members, existing: items }) : []), [table, mapping, order, items])
  const blocked = rows.filter((r) => r.blocked)
  const chosen = rows.filter((r) => r.input && !skipped.has(r.line))

  function refreshSkipped(data: Cell[][], map: Mapping, dateOrder: DateOrder) {
    const read = readRows(data.slice(1), map, { order: dateOrder, currency: settings.currency, today, members, existing: items })
    setSkipped(new Set(read.filter((r) => r.duplicate).map((r) => r.line)))
  }

  async function choose(file?: File) {
    if (!file) return
    setProblem('')
    try {
      if (file.size > 5_000_000) throw new Error('This file is over 5 MB. Split it into smaller ones.')
      const data = await readFile(file)
      if (data.length < 2) throw new Error('We need a row of column headings and at least one row below it.')
      if (data.length > MAX_ROWS + 1) throw new Error(`You can import up to ${MAX_ROWS} rows at a time.`)
      const map = guessMapping(data[0])
      const localeOrder: DateOrder = new Intl.DateTimeFormat(undefined).formatToParts().findIndex((p) => p.type === 'day') < new Intl.DateTimeFormat(undefined).formatToParts().findIndex((p) => p.type === 'month') ? 'dmy' : 'mdy'
      const dates = map.firstDate === undefined ? [] : data.slice(1).map((r) => r[map.firstDate!])
      const dateOrder = guessDateOrder(dates, localeOrder)
      setMapping(map)
      setOrder(dateOrder)
      refreshSkipped(data, map, dateOrder)
      setTable(data)
    } catch (err) {
      setProblem((err as Error).message || 'We could not read this file.')
    }
  }

  function template() {
    const example = createItem(ItemInput.parse({
      name: 'Netflix', amount: 15.49, currency: settings.currency, unit: 'month', every: 1, firstDate: today, category: 'Streaming', payWith: 'Visa 4411',
    }), 'example', today)
    void saveFile('duekeeper-template.csv', new Blob([toCsv(toTable([example], []))], { type: 'text/csv' })).catch(() => setProblem('The template could not be saved here.'))
  }

  const setColumn = (field: ImportField, value: string) => {
    const next = { ...mapping, [field]: value === '' ? undefined : Number(value) }
    setMapping(next)
    if (table) refreshSkipped(table, next, order)
  }

  return (
    <Dialog title="Import from Excel or CSV" onClose={onClose} wide>
      {!table ? (
        <div className="dialog-body">
          <label className="drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void choose(e.dataTransfer.files[0]) }}>
            <FileSpreadsheet size={32} aria-hidden="true" />
            <strong>Choose a file or drop it here</strong>
            <span>.xlsx or .csv, up to {MAX_ROWS} rows. The first row should hold the column headings.</span>
            <input id="import-file" type="file" accept=".xlsx,.xls,.csv,.tsv,.txt,text/csv" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = '' }} />
          </label>
          {problem && <p className="form-problem" role="alert">{problem}</p>}
          <p className="muted">Your file is read on this device. You check every row before anything is saved. No file yet? <button type="button" className="link" onClick={template}>Download a template</button></p>
        </div>
      ) : (
        <>
          <div className="dialog-body">
            <details open={mapping.name === undefined || mapping.amount === undefined}>
              <summary>Match your columns</summary>
              <div className="form-grid thirds">
                {(Object.keys(FIELDS) as ImportField[]).map((field) => (
                  <Field key={field} label={FIELDS[field].label}>
                    <select value={mapping[field] ?? ''} onChange={(e) => setColumn(field, e.target.value)}>
                      <option value="">Not in my file</option>
                      {table[0].map((heading, i) => <option key={i} value={i}>{String(heading ?? '') || `Column ${i + 1}`}</option>)}
                    </select>
                  </Field>
                ))}
                <Field label="Dates are written">
                  <select value={order} onChange={(e) => { const next = e.target.value as DateOrder; setOrder(next); refreshSkipped(table, mapping, next) }}>
                    <option value="dmy">Day first (31/12/2026)</option><option value="mdy">Month first (12/31/2026)</option>
                  </select>
                </Field>
              </div>
            </details>
            {mapping.cycle === undefined && <p className="note">Your file has no billing cycle column, so everything is treated as monthly.</p>}
            {mapping.firstDate === undefined && <p className="note">Your file has no charge date column, so everything is set to start today.</p>}
            {mapping.currency === undefined && !rows.some((r) => r.input && parseCurrency(r.input.currency) !== settings.currency) && <p className="note">Amounts are treated as {settings.currency}.</p>}
            {blocked.length > 0 && <p className="note">{blocked.length} {blocked.length === 1 ? 'row is' : 'rows are'} skipped: {blocked.map((r) => r.label).join(', ')}. {BLOCKED_MESSAGE}</p>}
            <div className="scroll">
              <table className="import-table">
                <thead><tr><th>Add</th><th>Name</th><th className="num">Amount</th><th>Repeats</th><th>Charge date</th><th>Category</th><th>Type</th></tr></thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.line} className={row.problem ? 'bad' : ''}>
                      <td><input type="checkbox" aria-label={`Add ${row.label}`} disabled={!row.input} checked={Boolean(row.input) && !skipped.has(row.line)} onChange={() => setSkipped((s) => { const next = new Set(s); if (!next.delete(row.line)) next.add(row.line); return next })} /></td>
                      <td>{row.label}{row.duplicate && <small className="tag">Already added</small>}</td>
                      {row.input ? (
                        <><td className="num">{formatMoney(row.input.amount, row.input.currency)}</td><td>{cycleLabel(row.input)}</td><td>{formatDate(row.input.firstDate, { dateStyle: 'medium' })}</td><td>{row.input.category}</td><td>{row.input.type}</td></>
                      ) : <td colSpan={5}>{row.problem}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <footer className="dialog-foot">
            <button type="button" className="button push-left" onClick={() => setTable(undefined)}>Choose another file</button>
            <button type="button" className="button primary" disabled={!chosen.length || busy} onClick={async () => {
              setBusy(true)
              const ok = await run(() => backend.importItems(chosen.map((r) => r.input!)), `${chosen.length} ${chosen.length === 1 ? 'expense' : 'expenses'} imported${blocked.length ? `, ${blocked.length} skipped` : ''}`)
              setBusy(false)
              if (ok) onClose()
            }}>Import {chosen.length}</button>
          </footer>
        </>
      )}
    </Dialog>
  )
}
