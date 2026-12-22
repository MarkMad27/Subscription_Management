import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

const TILE_COLORS = ['#0d5c56', '#a8432a', '#3c4f9e', '#8a5a00', '#8b2f63', '#2f6b2a', '#5d4596', '#4a5a63']

/** A coloured tile with the first letters of a name. The colour always stays with the name. */
export function Tile({ name, small }: { name: string; small?: boolean }) {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) >>> 0
  const words = name.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w))
  const letters = (words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2)).toUpperCase()
  return <span className={small ? 'tile small' : 'tile'} style={{ background: TILE_COLORS[hash % TILE_COLORS.length] }} aria-hidden="true">{letters}</span>
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose(): void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} className={wide ? 'dialog wide' : 'dialog'} aria-labelledby={id} onCancel={(e) => { if (e.target === ref.current) { e.preventDefault(); onClose() } }}>
      <header className="dialog-head">
        <h2 id={id}>{title}</h2>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close"><X size={20} /></button>
      </header>
      {children}
    </dialog>
  )
}

export function Confirm({ title, children, action, onConfirm, onClose }: { title: string; children: ReactNode; action: string; onConfirm(): void; onClose(): void }) {
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="dialog-body">{children}</div>
      <footer className="dialog-foot">
        <button type="button" className="button" onClick={onClose}>Keep</button>
        <button type="button" className="button danger" onClick={() => { onConfirm(); onClose() }}>{action}</button>
      </footer>
    </Dialog>
  )
}

export const Panel = ({ title, aside, children, className = '' }: { title: string; aside?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={`panel ${className}`}>
    <header className="panel-head"><h2>{title}</h2>{aside}</header>
    {children}
  </section>
)

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="empty"><strong>{title}</strong>{children}</div>
)

export function Field({ label, hint, children, className = '' }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return <label className={`field ${className}`}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
}

export function Check({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange(value: boolean): void; disabled?: boolean }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}{hint && <small>{hint}</small>}</span>
    </label>
  )
}

/** Hands over a file. Inside the preview, the page around it has to do the saving. */
export async function saveFile(name: string, data: Blob) {
  if (!__PREVIEW__) return download(name, data)
  const host = (window as { claude?: { use(name: string): Promise<{ save(file: { filename: string; data: Blob }): Promise<unknown> } | null> } }).claude
  const downloads = await host?.use('downloads')
  if (!downloads) throw new Error('Downloads are not available in this view')
  await downloads.save({ filename: name, data })
}

export function download(name: string, content: Blob | string, type = 'text/plain') {
  const url = URL.createObjectURL(typeof content === 'string' ? new Blob([content], { type }) : content)
  const link = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
