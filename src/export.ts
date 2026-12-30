import { saveFile } from './components/ui'

type Kind = 'text' | 'code' | 'money' | 'count' | 'share'
/** One block of a report, ready to be written as a sheet or a page. */
export interface Section {
  title: string
  columns: { label: string; kind: Kind }[]
  rows: (string | number)[][]
  total?: number
  /** One colour per row. The PDF then draws a pie instead of bars. */
  colors?: string[]
}
interface ReportInfo { file: string; household: string; period: string; currency: string }

const round = (n: number) => Math.round(n * 100) / 100
const FORMATS = { money: '#,##0.00', count: '0', share: '0.0%' }

export async function saveExcel(sections: Section[], { file, household, period, currency }: ReportInfo) {
  const { default: writeExcel } = await import('write-excel-file/browser')
  const heading = (value: string) => ({ value, fontWeight: 'bold' as const })
  const sheets = sections.map(({ title, columns, rows, total }) => ({
    sheet: title.slice(0, 31),
    columns: columns.map((c, i) => ({ width: Math.min(36, Math.max(12, c.label.length + 2, ...rows.map((r) => (typeof r[i] === 'string' ? String(r[i]).length + 2 : 0)))) })),
    data: [
      [heading(`${title}, ${household}`)], [{ value: `${period}. Amounts in ${currency} unless a currency is shown.` }],
      ...(total === undefined ? [] : [[heading('Total'), { value: round(total), format: FORMATS.money, fontWeight: 'bold' as const }]]), [],
      columns.map((c) => heading(c.label)),
      ...rows.map((row) => row.map((value, i) => {
        const { kind } = columns[i]
        return typeof value === 'number' && kind !== 'text' && kind !== 'code' ? { value: kind === 'money' ? round(value) : value, format: FORMATS[kind] } : { value }
      })),
    ],
  }))
  await saveFile(`${file}.xlsx`, await writeExcel(sheets).toBlob())
}

const INK = '#12211f', SOFT = '#51635f', LINE = '#d9e3e1', BAR = '#0d7a70'
const number = new Intl.NumberFormat('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export async function savePdf(sections: Section[], { file, household, period, currency }: ReportInfo) {
  // The PDF font covers Latin letters. Refusing is better than handing over a page of empty boxes.
  if (/[^\u0000-\u024f\u1e00-\u1eff\u2000-\u20bf]/.test(JSON.stringify([sections, household]))) {
    throw new Error('Some names use letters that our PDF font lacks. Use Excel, or print this page from your browser.')
  }
  const [{ jsPDF }, regular, bold] = await Promise.all([
    import('jspdf'),
    import('@expo-google-fonts/hanken-grotesk/400Regular/HankenGrotesk_400Regular.ttf?inline'),
    import('@expo-google-fonts/hanken-grotesk/700Bold/HankenGrotesk_700Bold.ttf?inline'),
  ])
  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true })
  for (const [style, font] of [['normal', regular], ['bold', bold]] as const) {
    doc.addFileToVFS(`${style}.ttf`, font.default.slice(font.default.indexOf(',') + 1))
    doc.addFont(`${style}.ttf`, 'Hanken', style)
  }
  const left = 48, right = doc.internal.pageSize.getWidth() - 48, bottom = doc.internal.pageSize.getHeight() - 56
  let y = 0
  const write = (text: string, x: number, at: number, { size = 10, bold = false, color = INK, end = false } = {}) => {
    doc.setFont('Hanken', bold ? 'bold' : 'normal').setFontSize(size).setTextColor(color)
    doc.text(text, x, at, { align: end ? 'right' : 'left' })
  }
  const fit = (text: string, width: number) => {
    doc.setFont('Hanken', 'normal').setFontSize(10)
    if (doc.getTextWidth(text) <= width) return text
    while (text && doc.getTextWidth(`${text}…`) > width) text = text.slice(0, -1)
    return `${text.trimEnd()}…`
  }

  sections.forEach(({ title, columns, rows, total, colors }, index) => {
    if (index === 0 || y + (colors ? 300 : 150) > bottom) { if (index) doc.addPage(); y = 64 } else y += 36
    write(title, left, y, { size: 18, bold: true })
    if (total !== undefined) write(`${number.format(total)} ${currency}`, right, y, { size: 14, bold: true, end: true })
    write(`${household}, ${period}`, left, (y += 18), { color: SOFT })
    y += 26

    const shareAt = columns.findIndex((c) => c.kind === 'share')
    if (colors) {
      const radius = 60, x = left + radius, middle = y + radius - 8
      let turn = 0
      rows.forEach((row, i) => {
        const part = Number(row[shareAt]), steps = Math.max(2, Math.ceil(part * 180))
        const edge = Array.from({ length: steps + 1 }, (_, n) => {
          const angle = (turn + (part * n) / steps) * 2 * Math.PI
          return [x + radius * Math.sin(angle), middle - radius * Math.cos(angle)]
        })
        doc.setFillColor(colors[i]).setDrawColor('#ffffff').setLineWidth(rows.length > 1 ? 1.5 : 0)
        doc.moveTo(x, middle)
        for (const [px, py] of edge) doc.lineTo(px, py)
        doc.close()
        if (rows.length > 1) doc.fillStroke()
        else doc.fill()
        turn += part
      })
      doc.setLineWidth(0.75)
      y += radius * 2 + 20
    }

    const widths = columns.map((c, i) => (i === 0 ? 2.6 : { text: 1.7, code: 1.15, money: 1.1, count: 0.9, share: 0.8 }[c.kind]))
    const unit = (right - left) / widths.reduce((a, b) => a + b)
    const starts = widths.map((_, i) => left + unit * widths.slice(0, i).reduce((a, b) => a + b, 0))
    const cell = (text: string, i: number, options = {}) => {
      const end = !['text', 'code'].includes(columns[i].kind)
      write(fit(text, widths[i] * unit - 6), end ? starts[i] + widths[i] * unit : starts[i] + (columns[i].kind === 'code' ? 8 : colors && i === 0 ? 16 : 0), y, { ...options, end })
    }
    const head = () => { columns.forEach((c, i) => cell(c.label, i, { color: SOFT })); y += 18 }
    head()
    const largest = shareAt < 0 || colors ? 0 : Math.max(...rows.map((r) => Number(r[shareAt])))
    for (const [at, row] of rows.entries()) {
      if (y + 16 > bottom) { doc.addPage(); y = 64; head() }
      if (colors) doc.setFillColor(colors[at]).rect(left, y - 8, 9, 9, 'F')
      row.forEach((value, i) => {
        const { kind } = columns[i]
        cell(typeof value === 'string' ? value : kind === 'money' ? number.format(value) : kind === 'share' ? `${(value * 100).toFixed(1)}%` : String(value), i)
      })
      if (largest) {
        doc.setFillColor(BAR).rect(left, y + 6, Math.max(1, (Number(row[shareAt]) / largest) * (right - left)), 4, 'F')
        y += 26
      } else {
        doc.setDrawColor(LINE).line(left, y + 6, right, y + 6)
        y += 20
      }
    }
  })
  const pages = doc.getNumberOfPages()
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page)
    write('From billing schedules, not from bank records', left, bottom + 28, { size: 8, color: SOFT })
    write(`${page} / ${pages}`, right, bottom + 28, { size: 8, color: SOFT, end: true })
  }
  await saveFile(`${file}.pdf`, doc.output('blob'))
}
