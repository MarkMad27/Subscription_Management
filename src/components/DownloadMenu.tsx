import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'

/** One download icon that opens the list of file formats. */
export function DownloadMenu({ label, options }: { label: string; options: [name: string, save: () => void][] }) {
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
    <span className="download no-print" ref={box}>
      <button ref={toggle} className="icon-button" aria-expanded={open} aria-label={label} title="Download" onClick={() => setOpen(!open)}><Download size={20} /></button>
      {open && <span className="download-menu">{options.map(([name, save]) => <button key={name} onClick={() => { setOpen(false); toggle.current?.focus(); save() }}>{name}</button>)}</span>}
    </span>
  )
}
