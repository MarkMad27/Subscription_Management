import { useState } from 'react'
import { APP_NAME } from '../../shared/types'
import { SendButtons } from './SendButtons'
import { Dialog } from './ui'

const OVERVIEW = `I'm using ${APP_NAME} to keep track of active subscriptions, free trials and renewals all in one private place. It shows what you pay, when it's due, and what you could cut for better and smarter planning. You can use it on your own or with everyone at home:`

/** Shares the app itself. Unlike an invitation, this gives no access to anyone's household. */
export function TellFriend({ onClose }: { onClose(): void }) {
  const [copied, setCopied] = useState('')
  const link = `${location.origin}/`
  const copy = () => navigator.clipboard.writeText(`${OVERVIEW}\n\n${link}`).then(() => setCopied('Copied'), () => setCopied('Copying did not work'))
  return (
    <Dialog title={`Tell a friend about ${APP_NAME}`} onClose={onClose}>
      <div className="dialog-body form-stack">
        <p>They create their own account and never see your household. To share your household, use Invite someone on the Household page.</p>
        {__PREVIEW__ ? <p className="note">On the live site, buttons here open your email, WhatsApp or messages with a short introduction and the link to the app.</p> : <>
          <p className="muted">Your message opens with a short introduction and the link, ready to send.</p>
          <SendButtons title={`Have a look at ${APP_NAME}`} text={OVERVIEW} link={link} />
        </>}
      </div>
      {!__PREVIEW__ && <footer className="dialog-foot"><button className="button" onClick={() => void copy()}>{copied || 'Copy message and link'}</button></footer>}
    </Dialog>
  )
}
