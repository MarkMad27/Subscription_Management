import { useState, type FormEvent } from 'react'
import { CalendarPlus, Trash2 } from 'lucide-react'
import { BLOCKED_MESSAGE, EXTRA_CATEGORIES, isBlocked } from '../../shared/blocked'
import { CURRENCIES, ItemInput, OFFERED_CATEGORIES, REMINDER_DAYS, TYPES, usualType, type Item, type Unit } from '../../shared/types'
import { CATALOG } from '../catalog'
import { useHousehold } from '../household'
import { AddReminder } from './AddReminder'
import { Check, Confirm, Dialog, Field, Tile } from './ui'

const CYCLES: [string, Unit, number][] = [
  ['Weekly', 'week', 1], ['Every 2 weeks', 'week', 2], ['Monthly', 'month', 1], ['Quarterly', 'month', 3], ['Every 6 months', 'month', 6], ['Yearly', 'year', 1],
]
const reminderLabel = (d: number) => (d === 0 ? 'Same day' : d === 1 ? '1 day' : `${d} days`)

export function ItemForm({ item, onClose }: { item?: Item; onClose(): void }) {
  const { backend, run, members, settings, today, scope } = useHousehold()
  const [form, setForm] = useState<ItemInput>(() => item ?? ItemInput.parse({
    name: 'x', amount: 0, currency: settings.currency, unit: 'month', every: 1, firstDate: today, category: 'Other',
  }))
  const [name, setName] = useState(item?.name ?? '')
  const [amount, setAmount] = useState(item ? String(item.amount) : '')
  const [custom, setCustom] = useState(item ? !CYCLES.some(([, u, n]) => u === item.unit && n === item.every) : false)
  const [every, setEvery] = useState(String(item?.every ?? 1))
  const [correction, setCorrection] = useState(false)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [reminding, setReminding] = useState(false)
  const set = (patch: Partial<ItemInput>) => setForm((f) => ({ ...f, ...patch }))

  const typed = name.trim().toLowerCase()
  const matches = typed && !item ? CATALOG.filter(([n]) => n.toLowerCase().includes(typed) && n.toLowerCase() !== typed).slice(0, 4) : []
  const priceChanged = item && (Number(amount) !== item.amount || form.currency !== item.currency)

  async function save(event: FormEvent) {
    event.preventDefault()
    const parsed = ItemInput.safeParse({ ...form, name, amount: amount === '' ? undefined : Number(amount), every: Number(every) })
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      setProblem(issue.path[0] === 'amount' && amount === '' ? 'Enter how much it costs' : issue.message)
      return
    }
    if (parsed.data.endsOn && parsed.data.endsOn < parsed.data.firstDate) { setProblem('The end date is before the first charge'); return }
    if (isBlocked(parsed.data) && !(item && isBlocked(item))) { setProblem(BLOCKED_MESSAGE); return }
    setProblem('')
    setBusy(true)
    const ok = await run(() => (item ? backend.updateItem(item, parsed.data, correction) : backend.addItem(parsed.data)), (item ? 'Changes saved' : `${parsed.data.name} added`)
      + (scope !== 'all' && parsed.data.type !== scope ? `. You find it under ${parsed.data.type}.` : ''))
    setBusy(false)
    if (ok) onClose()
  }

  return (
    <Dialog title={item ? `Edit ${item.name}` : 'Add an expense'} onClose={onClose}>
      <form onSubmit={save} noValidate className="dialog-form">
        <div className="dialog-body form-grid">
          <Field label="Name" className="full">
            <input id="item-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus={!item} autoComplete="off" maxLength={100} placeholder="Netflix, Spotify, gym…" />
          </Field>
          {matches.length > 0 && (
            <div className="suggestions full">
              {matches.map(([n, category, site]) => (
                <button type="button" key={n} className="chip" onClick={() => { setName(n); set({ category, type: usualType(category), url: site && `https://${site}` }) }}><Tile name={n} small />{n}</button>
              ))}
            </div>
          )}
          <Field label="Amount">
            <input id="item-amount" type="number" inputMode="decimal" step="any" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
          </Field>
          <Field label="Currency">
            <select id="item-currency" value={form.currency} onChange={(e) => set({ currency: e.target.value as ItemInput['currency'] })}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
          </Field>
          {priceChanged && (
            <div className="full"><Check label="The old price was a typing mistake" hint="Leave this off for a real price change, so past months keep the old price." checked={correction} onChange={setCorrection} /></div>
          )}
          <Field label="Repeats">
            <select id="item-cycle" value={custom ? 'custom' : `${form.unit}-${every}`} onChange={(e) => {
              if (e.target.value === 'custom') { setCustom(true); return }
              const [unit, n] = e.target.value.split('-')
              setCustom(false)
              setEvery(n)
              set({ unit: unit as Unit })
            }}>
              {CYCLES.map(([label, unit, n]) => <option key={label} value={`${unit}-${n}`}>{label}</option>)}
              <option value="custom">Something else…</option>
            </select>
          </Field>
          <Field label={form.trial ? 'First charge after the trial' : 'A charge date'} hint={form.trial ? undefined : 'The first one, if you know it'}>
            <input id="item-date" type="date" value={form.firstDate} onChange={(e) => set({ firstDate: e.target.value })} />
          </Field>
          {custom && (
            <div className="full inline-fields">
              <Field label="Every"><input id="item-every" type="number" min="1" max="366" value={every} onChange={(e) => setEvery(e.target.value)} /></Field>
              <Field label="Unit"><select id="item-unit" value={form.unit} onChange={(e) => set({ unit: e.target.value as Unit })}>{['day', 'week', 'month', 'year'].map((u) => <option key={u} value={u}>{u}s</option>)}</select></Field>
            </div>
          )}
          <Field label="Type">
            <select id="item-type" value={form.type} onChange={(e) => set({ type: e.target.value as ItemInput['type'] })}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          </Field>
          <Field label="Category">
            <select id="item-category" value={form.category} onChange={(e) => set({ category: e.target.value as ItemInput['category'], type: usualType(e.target.value) })}>
              {TYPES.map((t) => <optgroup key={t} label={t}>{[...new Set([...OFFERED_CATEGORIES, ...EXTRA_CATEGORIES, form.category])].filter((c) => usualType(c) === t).map((c) => <option key={c}>{c}</option>)}</optgroup>)}
            </select>
          </Field>
          <Field label="For">
            <select id="item-owner" value={form.ownerId} onChange={(e) => set({ ownerId: e.target.value })}>
              <option value="">Everyone</option>
              {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </Field>
          <Field label="Paid to"><input id="item-payee" value={form.payee} maxLength={60} onChange={(e) => set({ payee: e.target.value })} placeholder={name.trim() || 'Same as the name'} /></Field>
          <Field label="Paid with"><input id="item-pay" value={form.payWith} maxLength={60} onChange={(e) => set({ payWith: e.target.value })} placeholder="Visa 4411" /></Field>
          <Field label="Status">
            <select id="item-status" value={form.status} onChange={(e) => set({ status: e.target.value as ItemInput['status'] })}>
              <option value="active">Active</option><option value="paused">Paused</option><option value="cancelled">Cancelled</option>
            </select>
          </Field>
          <fieldset className="full">
            <legend>Remind me before</legend>
            <div className="chips">
              {REMINDER_DAYS.map((d) => (
                <label key={d} className="chip toggle">
                  <input type="checkbox" checked={form.remindDays.includes(d)} onChange={(e) => set({ remindDays: e.target.checked ? [...form.remindDays, d].sort((a, b) => a - b) : form.remindDays.filter((x) => x !== d) })} />
                  {reminderLabel(d)}
                </label>
              ))}
            </div>
            {item && item.status === 'active' && <button type="button" className="button small add-reminder" onClick={() => setReminding(true)}><CalendarPlus size={16} />Add to my phone's calendar</button>}
          </fieldset>
          <div className="full check-group">
            <Check label="Paid automatically" hint="Turn off for bills you pay yourself. They stay on your list until you mark them paid." checked={form.autoPay} onChange={(autoPay) => set({ autoPay })} />
            <Check label="Free trial until the first charge" hint="Adds reminders 1 and 3 days before, so you can cancel in time." checked={form.trial} onChange={(trial) => set({ trial, remindDays: trial ? [...new Set([1, 3, ...form.remindDays] as ItemInput['remindDays'])].sort((a, b) => a - b) : form.remindDays })} />
          </div>
          <details className="full" open={Boolean(item && (item.url || item.notes || item.endsOn))}>
            <summary>End date, website and notes</summary>
            <div className="form-grid">
              <Field label="Ends on"><input id="item-ends" type="date" value={form.endsOn} onChange={(e) => set({ endsOn: e.target.value })} /></Field>
              <Field label="Website"><input id="item-url" type="url" value={form.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://" /></Field>
              <Field label="Notes" className="full"><textarea id="item-notes" rows={3} maxLength={1000} value={form.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
            </div>
          </details>
        </div>
        {problem && <p className="form-problem" role="alert">{problem}</p>}
        <footer className="dialog-foot">
          {item && <button type="button" className="button quiet push-left" onClick={() => setDeleting(true)}><Trash2 size={18} />Delete</button>}
          <button type="button" className="button" onClick={onClose}>Cancel</button>
          <button className="button primary" disabled={busy}>{item ? 'Save changes' : 'Add expense'}</button>
        </footer>
      </form>
      {reminding && item && <AddReminder item={item} onClose={() => setReminding(false)} />}
      {deleting && item && (
        <Confirm title={`Delete ${item.name}?`} action="Delete" onClose={() => setDeleting(false)} onConfirm={async () => {
          if (await run(() => backend.deleteItem(item.id), `${item.name} deleted`)) onClose()
        }}>
          <p>This also removes it from past months in your charts and reports. To keep that history, set its status to Cancelled instead.</p>
        </Confirm>
      )}
    </Dialog>
  )
}
