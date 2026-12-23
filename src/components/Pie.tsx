import { useState } from 'react'
import { useHousehold } from '../household'
import { share, type BarRow } from '../pages/Dashboard'

/** One colour per person, in a fixed order, so a filter never repaints anyone. */
const COLORS = ['#008a7b', '#f0913a', '#3c6fd6', '#c2417f', '#7ea82a', '#7a5bd0']
const DARK_COLORS = ['#00a898', '#e0802c', '#5b8df0', '#d85a96', '#86ab35', '#9a7fe8']
const REST = '#8b9a97'

export function useUserColors() {
  const { members } = useHousehold()
  const names = ['Everyone', ...members.map((m) => m.name)]
  const pick = (list: string[], label: string) => list[names.indexOf(label)] ?? REST
  return {
    print: (label: string) => pick(COLORS, label),
    screen: (label: string) => `light-dark(${pick(COLORS, label)}, ${pick(DARK_COLORS, label)})`,
  }
}

const point = (turn: number) => `${50 + 50 * Math.sin(turn * 2 * Math.PI)} ${50 - 50 * Math.cos(turn * 2 * Math.PI)}`

/** The total, then a pie with a labelled list beside it. */
export function Pie({ rows, note }: { rows: BarRow[]; note: string }) {
  const { money } = useHousehold()
  const { screen } = useUserColors()
  const [active, setActive] = useState('')
  const total = rows.reduce((sum, r) => sum + r.value, 0)
  const slices = rows.map((r, i) => {
    const start = rows.slice(0, i).reduce((sum, x) => sum + x.value, 0) / total
    return { ...r, start, end: start + r.value / total }
  })
  const highlight = (label: string) => ({ onPointerEnter: () => setActive(label), onPointerLeave: () => setActive('') })
  return (
    <>
      <p className="chart-readout"><strong>{money(total)}</strong> {note}</p>
      {rows.length === 0 ? <p className="muted">Nothing was charged.</p> : (
        <div className={active ? 'pie picking' : 'pie'}>
          <svg viewBox="-2 -2 104 104" aria-hidden="true">
            {slices.length === 1 ? <circle cx="50" cy="50" r="50" style={{ fill: screen(slices[0].label) }} /> : slices.map((s) => (
              <path key={s.label} {...highlight(s.label)} className={s.label === active ? 'on' : ''} style={{ fill: screen(s.label) }}
                d={`M50 50 L${point(s.start)} A50 50 0 ${s.end - s.start > 0.5 ? 1 : 0} 1 ${point(s.end)} Z`}><title>{`${s.label}: ${money(s.value)}, ${share(s.value / total)}`}</title></path>
            ))}
          </svg>
          <ul>
            {slices.map((s) => (
              <li key={s.label} {...highlight(s.label)} className={s.label === active ? 'on' : ''}>
                <i className="key" style={{ background: screen(s.label) }} />
                <span>{s.label}<span className="bar-value">{money(s.value)} <small>{share(s.value / total)}</small></span></span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}
