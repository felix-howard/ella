import { Prisma } from '@ella/db'
import { describe, expect, it } from 'vitest'
import { addDays } from '../tip-dates'
import type { TipExportContent, TipExportDay } from '../tip-export-content'
import { renderTipYearPdf } from '../tip-export-pdf'
import { yearTotals } from '../tip-totals'
import { readPdf } from './pdf-text'

const amount = (value: string) => new Prisma.Decimal(value)
const day = (date: string, change: Partial<TipExportDay> = {}): TipExportDay => ({
  date,
  cash: amount('45.10'),
  card: amount('30.05'),
  total: amount('75.15'),
  isDayOff: false,
  note: null,
  salon: 'Queen Nails',
  ...change,
})
const content = (days: TipExportDay[], change: Partial<TipExportContent> = {}) => ({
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
  logging: { loggedDays: days.length, onTimeDays: 1, share: 1 },
  startsOn: null,
  missingDays: [],
  madeAt: { date: '2028-01-10', hour: 9, minute: 5 },
  ...change,
})

describe('PDF of a year', () => {
  it('keeps Vietnamese, notes of several lines and letters the font lacks readable', async () => {
    const days = [
      day('2027-01-05', { note: 'Tiệc cưới ở\nnhà chị Hương 🎉' }),
      day('2027-01-06', { isDayOff: true, note: 'Bệnh' }),
    ]
    const { text } = await readPdf(await renderTipYearPdf(content(days)))
    expect(text).toContain('Trần Thị Mỹ Hạnh')
    expect(text).toContain('Tiệc cưới ở nhà chị Hương')
    expect(text).toContain('Nghỉ / Day off: Bệnh')
    expect(text).not.toContain('\uFFFD')
    expect(text).toContain('at 09:05')
  })

  it('says since when the log exists, so that "no day is missing" is never too much', async () => {
    const textOf = async (startsOn: string | null) =>
      (await readPdf(await renderTipYearPdf(content([day('2027-08-01')], { startsOn })))).text
    expect(await textOf(null)).toContain('No day is missing.')
    const late = await textOf('2027-07-20')
    expect(late).toContain('This log starts on Jul 20, 2027. Earlier days are not in it.')
    expect(late).toContain('Since then no day is missing.')
    expect(late).toContain('Từ đó không thiếu ngày nào.')
    expect(late).not.toContain('No day is missing.')
  })

  it(
    'has every day, also with several salons and the longest notes',
    { timeout: 60_000 },
    async () => {
      const note = 'Khách đông lắm, về rất trễ. '.repeat(18).slice(0, 500)
      const days = Array.from({ length: 93 }, (_, index) =>
        day(addDays('2027-01-01', Math.floor(index / 3)), {
          note: index % 2 ? note : 'W'.repeat(500),
          salon: `${'Tiệm Dài '.repeat(13)}${index % 3}`,
        })
      )
      const pdf = await renderTipYearPdf(content(days, { hasSeveralSalons: true }))
      const { text, pages } = await readPdf(pdf)
      expect(text.match(/^1\/\d+\/2027$/gm)).toHaveLength(93)
      expect(text).toContain(`${pages} / ${pages}`)
      // Only at the end of the month
      expect(text.match(/^Total$/gm)?.length).toBeGreaterThan(0)
    }
  )
})
