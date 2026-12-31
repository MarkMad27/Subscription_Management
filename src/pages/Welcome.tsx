import { useState, type FormEvent } from 'react'
import { APP_NAME, CURRENCIES, type Me } from '../../shared/types'
import { call } from '../backend'
import { Field, Tile } from '../components/ui'

export type Mode = 'signup' | 'login' | 'recover'
const TITLES: Record<Mode, string> = { signup: 'Create your account', login: 'Sign in', recover: 'Use your recovery code' }
const guessCurrency = () => {
  const region = new Intl.Locale(navigator.language).maximize().region ?? ''
  const byRegion: Record<string, string> = { US: 'USD', GB: 'GBP', CA: 'CAD', AU: 'AUD', NZ: 'NZD', CH: 'CHF', JP: 'JPY', SE: 'SEK', NO: 'NOK', DK: 'DKK', PL: 'PLN', CZ: 'CZK', IN: 'INR', SG: 'SGD', HK: 'HKD', ZA: 'ZAR', BR: 'BRL', MX: 'MXN', TR: 'TRY' }
  return byRegion[region] ?? (/^(AT|BE|CY|DE|EE|ES|FI|FR|GR|HR|IE|IT|LT|LU|LV|MT|NL|PT|SI|SK)$/.test(region) ? 'EUR' : 'USD')
}

const PICTURE: [string, number][] = [['Netflix', 3], ['iCloud+', 1], ['Spotify', 8], ['Gym membership', 5], ['Disney+', 11], ['Adobe Creative Cloud', 9], ['Car insurance', 13], ['Home internet', 5], ['HelloFresh', 8], ['Mobile phone', 8]]

export function Welcome({ start = 'signup', invitation, onSignedIn, onDemo }: { start?: Mode; invitation?: { household: string }; onSignedIn(me: Me, recoveryCode?: string): void; onDemo(): void }) {
  const [mode, setMode] = useState<Mode>(start)
  const [form, setForm] = useState({ name: '', email: '', password: '', household: '', currency: guessCurrency(), code: '' })
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const bind = (key: keyof typeof form) => ({ id: `welcome-${key}`, name: key, value: form[key], onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }) })

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (__PREVIEW__) { setProblem('This is only a preview, so accounts don’t work here. Press “Look around with sample data” instead.'); return }
    setBusy(true)
    setProblem('')
    try {
      const { name, email, password, code, currency } = form
      const body = mode === 'signup'
        ? { name, email, password, household: { name: form.household.trim() || (invitation ? 'Personal' : `${name.trim()}'s household`).slice(0, 60), currency, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } }
        : mode === 'login' ? { email, password } : { email, code, password }
      const { me, recoveryCode } = await call<{ me: Me; recoveryCode?: string }>('POST', `/auth/${mode}`, body)
      onSignedIn(me, recoveryCode)
    } catch (err) {
      setProblem((err as Error).message)
      setBusy(false)
    }
  }
  const change = (next: Mode) => { setMode(next); setProblem('') }

  return (
    <div className="welcome">
      <section className="welcome-art">
        <p className="brand">{APP_NAME}</p>
        <div>
          <h1>Know what you pay, when it’s due, and what to cut.</h1>
          <p>Manage subscriptions, free trials and renewals all in one private place, for you or everyone at home.</p>
        </div>
        <div className="art-strip" aria-hidden="true">
          {Array.from({ length: 14 }, (_, day) => (
            <div key={day} className={day === 0 ? 'day now' : 'day'}><div className="stack">{PICTURE.filter(([, d]) => d === day).map(([n]) => <Tile key={n} name={n} />)}</div><span className="date">{day + 1}</span></div>
          ))}
        </div>
        <button className="button on-dark" onClick={onDemo}>Look around with sample data</button>
      </section>
      <section className="welcome-form">
        <form onSubmit={submit} noValidate={__PREVIEW__} className="form-stack">
          <h2>{TITLES[mode]}</h2>
          {invitation && <p className="note">You are invited to join {invitation.household}. {mode === 'signup' ? 'Create an account or sign in to accept.' : 'Sign in to accept.'}</p>}
          {mode === 'signup' && <Field label="Your name"><input {...bind('name')} autoComplete="name" required maxLength={60} /></Field>}
          <Field label="Email"><input {...bind('email')} type="email" autoComplete="email" required /></Field>
          {mode === 'recover' && <Field label="Recovery code"><input {...bind('code')} autoComplete="off" required placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" /></Field>}
          <Field label={mode === 'recover' ? 'New password' : 'Password'} hint={mode === 'login' ? undefined : 'At least 10 characters'}><input {...bind('password')} type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={mode === 'login' ? undefined : 10} required /></Field>
          {mode === 'signup' && !invitation && (
            <div className="inline-fields"><Field label="Household name"><input {...bind('household')} maxLength={60} placeholder="Optional" /></Field>
              <Field label="Currency"><select {...bind('currency')}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></Field></div>
          )}
          {problem && <p className="form-problem" role="alert">{problem}</p>}
          <button className="button primary" disabled={busy}>{mode === 'signup' ? 'Create account' : mode === 'login' ? 'Sign in' : 'Set new password'}</button>
          <p className="muted">
            {mode === 'signup' ? <>Already have an account? <button type="button" className="link" onClick={() => change('login')}>Sign in</button></>
              : <>New here? <button type="button" className="link" onClick={() => change('signup')}>Create an account</button></>}
            {mode === 'login' && <><br />Forgot your password? <button type="button" className="link" onClick={() => change('recover')}>Use your recovery code</button></>}
          </p>
          {mode === 'signup' && <p className="fine">Your data is encrypted before it is stored, and there are no ads or trackers.</p>}
        </form>
      </section>
    </div>
  )
}
