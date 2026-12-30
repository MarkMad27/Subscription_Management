import { Mail, MessageCircle, MessageSquare, Share2 } from 'lucide-react'
import { APP_NAME } from '../../shared/types'
import { useHousehold } from '../household'

/** Opens the person's own apps with the invitation written out. Nothing is sent until they press send there. */
export function SendInvite({ link }: { link: string }) {
  const { settings, say } = useHousehold()
  const touch = matchMedia('(pointer: coarse)').matches
  const title = `Join ${settings.name} on ${APP_NAME}`
  const text = `I'm inviting you to join "${settings.name}" on ${APP_NAME}, where we keep track of our subscriptions. This link works once, for 7 days:`
  const [subject, body] = [title, `${text}\n\n${link}`].map(encodeURIComponent)

  async function share() {
    try {
      await navigator.share({ title, text, url: link })
    } catch (err) {
      if ((err as Error).name !== 'AbortError') say('Sharing did not open. Copy the link instead.', true)
    }
  }
  return (
    <div className="row">
      {'share' in navigator && <button className="button" onClick={() => void share()}><Share2 size={18} />Share</button>}
      <a className="button" href={`mailto:?subject=${subject}&body=${body}`}><Mail size={18} />Email</a>
      {!touch && <a className="button" href={`https://mail.google.com/mail/?view=cm&fs=1&su=${subject}&body=${body}`} target="_blank" rel="noopener noreferrer"><Mail size={18} />Gmail</a>}
      <a className="button" href={`https://wa.me/?text=${body}`} target="_blank" rel="noopener noreferrer"><MessageCircle size={18} />WhatsApp</a>
      {touch && <a className="button" href={`sms:?&body=${body}`}><MessageSquare size={18} />Text message</a>}
    </div>
  )
}
