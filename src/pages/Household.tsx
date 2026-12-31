import { useEffect, useState, type FormEvent } from 'react'
import { Bell, Smartphone } from 'lucide-react'
import { APP_NAME, CURRENCIES, HouseholdSettings, type Member, type Role } from '../../shared/types'
import { call } from '../backend'
import { SendButtons } from '../components/SendButtons'
import { Confirm, Dialog, Field, Panel, Tile } from '../components/ui'
import { useHousehold } from '../household'
import { currentPush, isInstalled, isIos, pushSupported, signOut, turnOffPush, turnOnPush } from '../push'

const ROLES: Record<Role, string> = { owner: 'Owner: manages people and settings', editor: 'Editor: adds and changes expenses', viewer: 'Viewer: can look, not change' }

export function HouseholdPage({ onAccountChange, onSignedOut, onRecoveryCode }: { onAccountChange(selectId?: string): void; onSignedOut(): void; onRecoveryCode(code: string): void }) {
  const h = useHousehold()
  return (
    <div className="grid settings">
      <People onLeft={() => onAccountChange()} />
      <SettingsForm key={JSON.stringify(h.settings)} />
      <Phone />
      <NewHousehold onCreated={onAccountChange} />
      {!h.backend.demo && <Account onAccountChange={onAccountChange} onSignedOut={onSignedOut} onRecoveryCode={onRecoveryCode} />}
    </div>
  )
}

function People({ onLeft }: { onLeft(): void }) {
  const { members, me, role, backend, run, settings, say } = useHousehold()
  const owner = role === 'owner'
  const [inviteRole, setInviteRole] = useState<Role>('editor')
  const [link, setLink] = useState('')
  const [removing, setRemoving] = useState<Member>()

  async function invite() {
    await run(async () => {
      const { token } = await backend.invite(inviteRole)
      setLink(`${location.origin}/#join-${token}`)
    })
  }
  return (
    <Panel title={`People in ${settings.name}`} className="span-2">
      <ul className="people">
        {members.map((m) => (
          <li key={m.id}>
            <Tile name={m.name} />
            <span className="grow"><strong>{m.name}{m.id === me.id && ' (you)'}</strong><small>{m.email}</small></span>
            {owner ? (
              <select aria-label={`Access for ${m.name}`} value={m.role} onChange={(e) => void run(() => backend.setRole(m.id, e.target.value as Role), 'Access changed')}>{Object.keys(ROLES).map((r) => <option key={r} value={r}>{r[0].toUpperCase() + r.slice(1)}</option>)}</select>
            ) : <span className="muted">{m.role[0].toUpperCase() + m.role.slice(1)}</span>}
            {(owner || m.id === me.id) && members.length > 1 && <button className="button small quiet" onClick={() => setRemoving(m)}>{m.id === me.id ? 'Leave' : 'Remove'}</button>}
          </li>
        ))}
      </ul>
      {owner && (
        <div className="invite">
          <h3>Invite someone</h3>
          <div className="row">
            <select id="invite-role" aria-label="Access for the new person" value={inviteRole} onChange={(e) => { setInviteRole(e.target.value as Role); setLink('') }}>{Object.entries(ROLES).map(([r, label]) => <option key={r} value={r}>{label}</option>)}</select>
            <button className="button primary" onClick={() => void invite()}>Create invitation</button>
          </div>
          {link && (backend.demo ? <p className="note">In your own household you get a private link here, with buttons to send it by email, WhatsApp or text message.</p> : (
            <>
              <SendButtons link={link} title={`Join ${settings.name} on ${APP_NAME}`}
                text={`I'm inviting you to join "${settings.name}" on ${APP_NAME}, where we keep track of our active subscriptions, free trials and renewals all in one private place. It shows what we pay, when it's due, and what we could cut for better and smarter planning. Use this link within 7 days to join. It works once:`} />
              <div className="copy-row"><input id="invite-link" readOnly value={link} aria-label="Invitation link" onFocus={(e) => e.target.select()} /><button className="button" onClick={() => navigator.clipboard.writeText(link).then(() => say('Link copied'), () => say('Select the link and copy it by hand', true))}>Copy</button></div>
              <p className="note">Send it to one person. It works once, for 7 days, and they sign in with their own password.</p>
            </>
          ))}
        </div>
      )}
      {removing && <Confirm title={removing.id === me.id ? `Leave ${settings.name}?` : `Remove ${removing.name}?`} action={removing.id === me.id ? 'Leave' : 'Remove'} onClose={() => setRemoving(undefined)} onConfirm={() => {
        void (async () => {
          const leaving = removing.id === me.id
          try {
            await backend.removeMember(removing.id)
            if (leaving) onLeft()
            else say(`${removing.name} was removed`)
          } catch (err) { say((err as Error).message, true) }
        })()
      }}><p>{removing.id === me.id ? 'You lose access right away.' : 'They lose access right away.'} Expenses stay and become shared.</p></Confirm>}
    </Panel>
  )
}

function SettingsForm() {
  const { settings, role, backend, run, say } = useHousehold()
  const [form, setForm] = useState(settings)
  const [budget, setBudget] = useState(settings.monthlyBudget ? String(settings.monthlyBudget) : '')
  const zones = Intl.supportedValuesOf('timeZone')
  if (!zones.includes(form.timezone)) zones.unshift(form.timezone)
  const locked = role !== 'owner'
  function save(event: FormEvent) {
    event.preventDefault()
    const parsed = HouseholdSettings.safeParse({ ...form, monthlyBudget: Number(budget || 0) })
    if (!parsed.success) { say(parsed.error.issues[0].message, true); return }
    void run(() => backend.saveSettings(parsed.data), 'Settings saved')
  }
  return (
    <Panel title="Household settings">
      <form onSubmit={save}>
        <fieldset disabled={locked} className="form-stack">
          <Field label="Name"><input id="set-name" value={form.name} maxLength={60} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Totals are shown in"><select id="set-currency" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value as HouseholdSettings['currency'] })}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Monthly budget" hint="Leave empty for none"><input id="set-budget" type="number" min="0" step="any" inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} /></Field>
          <Field label="Time zone" hint="Reminders arrive after 9 in the morning here"><select id="set-zone" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })}>{zones.map((z) => <option key={z}>{z}</option>)}</select></Field>
          {locked ? <p className="muted">Only an owner can change these.</p> : <button className="button primary">Save settings</button>}
        </fieldset>
      </form>
    </Panel>
  )
}

function Phone() {
  const { backend, say } = useHousehold()
  const [on, setOn] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (!backend.demo) void currentPush().then((s) => setOn(Boolean(s))) }, [backend])
  async function toggle() {
    setBusy(true)
    try {
      if (on) await turnOffPush()
      else await turnOnPush()
      setOn(!on)
      say(on ? 'Notifications are off on this device' : 'Notifications are on for this device')
    } catch (err) { say((err as Error).message, true) }
    setBusy(false)
  }
  return (
    <Panel title="On your phone">
      <div className="prose">
        <p className="with-icon"><Smartphone size={20} aria-hidden="true" /><span>{isInstalled() ? 'You are using the installed app.' : isIos() ? 'In Safari, tap Share, then “Add to Home Screen”.' : 'On Android, open the Chrome menu and choose “Add to Home screen”. On iPhone, use Share in Safari, then “Add to Home Screen”.'}</span></p>
        <p className="with-icon"><Bell size={20} aria-hidden="true" /><span>Get a notification before each renewal, using the reminder days you set on it.</span></p>
        {backend.demo ? <p className="note">Notifications work once you have your own account.</p>
          : pushSupported() ? <button className={on ? 'button' : 'button primary'} disabled={busy} onClick={() => void toggle()}>{on ? 'Turn off on this device' : 'Turn on notifications'}</button>
            : <p className="note">{isIos() && !isInstalled() ? 'On iPhone, add the app to your Home Screen first, then open it from there to turn on notifications.' : 'This browser does not support notifications.'}</p>}
      </div>
    </Panel>
  )
}

function NewHousehold({ onCreated }: { onCreated(id: string): void }) {
  const { backend, settings, say, role, id } = useHousehold()
  const [name, setName] = useState('')
  const [deleting, setDeleting] = useState(false)
  if (backend.demo) return null
  return (
    <Panel title="Separate households">
      <form className="form-stack" onSubmit={async (e) => {
        e.preventDefault()
        try {
          const created = await call<{ id: string }>('POST', '/households', { name, currency: settings.currency, timezone: settings.timezone })
          onCreated(created.id)
        } catch (err) { say((err as Error).message, true) }
      }}>
        <p className="muted">Keep personal expenses apart from shared ones. Each household has its own encryption key and its own people.</p>
        <Field label="New household"><input id="new-household" value={name} maxLength={60} placeholder="Personal" onChange={(e) => setName(e.target.value)} /></Field>
        <button className="button" disabled={!name.trim()}>Create household</button>
        {role === 'owner' && <button type="button" className="button quiet" onClick={() => setDeleting(true)}>Delete {settings.name}</button>}
      </form>
      {deleting && <Confirm title={`Delete ${settings.name}?`} action="Delete household" onClose={() => setDeleting(false)} onConfirm={() => {
        void call('DELETE', `/households/${id}`).then(() => onCreated(''), (err: Error) => say(err.message, true))
      }}><p>All of its expenses and history are deleted for everyone in it. This cannot be undone. Export a report first if you want a copy.</p></Confirm>}
    </Panel>
  )
}

function Account({ onAccountChange, onSignedOut, onRecoveryCode }: { onAccountChange(): void; onSignedOut(): void; onRecoveryCode(code: string): void }) {
  const { me, say } = useHousehold()
  const [name, setName] = useState(me.name)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [password, setPassword] = useState('')
  const attempt = async (work: () => Promise<void>) => { try { await work() } catch (err) { say((err as Error).message, true) } }
  return (
    <Panel title="Your account" className="span-2">
      <div className="two-forms">
        <form className="form-stack" onSubmit={(e) => { e.preventDefault(); void attempt(async () => { await call('PATCH', '/me', { name }); onAccountChange(); say('Name saved') }) }}>
          <Field label="Your name"><input id="me-name" value={name} maxLength={60} autoComplete="name" onChange={(e) => setName(e.target.value)} /></Field>
          <p className="muted">Signed in as {me.email}</p>
          <button className="button">Save name</button>
          <button type="button" className="button" onClick={() => void attempt(async () => { await signOut(); onSignedOut() })}>Sign out</button>
        </form>
        <form className="form-stack" onSubmit={(e) => { e.preventDefault(); void attempt(async () => {
          const { recoveryCode } = await call<{ recoveryCode: string }>('POST', '/me/password', { current, password: next })
          setCurrent(''); setNext(''); onRecoveryCode(recoveryCode)
        }) }}>
          <input type="text" autoComplete="username" value={me.email} readOnly hidden />
          <Field label="Current password"><input id="pw-current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>
          <Field label="New password" hint="At least 10 characters. Other devices are signed out."><input id="pw-new" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
          <button className="button" disabled={!current || !next}>Change password</button>
          <button type="button" className="button quiet" onClick={() => setDeleting(true)}>Delete my account</button>
        </form>
      </div>
      {deleting && (
        <Dialog title="Delete your account?" onClose={() => setDeleting(false)}>
          <form onSubmit={(e) => { e.preventDefault(); void attempt(async () => { await call('DELETE', '/me', { password }); onSignedOut() }) }}>
            <div className="dialog-body"><p>Households where you are the only person are deleted too. This cannot be undone.</p>
              <Field label="Your password"><input id="delete-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field></div>
            <footer className="dialog-foot"><button type="button" className="button" onClick={() => setDeleting(false)}>Keep</button><button className="button danger" disabled={!password}>Delete account</button></footer>
          </form>
        </Dialog>
      )}
    </Panel>
  )
}
