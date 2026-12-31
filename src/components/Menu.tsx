import { useEffect, useRef, useState, type ReactNode } from 'react'

/** A button that opens a short list of actions. Closes on Escape, a choice, or a click elsewhere. */
export function Menu({ label, className = '', button, buttonClass, head, options }: {
  label: string; className?: string; button: ReactNode; buttonClass: string; head?: ReactNode; options: [name: string, act: () => void][]
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const outside = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); toggle.current?.focus() } }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])
  return (
    <span className={`menu no-print ${className}`} ref={box}>
      <button ref={toggle} className={buttonClass} aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)}>{button}</button>
      {open && <span className="menu-list">{head}{options.map(([name, act]) => <button key={name} onClick={() => { setOpen(false); toggle.current?.focus(); act() }}>{name}</button>)}</span>}
    </span>
  )
}
