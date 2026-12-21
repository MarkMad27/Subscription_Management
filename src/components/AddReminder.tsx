import { googleReminderLink } from '../../shared/ics'
import type { Item } from '../../shared/types'
import { useHousehold } from '../household'
import { isIos } from '../push'
import { Dialog } from './ui'

const label = (days: number) => (days === 0 ? 'On the day' : days === 1 ? '1 day before' : `${days} days before`)

/** Puts a repeating reminder for one expense in the calendar on this person's phone. */
export function AddReminder({ item, onClose }: { item: Item; onClose(): void }) {
  const { feedPath, backend, today } = useHousehold()
  const days = item.remindDays.length ? item.remindDays : [1]
  const google = days.flatMap((d) => {
    const href = googleReminderLink(item, d, today)
    return href ? [{ days: d, href }] : []
  })
  const apple = (
    <section key="apple" className="prose">
      <h3>iPhone, iPad or Mac</h3>
      {backend.demo ? <p className="note">In your own household, a button here opens the reminder in Apple Calendar.</p> : <>
        <p>Opens the reminder in Apple Calendar with these alerts: {days.map((d) => label(d).toLowerCase()).join(', ')}, at 9 in the morning.</p>
        <a className="button primary" target="_blank" rel="noopener" href={`${feedPath.replace(/\.ics$/, '')}/${item.id}.ics`}>Add to Apple Calendar</a>
      </>}
    </section>
  )
  const android = (
    <section key="android" className="prose">
      <h3>Android</h3>
      <p>Opens Google Calendar with a repeating reminder at 9 in the morning. Check its notification, then tap Save.</p>
      <div className="row">{google.map((g) => <a key={g.days} className="button primary" target="_blank" rel="noopener noreferrer" href={g.href}>{label(g.days)}</a>)}</div>
    </section>
  )
  return (
    <Dialog title={`Remind me about ${item.name}`} onClose={onClose}>
      <div className="dialog-body reminder-choices">
        {google.length ? <>
          {isIos() ? [apple, android] : [android, apple]}
          <p className="muted">The reminder is a copy. If the price or date changes here, delete it from your calendar and add it again.</p>
        </> : <p>There are no more charges to remind you about.</p>}
      </div>
    </Dialog>
  )
}
