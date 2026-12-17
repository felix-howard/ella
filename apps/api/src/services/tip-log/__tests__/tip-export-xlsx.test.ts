import { Prisma } from '@ella/db'
import * as XLSX from 'xlsx'
import { describe, expect, it } from 'vitest'
import type { TipExportContent, TipExportDay } from '../tip-export-content'
import { makeTipYearXlsx } from '../tip-export-xlsx'
import { yearTotals } from '../tip-totals'

const amount = (value: string) => new Prisma.Decimal(value)
const day = (date: string, change: Partial<TipExportDay> = {}): TipExportDay => ({
  date,
  cash: amount('10.00'),
  card: amount('5.00'),
  total: amount('15.00'),
  isDayOff: false,
  note: null,
  salon: 'Queen Nails',
  ...change,
})
const content = (days: TipExportDay[]): TipExportContent => ({
  displayName: 'Trần Thị Mỹ Hạnh',
  year: 2027,
  days,
  hasSeveralSalons: false,
  totals: yearTotals(
    days.map(({ date, cash, card }) => ({
      workDate: new Date(date),
      cashAmount: cash,
      cardAmount: card,
    })),
    2027
  ),
  signature: null,
  logging: { loggedDays: days.length, onTimeDays: days.length, share: 1 },
  startsOn: null,
  missingDays: [],
  madeAt: { date: '2028-01-10', hour: 9, minute: 5 },
})

const readBook = (days: TipExportDay[]) =>
  XLSX.read(makeTipYearXlsx(content(days)), { cellNF: true })

describe('Excel of a year', () => {
  it('keeps notes that start like formulas as plain text cells', () => {
    const notes = ['=1+1', '+SUM(B2:B3)', '-2*3', '@cmd', '=HYPERLINK("http://x.test")']
    const book = readBook(notes.map((note, index) => day(`2027-01-0${index + 1}`, { note })))
    const list = book.Sheets['Tip Log']
    notes.forEach((note, index) => {
      const cell = list[`E${index + 2}`]
      expect(cell).toMatchObject({ t: 's', v: note })
      expect(cell.f).toBeUndefined()
    })
  })

  it('writes day totals as formulas that stay empty for a day off', () => {
    const book = readBook([
      day('2027-01-01'),
      day('2027-01-02', {
        cash: amount('0'),
        card: amount('0'),
        total: amount('0'),
        isDayOff: true,
      }),
    ])
    const list = book.Sheets['Tip Log']
    expect(list.D2.f).toBe('IF(COUNT(B2:C2)=0,"",B2+C2)')
    expect(list.D3.f).toBe('IF(COUNT(B3:C3)=0,"",B3+C3)')
    expect(list.E3).toMatchObject({ t: 's' })
    expect(list.E3.v).toContain('Nghỉ / Day off')
  })
})
