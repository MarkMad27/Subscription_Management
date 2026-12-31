import { useCallback, useEffect, useMemo, useState } from 'react'
import { BarChart3, CalendarDays, Home, LayoutDashboard, ListChecks, Plus, RefreshCw } from 'lucide-react'
import { APP_NAME, TYPES, type Item, type Me } from '../shared/types'
import { ApiError, call, loadMe, serverBackend } from './backend'
import { demoBackend, demoMe } from './demo'
import { AccountMenu } from './components/AccountMenu'
import { Dialog, download } from './components/ui'
import { ImportDialog } from './components/ImportDialog'
import { ItemForm } from './components/ItemForm'
import { TellFriend } from './components/TellFriend'
import { Tour, tourSeen } from './components/Tour'
import { HouseholdProvider, useHousehold, type Scope } from './household'
import { Calendar } from './pages/Calendar'
import { Dashboard, PeriodPicker } from './pages/Dashboard'
import { Expenses } from './pages/Expenses'
import { HouseholdPage } from './pages/Household'
import { Renewals } from './pages/Renewals'
import { Reports } from './pages/Reports'
import { Welcome, type Mode } from './pages/Welcome'

const PAGES = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }, { id: 'expenses', label: 'Expenses', icon: ListChecks },
  { id: 'renewals', label: 'Renewals', icon: RefreshCw }, { id: 'calendar', label: 'Calendar', icon: CalendarDays },
  { id: 'reports', label: 'Reports', icon: BarChart3 }, { id: 'household', label: 'Household', icon: Home },
] as const

function useHash() {
  const [hash, setHash] = useState(location.hash.slice(1))
  useEffect(() => {
    const update = () => setHash(location.hash.slice(1))
    addEventListener('hashchange', update)
    return () => removeEventListener('hashchange', update)
  }, [])
  return hash
}

const remember = (id: string) => { try { localStorage.setItem('household', id) } catch { /* Private browsing: it is only a convenience. */ } }
const remembered = () => { try { return localStorage.getItem('household') ?? '' } catch { return '' } }

export function App() {
  const hash = useHash()
  const [me, setMe] = useState<Me | null | undefined>(__PREVIEW__ ? null : undefined)
  const [demo, setDemo] = useState(false)
  const [start, setStart] = useState<Mode>('signup')
  const [selected, setSelected] = useState(remembered)
  const [recoveryCode, setRecoveryCode] = useState('')
  const [invitation, setInvitation] = useState<{ token: string; household: string }>()
  const [problem, setProblem] = useState('')

  const reload = useCallback(async (selectId?: string) => {
    try {
      setMe(await loadMe())
      setProblem('')
      if (selectId) { setSelected(selectId); remember(selectId) }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setMe(null)
      else setProblem((err as Error).message)
    }
  }, [])
  useEffect(() => { if (!__PREVIEW__) void reload() }, [reload])

  useEffect(() => {
    if (__PREVIEW__ || !hash.startsWith('join-')) return
    const token = hash.slice(5)
    history.replaceState(null, '', '#dashboard')
    call<{ household: string }>('GET', `/invites/${encodeURIComponent(token)}`)
      .then(({ household }) => setInvitation({ token, household }), (err: Error) => setProblem(err.message))
  }, [hash])

  async function accept() {
    if (!invitation) return
    try {
      const { id } = await call<{ id: string }>('POST', `/invites/${encodeURIComponent(invitation.token)}/accept`)
      await reload(id)
    } catch (err) { setProblem((err as Error).message) }
    setInvitation(undefined)
  }

  const householdId = me?.households.find((h) => h.id === selected)?.id ?? me?.households[0]?.id
  const backend = useMemo(() => (demo ? demoBackend() : householdId ? serverBackend(householdId) : undefined), [demo, householdId])
  const signedOut = () => { setMe(null); setSelected(''); history.replaceState(null, '', '#dashboard') }

  const leaveDemo = (mode: Mode) => { setStart(mode); setDemo(false); history.replaceState(null, '', '#dashboard'); scrollTo(0, 0) }

  let screen
  if (demo && backend) {
    screen = <HouseholdProvider key="demo" backend={backend} me={demoMe} onSignedOut={() => {}} onGone={() => {}}>
      <Shell me={demoMe} page={hash} householdId="demo" onSelect={() => {}} onExitDemo={leaveDemo} onAccountChange={() => {}} onSignedOut={() => leaveDemo('login')} onRecoveryCode={() => {}} />
    </HouseholdProvider>
  } else if (me === undefined) {
    screen = <div className="center-page">{problem ? <><p>{problem}</p><button className="button" onClick={() => void reload()}>Try again</button></> : <p role="status">Opening {APP_NAME}…</p>}</div>
  } else if (me === null) {
    screen = <Welcome start={start} invitation={invitation} onDemo={() => setDemo(true)} onSignedIn={(user, code) => { setMe(user); if (code) setRecoveryCode(code) }} />
  } else if (!backend || !householdId) {
    screen = <div className="center-page"><h1>You are not in a household</h1><p>Create one, or open an invitation link from someone else.</p>
      <button className="button primary" onClick={async () => {
        try {
          const { id } = await call<{ id: string }>('POST', '/households', { name: `${me.name}'s household`.slice(0, 60), currency: 'USD', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' })
          await reload(id)
        } catch (err) { setProblem((err as Error).message) }
      }}>Create a household</button></div>
  } else {
    screen = <HouseholdProvider key={householdId} backend={backend} me={me} onSignedOut={signedOut} onGone={() => void reload()}>
      <Shell me={me} page={hash} householdId={householdId} onSelect={(id) => { setSelected(id); remember(id) }} onAccountChange={(id) => void reload(id)} onSignedOut={signedOut} onRecoveryCode={setRecoveryCode} />
    </HouseholdProvider>
  }

  return (
    <>
      {screen}
      {problem && me !== undefined && <Dialog title="That did not work" onClose={() => setProblem('')}><div className="dialog-body"><p>{problem}</p></div><footer className="dialog-foot"><button className="button primary" onClick={() => setProblem('')}>OK</button></footer></Dialog>}
      {recoveryCode ? (
        <Dialog title="Save your recovery code" onClose={() => setRecoveryCode('')}>
          <div className="dialog-body prose"><p>If you forget your password, this code is the only way back in. We cannot show it again.</p><p className="code">{recoveryCode}</p></div>
          <footer className="dialog-foot"><button className="button" onClick={() => download('duekeeper-recovery-code.txt', `${APP_NAME} recovery code: ${recoveryCode}\n`)}>Download</button><button className="button primary" onClick={() => setRecoveryCode('')}>I saved it</button></footer>
        </Dialog>
      ) : invitation && me && !demo ? (
        <Dialog title={`Join ${invitation.household}?`} onClose={() => setInvitation(undefined)}>
          <div className="dialog-body"><p>People in this household will see your name and email address.</p></div>
          <footer className="dialog-foot"><button className="button" onClick={() => setInvitation(undefined)}>Not now</button><button className="button primary" onClick={() => void accept()}>Join</button></footer>
        </Dialog>
      ) : null}
    </>
  )
}

function Shell({ me, page, householdId, onSelect, onExitDemo, onAccountChange, onSignedOut, onRecoveryCode }: {
  me: Me; page: string; householdId: string; onSelect(id: string): void; onExitDemo?(mode: Mode): void
  onAccountChange(id?: string): void; onSignedOut(): void; onRecoveryCode(code: string): void
}) {
  const { canEdit, backend, items, allItems, settings, scope, setScope } = useHousehold()
  const [editing, setEditing] = useState<Item>()
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)
  const [telling, setTelling] = useState(false)
  const [tour, setTour] = useState<'offer' | 'on' | undefined>(() => (tourSeen(backend.demo) ? undefined : 'offer'))
  const [period, setPeriod] = useState('')
  const current = PAGES.find((p) => p.id === page) ?? PAGES[0]
  useEffect(() => { scrollTo(0, 0) }, [current.id])
  const open = (item: Item) => { if (canEdit) setEditing(allItems.find((i) => i.id === item.id)) }

  return (
    <div className="shell">
      <aside className="side">
        <p className="brand">{APP_NAME}</p>
        <nav aria-label="Main">
          {PAGES.map(({ id, label, icon: Icon }) => <a key={id} href={`#${id}`} aria-current={id === current.id ? 'page' : undefined}><Icon size={20} aria-hidden="true" /><span>{label}</span></a>)}
        </nav>
        <div className="side-foot"><AccountMenu me={me} onTour={() => setTour('on')} onTell={() => setTelling(true)} onSignedOut={onSignedOut} /></div>
      </aside>
      <main>
        {backend.demo && <div className="demo-bar"><p>{onExitDemo ? 'This is sample data. Nothing you change is kept.' : 'You are looking at made-up sample data. Changes disappear when you close the page.'}</p>{onExitDemo && <div className="row"><button className="button small" onClick={() => onExitDemo('login')}>Sign in</button><button className="button small primary" onClick={() => onExitDemo('signup')}>Create account</button></div>}</div>}
        <header className="top">
          <h1>{current.label}</h1>
          {me.households.length > 1 ? <select id="household-switch" aria-label="Household" value={householdId} onChange={(e) => onSelect(e.target.value)}>{me.households.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select> : <span className="muted household-name">{settings.name}</span>}
          {canEdit && <button className="button primary add" onClick={() => setAdding(true)}><Plus size={20} /><span>Add expense</span></button>}
          <AccountMenu me={me} onTour={() => setTour('on')} onTell={() => setTelling(true)} onSignedOut={onSignedOut} compact />
        </header>
        {current.id !== 'household' && allItems.length > 0 && (
          <div className="scope no-print">
            <label>Type <select id="scope" value={scope} onChange={(e) => setScope(e.target.value as Scope)}>{TYPES.map((t) => <option key={t}>{t}</option>)}<option value="all">All types</option></select></label>
            {current.id === 'dashboard' && <PeriodPicker value={period} onChange={setPeriod} />}
            {allItems.length > items.length && <span className="muted">{allItems.length - items.length} {scope === 'Discretionary' ? 'non-discretionary' : 'discretionary'} {allItems.length - items.length === 1 ? 'expense' : 'expenses'} not shown. <button className="link" onClick={() => setScope('all')}>Show all</button></span>}
          </div>
        )}
        {current.id === 'dashboard' && <Dashboard period={period} onPeriod={setPeriod} onOpen={open} onAdd={() => setAdding(true)} onImport={() => setImporting(true)} />}
        {current.id === 'expenses' && <Expenses onOpen={open} onImport={() => setImporting(true)} />}
        {current.id === 'renewals' && <Renewals onOpen={open} />}
        {current.id === 'calendar' && <Calendar onOpen={open} />}
        {current.id === 'reports' && <Reports />}
        {current.id === 'household' && <HouseholdPage onAccountChange={onAccountChange} onSignedOut={onSignedOut} onRecoveryCode={onRecoveryCode} />}
      </main>
      {tour && <Tour key={tour} offer={tour === 'offer'} onClose={() => setTour(undefined)} />}
      {adding && <ItemForm onClose={() => setAdding(false)} />}
      {editing && <ItemForm item={editing} onClose={() => setEditing(undefined)} />}
      {telling && <TellFriend onClose={() => setTelling(false)} />}
      {importing && <ImportDialog onClose={() => setImporting(false)} />}
    </div>
  )
}
