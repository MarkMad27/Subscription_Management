import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Bell, CalendarPlus, Check, Download, Hourglass, X } from 'lucide-react'
import { addDays, addMonths } from '../../shared/schedule'
import { APP_NAME } from '../../shared/types'
import { formatDate, formatMoney, useHousehold } from '../household'
import { Tile } from './ui'

interface Step { page: string; title: string; purpose: string; picture: ReactNode; how: string; best: string; target?: string }

const Line = ({ label, children }: { label: string; children: ReactNode }) => <span className="shot-line"><small>{label}</small><b>{children}</b></span>

function useSteps(): Step[] {
  const { canEdit, role, settings, today, allItems } = useHousehold()
  const money = (amount: number) => formatMoney(amount, settings.currency)
  const date = formatDate(addDays(today, 3))
  const owner = role === 'owner'
  return [
    {
      page: 'dashboard', target: '.scope label', title: 'Two types of expenses', purpose: 'Every expense is either Discretionary or Non-discretionary.',
      picture: <span className="shot-fields">
        <span className="shot-line on"><b>Discretionary</b><small>Nice to have: streaming, music, software, news, gym</small></span>
        <span className="shot-line"><b>Non-discretionary</b><small>Harder to drop: insurance, phone plan, home internet</small></span>
      </span>,
      how: `The app opens on Discretionary. ${allItems.length ? 'Use Type at the top' : 'Once you add an expense, use Type at the top'} to switch to Non-discretionary or All types. Lists, charts and totals all follow it.`,
      best: 'Stay on Discretionary to find what you can cancel. Switch to All types to see your full cost.',
    },
    {
      page: 'dashboard', target: '.stats', title: 'Dashboard', purpose: 'See what you spend and what needs attention.',
      picture: <><span className="shot-fields"><Line label="Month">{formatDate(addMonths(today, -1), { month: 'long', year: 'numeric' })}</Line><Line label="Monthly cost">{money(247.34)}</Line></span>
        <span className="shot-alert"><Hourglass size={16} />Disney+ trial ends in 5 days</span></>,
      how: 'Read the strip first, then the alert cards. Use Month at the top to choose an earlier month and analyze what you spent then. The cost, budget and charts change to that month.',
      best: 'Check the alerts once a week. They catch ending trials, unpaid bills and price rises.',
    },
    {
      page: 'expenses', target: '.top .add', title: 'Expenses', purpose: 'The list of everything you subscribe to.',
      picture: <span className="shot-fields"><Line label="Name">Netflix</Line><Line label="Amount">{money(17.99)}</Line><Line label="Repeats">Monthly</Line><Line label="A charge date">{date}</Line></span>,
      how: canEdit ? 'Press Add expense and fill in these four fields. Got a list already? Import takes Excel and CSV files with the same columns.' : 'Search or filter to find a subscription. Editors and owners can add and change them.',
      best: canEdit ? 'Add a free trial the day you start it and tick “Free trial”, so you are warned before the first charge.' : 'Sort by highest cost to see what is worth questioning.',
    },
    {
      page: 'renewals', target: '.renewal-group', title: 'Renewals', purpose: 'Every upcoming charge, in date order.',
      picture: <span className="shot-row"><Tile name="Web hosting" small /><span className="grow"><b>Web hosting</b><small>{date}</small></span>{canEdit && <span className="shot-button"><Check size={14} />Mark paid</span>}<CalendarPlus size={18} /></span>,
      how: `${canEdit ? 'Press Mark paid for bills you pay by hand. ' : ''}The calendar icon adds a repeating reminder to your phone’s calendar.`,
      best: 'Look at “Next 7 days” and cancel what you don’t want before it renews.',
    },
    {
      page: 'calendar', target: '.connect-calendar', title: 'Calendar', purpose: 'The whole month at a glance.',
      picture: <span className="shot-week">{['Netflix', '', 'Spotify', '', '', 'iCloud+', ''].map((name, i) => <span key={i}><small>{Number(addDays(today, i).slice(8))}</small>{name && <Tile name={name} small />}</span>)}</span>,
      how: 'Choose a day to see what is due. Press Add to my calendar to see renewals in your own calendar.',
      best: 'Connect it once, and new renewals appear there by themselves.',
    },
    {
      page: 'reports', target: '.whole-report', title: 'Reports', purpose: 'Where the money goes, by payee, category, user and more.',
      picture: <><span className="shot-bar"><b>Software</b><i style={{ width: '58%' }} /></span><span className="shot-bar"><b>Streaming</b><i style={{ width: '36%' }} /></span>
        <span className="shot-row"><Download size={18} /><span className="shot-button">Excel</span><span className="shot-button">PDF</span><span className="shot-button">CSV</span></span></>,
      how: 'Choose a period at the top. The download icon saves one section or the whole report.',
      best: 'Once a month, open By Expense and cancel the most expensive thing you no longer use.',
    },
    {
      page: 'household', target: owner ? '.invite' : undefined, title: 'Household', purpose: 'People, budget and notifications.',
      picture: owner ? <span className="shot-fields"><Line label="Monthly budget">{money(300)}</Line><Line label="Invite someone">Email or WhatsApp</Line></span>
        : <span className="shot-row"><Bell size={18} /><b>Notifications are on</b></span>,
      how: owner ? 'Set a monthly budget, then create an invitation for each person you share costs with.' : 'See who is in the household. Owners manage people and settings.',
      best: 'Add the app to your phone’s home screen and turn on notifications to hear about renewals beforehand.',
    },
  ]
}

const flag = (demo?: boolean) => (demo ? 'tour-sample' : 'tour')
export const tourSeen = (demo?: boolean) => { try { return localStorage.getItem(flag(demo)) === 'seen' } catch { return false } }
const remember = (demo?: boolean) => { try { localStorage.setItem(flag(demo), 'seen') } catch { /* Private browsing: the tour is offered again. */ } }

/** Walks through the pages in a card that leaves the page itself usable. `offer` asks first. */
export function Tour({ offer, onClose }: { offer: boolean; onClose(): void }) {
  const { backend } = useHousehold()
  const steps = useSteps()
  const [at, setAt] = useState(offer ? -1 : 0)
  const title = useRef<HTMLHeadingElement>(null)
  const step = steps[at] as Step | undefined
  const last = at === steps.length - 1
  const close = () => { remember(backend.demo); onClose() }

  useEffect(() => {
    if (!step) return
    location.hash = step.page
    let marked: Element | null = null
    // The page behind the card has to be on screen before anything on it can be pointed out.
    const timer = setTimeout(() => {
      title.current?.focus({ preventScroll: true })
      marked = step.target ? document.querySelector(step.target) : null
      marked?.setAttribute('data-tour', '')
      marked?.scrollIntoView({ block: 'start' })
    }, 80)
    return () => { clearTimeout(timer); marked?.removeAttribute('data-tour') }
  }, [at])

  useEffect(() => {
    if (!step) return
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) close() }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  })

  return (
    <section className="tour no-print" role="dialog" aria-label={`Tour of ${APP_NAME}`}>
      <header><h2 ref={title} tabIndex={-1}>{step ? step.title : 'Take a one-minute tour?'}</h2>
        <button className="icon-button" onClick={close} aria-label="Close the tour"><X size={20} /></button></header>
      {step ? (
        <div className="tour-body">
          <p>{step.purpose}</p>
          <div className="shot" aria-hidden="true">{step.picture}</div>
          <p><strong>How:</strong> {step.how}</p>
          <p><strong>Best use:</strong> {step.best}</p>
        </div>
      )
        : <p>See what each page does and how to get the most out of it. You can replay it later from the menu on your name.</p>}
      <footer>
        {step && <span className="muted">{at + 1} of {steps.length}</span>}
        <span className="row push">
          {step ? at > 0 && <button className="button small" onClick={() => setAt(at - 1)}>Back</button> : <button className="button small" onClick={close}>Not now</button>}
          <button className="button small primary" onClick={() => (last ? close() : setAt(at + 1))}>{!step ? 'Start' : last ? 'Done' : 'Next'}</button>
        </span>
      </footer>
    </section>
  )
}
