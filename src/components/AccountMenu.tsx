import { ChevronsUpDown, CircleUserRound } from 'lucide-react'
import type { Me } from '../../shared/types'
import { useHousehold } from '../household'
import { signOut } from '../push'
import { Menu } from './Menu'

/** The signed-in person's name, or just an icon on phones, with the way out behind it. */
export function AccountMenu({ me, onTour, onSignedOut, compact }: { me: Me; onTour(): void; onSignedOut(): void; compact?: boolean }) {
  const { backend, say } = useHousehold()
  async function leave() {
    if (__PREVIEW__) { say('Signing out works once you have your own account'); return }
    if (backend.demo) { onSignedOut(); return }
    try {
      await signOut()
      onSignedOut()
    } catch (err) { say((err as Error).message, true) }
  }
  return (
    <Menu label={`Account: ${me.name}`} className={compact ? 'account compact' : 'account'} buttonClass={compact ? 'icon-button' : 'account-button'}
      button={compact ? <CircleUserRound size={24} /> : <><CircleUserRound size={20} aria-hidden="true" /><span className="grow">{me.name}</span><ChevronsUpDown size={16} aria-hidden="true" /></>}
      head={<span className="menu-head"><strong>{me.name}</strong><small>{me.email}</small></span>}
      options={[['Household and account', () => { location.hash = 'household' }], ['Take the tour', onTour], [backend.demo && !__PREVIEW__ ? 'Leave sample data' : 'Sign out', () => void leave()]]} />
  )
}
