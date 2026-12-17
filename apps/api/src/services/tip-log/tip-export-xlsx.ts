/**
 * The year as an Excel file, in the layout of the CPA's own template: the days, the
 * summary to sign, and the instructions. Totals are formulas, as in the template, and
 * carry their value too, so that they also show where nothing calculates.
 */
import * as XLSX from 'xlsx'
import { TIP_YEAR_STATEMENT } from '@ella/shared/tip-log'
import { daysBetween, type WorkDate } from './tip-dates'
import { dayNote, type TipExportContent, type TipExportDay } from './tip-export-content'
import { TIP_LOG_INSTRUCTIONS } from './tip-export-instructions'

const DAYS_SHEET = 'Tip Log'
const SUMMARY_SHEET = 'Tổng kết'
const INSTRUCTIONS_SHEET = 'Hướng dẫn'

const DATE_FORMAT = 'm/d/yyyy'
const MONEY_FORMAT = '$#,##0.00'
const MONTH_FORMAT = '"Tháng "0'
/** Last row of a sheet: days that are added by hand count too */
const LAST_ROW = 1_048_576
const FIRST_MONTH_ROW = 6
const TOTAL_ROW = FIRST_MONTH_ROW + 12

type Cell = XLSX.CellObject | null

/** What a file of this kind cannot hold: Excel would call it damaged */
// eslint-disable-next-line no-control-regex
const NOT_IN_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g

/** Always text, also "=1+1": a note never runs as a formula */
const text = (value: string): Cell => ({ t: 's', v: value.replace(NOT_IN_XML, '') })
const number = (value: number, format?: string): Cell => ({
  t: 'n',
  v: value,
  ...(format ? { z: format } : {}),
})
const money = (value: TipExportDay['total'], formula?: string): Cell => ({
  t: 'n',
  v: value.toNumber(),
  z: MONEY_FORMAT,
  ...(formula ? { f: formula } : {}),
})
/** Excel counts the days from the end of 1899; a number has no time zone to go wrong */
const date = (value: WorkDate): Cell => number(daysBetween('1899-12-30', value), DATE_FORMAT)

function sheet(rows: Cell[][], widths: number[]): XLSX.WorkSheet {
  const cells: XLSX.WorkSheet = {}
  rows.forEach((row, r) =>
    row.forEach((cell, c) => {
      if (cell) cells[XLSX.utils.encode_cell({ r, c })] = cell
    })
  )
  cells['!ref'] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: rows.length - 1, c: Math.max(...rows.map((row) => row.length)) - 1 },
  })
  cells['!cols'] = widths.map((wch) => ({ wch }))
  return cells
}

function daysSheet({ days, hasSeveralSalons }: TipExportContent): XLSX.WorkSheet {
  const headers = [
    'Ngày / Date',
    'Tip tiền mặt / Cash tips ($)',
    'Tip thẻ / Card tips ($)',
    'Tổng tip / Total tips ($)',
    'Ghi chú / Notes',
    ...(hasSeveralSalons ? ['Tiệm / Salon'] : []),
  ]
  const rows = days.map((day, index): Cell[] => {
    const row = index + 2
    const note = dayNote(day)
    return [
      date(day.date),
      money(day.cash),
      money(day.card),
      money(day.total, `IF(COUNT(B${row}:C${row})=0,"",B${row}+C${row})`),
      note ? text(note) : null,
      ...(hasSeveralSalons ? [text(day.salon)] : []),
    ]
  })
  return sheet([headers.map(text), ...rows], [14, 28, 24, 26, 44, 30])
}

function summarySheet(content: TipExportContent): XLSX.WorkSheet {
  const { displayName, year, totals, signature } = content
  const ofMonth = (column: 'B' | 'C', row: number) => {
    const days = `'${DAYS_SHEET}'!$A$2:$A$${LAST_ROW}`
    const amounts = `'${DAYS_SHEET}'!$${column}$2:$${column}$${LAST_ROW}`
    return `SUMIFS(${amounts},${days},">="&DATE($B$3,$A${row},1),${days},"<"&DATE($B$3,$A${row}+1,1))`
  }
  const ofYear = (column: string) => `SUM(${column}${FIRST_MONTH_ROW}:${column}${TOTAL_ROW - 1})`
  return sheet(
    [
      [text('TỔNG KẾT TIP THEO THÁNG / Monthly Tip Summary')],
      [text('Tên thợ / Name:'), text(displayName)],
      [text('Năm / Year:'), number(year)],
      [],
      [
        text('Tháng / Month'),
        text('Tip tiền mặt / Cash ($)'),
        text('Tip thẻ / Card ($)'),
        text('Tổng tip / Total tips ($)'),
      ],
      ...totals.months.map(({ month, cash, card, total }, index) => {
        const row = FIRST_MONTH_ROW + index
        return [
          number(month, MONTH_FORMAT),
          money(cash, ofMonth('B', row)),
          money(card, ofMonth('C', row)),
          money(total, `B${row}+C${row}`),
        ]
      }),
      [
        text('Tổng năm / Year total'),
        money(totals.cash, ofYear('B')),
        money(totals.card, ofYear('C')),
        money(totals.total, ofYear('D')),
      ],
      [],
      [text(TIP_YEAR_STATEMENT.vi)],
      [text(TIP_YEAR_STATEMENT.en)],
      [],
      [text('Chữ ký / Signature:'), signature && text(signature.signedName)],
      [text('Ngày ký / Date signed:'), signature && date(signature.signedOn)],
    ],
    [26, 28, 24, 26]
  )
}

export function makeTipYearXlsx(content: TipExportContent): Buffer {
  const book = XLSX.utils.book_new()
  const instructions = TIP_LOG_INSTRUCTIONS.map((line) => [line ? text(line) : null])
  XLSX.utils.book_append_sheet(book, daysSheet(content), DAYS_SHEET)
  XLSX.utils.book_append_sheet(book, summarySheet(content), SUMMARY_SHEET)
  XLSX.utils.book_append_sheet(book, sheet(instructions, [120]), INSTRUCTIONS_SHEET)
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx', compression: true }) as Buffer
}
