import { Prisma } from '@ella/db'
import { describe, expect, it } from 'vitest'
import {
  buildTipReports,
  summarizeTipReports,
  type TipReportMonth,
  type TipReportShare,
} from '../tip-report-periods'

const timezone = 'America/Chicago'
/** Noon on February 10, 2027 in Chicago */
const NOW = new Date('2027-02-10T18:00:00Z')

const month = (key: string, cash: string, card = '0', workplaceId = 'a'): TipReportMonth => ({
  workplaceId,
  month: key,
  cash: new Prisma.Decimal(cash),
  card: new Prisma.Decimal(card),
  entriesHash: `${key} ${cash} ${card}`,
})
const reportsOf = (months: TipReportMonth[], shares: TipReportShare[] = [], now = NOW) =>
  buildTipReports(months, shares, { timezone, now })
/** Opened to share with the numbers of `months` */
const share = (
  period: string,
  months: TipReportMonth[],
  sharedAt = '2027-02-01T18:00:00Z',
  workplaceId = 'a'
): TipReportShare => {
  const report = reportsOf(months).find(
    (item) => item.period === period && item.workplaceId === workplaceId
  )
  if (!report) throw new Error('No such report')
  return { workplaceId, period, entriesHash: report.entriesHash, sharedAt: new Date(sharedAt) }
}
const statuses = (months: TipReportMonth[], shares: TipReportShare[]) =>
  Object.fromEntries(reportsOf(months, shares).map(({ period, status }) => [period, status]))

describe('reports for a salon', () => {
  it('cover each month with tips and each finished year, latest first', () => {
    const reports = reportsOf([
      month('2026-11', '10.10', '5'),
      month('2026-12', '20.20'),
      month('2027-01', '1'),
      month('2027-02', '2'),
    ])
    expect(reports.map(({ period, isOver, through }) => [period, isOver, through])).toEqual([
      ['2027-02', false, '2027-02-10'],
      ['2027-01', true, '2027-01-31'],
      ['2026-12', true, '2026-12-31'],
      ['2026', true, '2026-12-31'],
      ['2026-11', true, '2026-11-30'],
    ])
    const sums = (period: string) => {
      const { totals, yearToDate } = reports.find((report) => report.period === period)!
      return [totals, yearToDate].map(({ total }) => total.toFixed(2))
    }
    expect(sums('2026-11')).toEqual(['15.10', '15.10'])
    expect(sums('2026-12')).toEqual(['20.20', '35.30'])
    expect(sums('2026')).toEqual(['35.30', '35.30'])
    expect(sums('2027-02')).toEqual(['2.00', '3.00'])
  })

  it('never mix two salons', () => {
    const reports = reportsOf([
      month('2027-01', '100', '50', 'a'),
      month('2027-01', '7', '0', 'b'),
      month('2027-02', '3', '0', 'b'),
    ])
    const total = (workplaceId: string, period: string) => {
      const found = reports.find((x) => x.workplaceId === workplaceId && x.period === period)
      return found && [found.totals.total.toNumber(), found.yearToDate.total.toNumber()]
    }
    expect(total('a', '2027-01')).toEqual([150, 150])
    expect(total('b', '2027-01')).toEqual([7, 7])
    expect(total('b', '2027-02')).toEqual([3, 10])
    expect(total('a', '2027-02')).toBeUndefined()
  })

  it('wait until 4 AM before a month or year counts as over', () => {
    const isOver = (now: string) => reportsOf([month('2027-01', '5')], [], new Date(now))[0].isOver
    expect(isOver('2027-02-01T09:59:00Z')).toBe(false)
    expect(isOver('2027-02-01T10:00:00Z')).toBe(true)
    const periods = (now: string) =>
      reportsOf([month('2026-12', '5')], [], new Date(now)).map(({ period }) => period)
    expect(periods('2027-01-01T09:59:00Z')).toEqual(['2026-12'])
    expect(periods('2027-01-01T10:00:00Z')).toEqual(['2026-12', '2026'])
  })

  it('need to be shared again only when their own days changed', () => {
    const before = [month('2026-12', '20'), month('2027-01', '30')]
    const shares = [share('2026-12', before), share('2027-01', before)]
    const expected = { '2027-01': 'SHARED', '2026-12': 'SHARED', '2026': 'NOT_SHARED' }
    expect(statuses(before, shares)).toEqual(expected)
    const after = [month('2026-12', '25'), before[1]]
    expect(statuses(after, shares)).toEqual({ ...expected, '2026-12': 'CHANGED' })
  })

  it('are covered by the report of the whole year', () => {
    const before = [month('2026-11', '10'), month('2026-12', '20')]
    const shares = [share('2026', before)]
    expect(new Set(Object.values(statuses(before, shares)))).toEqual(new Set(['SHARED']))
    const after = [before[0], month('2026-12', '21')]
    expect(new Set(Object.values(statuses(after, shares)))).toEqual(new Set(['CHANGED']))
    // The month alone puts that month right, but the salon still has an old year
    const both = [...shares, share('2026-12', after, '2027-02-05T18:00:00Z')]
    expect(statuses(after, both)).toEqual({
      '2026-12': 'SHARED',
      '2026-11': 'CHANGED',
      '2026': 'CHANGED',
    })
  })

  it('go by what the salon got last, also when a change was undone', () => {
    const first = [month('2026-12', '20')]
    const second = [month('2026-12', '21')]
    const shares = [share('2026-12', first), share('2026', second, '2027-02-05T18:00:00Z')]
    expect(statuses(second, shares)).toEqual({ '2026-12': 'SHARED', '2026': 'SHARED' })
    expect(statuses(first, shares)).toEqual({ '2026-12': 'CHANGED', '2026': 'CHANGED' })
  })

  it('stay when all tips were removed after sharing', () => {
    const shares = [share('2027-01', [month('2027-01', '30')])]
    const [report] = reportsOf([], shares)
    expect(report).toMatchObject({ period: '2027-01', status: 'CHANGED', sharedOn: '2027-02-01' })
    expect(report.totals.total.toFixed(2)).toBe('0.00')
  })

  it('show the day of the tech, not of the server', () => {
    const months = [month('2027-01', '30')]
    const shares = [share('2027-01', months, '2027-02-02T05:30:00Z')]
    expect(reportsOf(months, shares)[0].sharedOn).toBe('2027-02-01')
  })
})

describe('summary for staff', () => {
  it('names the last month shared and the finished months some salon still needs', () => {
    const months = [
      month('2026-12', '5', '0', 'a'),
      month('2027-01', '5', '0', 'a'),
      month('2027-01', '6', '0', 'b'),
      month('2027-02', '7', '0', 'a'),
    ]
    expect(summarizeTipReports(reportsOf(months))).toEqual({
      lastSharedMonth: null,
      openMonths: ['2027-01', '2026-12'],
    })
    const shares = [share('2027-01', months), share('2026-12', months)]
    expect(summarizeTipReports(reportsOf(months, shares))).toEqual({
      lastSharedMonth: '2027-01',
      openMonths: ['2027-01'],
    })
    const all = [...shares, share('2027-01', months, undefined, 'b')]
    expect(summarizeTipReports(reportsOf(months, all)).openMonths).toEqual([])
    expect(summarizeTipReports([])).toEqual({ lastSharedMonth: null, openMonths: [] })
  })
})
