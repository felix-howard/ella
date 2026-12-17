import { Prisma } from '@ella/db'
import { describe, expect, it } from 'vitest'
import { renderTipReportPdf, type TipReportContent } from '../tip-report-pdf'
import { readPdf } from './pdf-text'

const totals = (cash: string, card: string) => ({
  cash: new Prisma.Decimal(cash),
  card: new Prisma.Decimal(card),
  total: new Prisma.Decimal(cash).plus(card),
})
const read = async (changed: Partial<TipReportContent>, report: object = {}) => {
  const pdf = await renderTipReportPdf({
    displayName: 'Nguyễn Thị Lan',
    workplaceName: 'Queen Nails',
    madeOn: '2027-02-01',
    ...changed,
    report: {
      period: '2027-01',
      through: '2027-01-31',
      totals: totals('820.10', '610.25'),
      yearToDate: totals('1820.10', '12610.25'),
      ...report,
    },
  })
  const { pages, text } = await readPdf(pdf)
  return { pages, text, words: text.replace(/\s+/g, ' ') }
}

describe('the report for a salon', () => {
  it('says who, where, when and how much in both languages, on one page', async () => {
    const { pages, text, words } = await read({})
    expect(pages).toBe(1)
    const lines = text.split('\n').map((line) => line.trim())
    for (const line of [
      'Báo cáo tiền tip',
      'Nguyễn Thị Lan',
      'Queen Nails',
      'Tiệm',
      'Tip tiền mặt',
      'Tip thẻ',
      'Tổng tip',
      'Trong tháng',
      'Từ đầu năm',
      '$820.10',
      '$610.25',
      '$1,430.35',
      '$1,820.10',
      '$12,610.25',
      '$14,430.35',
    ]) {
      expect(lines).toContain(line)
    }
    expect(words).toContain('January 2027 / ')
    expect(words).toContain('Made on Feb 1, 2027.')
    expect(words).toContain('Làm ngày 1 tháng 2, 2027.')
    expect(words).not.toContain('Up to')
  })

  it('keeps every Vietnamese letter', async () => {
    const letters = 'ổ ữ ậ ẵ ẹ ị ọ ụ ỹ ợ đ Ộ Ự Ẽ'
    const { words } = await read({ displayName: letters, workplaceName: 'Tiệm Mộng Đẹp Ở Huế' })
    expect(words).toContain(letters)
    expect(words).toContain('Tiệm Mộng Đẹp Ở Huế')
    // Every other letter that the font draws as two parts
    const rare = await read({ displayName: 'Adéṣọlá Bello', workplaceName: 'ǹ ḿ ṃ ṅ ṣ Nails' })
    expect(rare.words).toContain('Adéṣọlá Bello')
    expect(rare.words).toContain('ǹ ḿ ṃ ṅ ṣ Nails')
  })

  it('says when the month is not over', async () => {
    const { words } = await read({}, { through: '2027-01-17' })
    expect(words).toContain('Up to Jan 17, 2027 / Đến ngày 17 tháng 1, 2027')
  })

  it('gives a whole year once, without a second column', async () => {
    const { words } = await read({}, { period: '2026', through: '2026-12-31' })
    expect(words).toContain('Year 2026 / Năm 2026')
    expect(words).toContain('Whole year')
    expect(words).not.toContain('Year to date')
  })

  it('leaves out what the font cannot draw and still fits with the longest names', async () => {
    const long = 'Công ty chăm sóc móng '.repeat(6).slice(0, 120).trim()
    const { pages, words } = await read({ displayName: 'Lan 🌸 王', workplaceName: long })
    expect(pages).toBe(1)
    expect(words).toContain(long)
    expect(words).not.toContain('\uFFFD')
    const special = await read({ displayName: 'ＡＢＣ Ⅱ ꙮ', workplaceName: 'Nails™ 1½ 2⅓' })
    expect(special.words).toContain('ABC II')
    expect(special.words).toContain('NailsTM 1½ 2 1⁄3')
    expect(special.words).not.toContain('\uFFFD')
    expect((await read({ workplaceName: 'W'.repeat(120) })).pages).toBe(1)
  })
})
