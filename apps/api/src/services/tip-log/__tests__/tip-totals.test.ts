import { Prisma } from '@ella/db'
import { describe, expect, it } from 'vitest'
import { parseTipAmount } from '../tip-amounts'
import { workDateToDb } from '../tip-dates'
import {
  isLoggedOnTime,
  missingDays,
  monthTotals,
  onTimeLogging,
  trackedFrom,
  yearTotals,
} from '../tip-totals'

const row = (date: string, cash: string, card: string) => ({
  workDate: workDateToDb(date),
  cashAmount: new Prisma.Decimal(cash),
  cardAmount: new Prisma.Decimal(card),
})

describe('parseTipAmount', () => {
  it('accepts 0 to 9,999.99 with at most two decimals', () => {
    expect(parseTipAmount('0')?.toFixed(2)).toBe('0.00')
    expect(parseTipAmount(' 45.5 ')?.toFixed(2)).toBe('45.50')
    expect(parseTipAmount('9999.99')?.toFixed(2)).toBe('9999.99')
    expect(parseTipAmount(new Prisma.Decimal('12.34'))?.toFixed(2)).toBe('12.34')
  })

  it('refuses everything else', () => {
    for (const bad of ['', '-1', '10000', '1.234', '1,000', '1e3', 'NaN', '$45', '.5', '5.']) {
      expect(parseTipAmount(bad)).toBeNull()
    }
    for (const bad of ['-0.01', '10000', '1.234', 'NaN', 'Infinity']) {
      expect(parseTipAmount(new Prisma.Decimal(bad))).toBeNull()
    }
    // Floats are not money, even when a caller bypasses the types
    expect(parseTipAmount(0.1 as unknown as string)).toBeNull()
  })
})

describe('totals', () => {
  const rows = [
    row('2027-01-31', '0.10', '0.20'),
    row('2027-01-31', '0.10', '0.20'), // second salon, same day
    row('2027-02-01', '100.05', '50'),
    row('2026-12-31', '999', '999'),
  ]

  it('adds exactly and stays inside the month', () => {
    const january = monthTotals(rows, 2027, 1)
    expect(january.cash.toFixed(2)).toBe('0.20')
    expect(january.card.toFixed(2)).toBe('0.40')
    expect(january.total.toString()).toBe('0.6')
  })

  it('gives twelve months that add up to the year', () => {
    const year = yearTotals(rows, 2027)
    expect(year.months.map((month) => month.month)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    expect(year.total.toFixed(2)).toBe('150.65')
    const monthSum = year.months.reduce((sum, m) => sum.plus(m.total), new Prisma.Decimal(0))
    expect(monthSum.equals(year.total)).toBe(true)
    expect(year.months[11].total.isZero()).toBe(true)
  })
})

describe('missingDays', () => {
  it('lists unlogged days with both ends included', () => {
    const rows = [row('2027-03-14', '1', '0'), row('2027-03-16', '0', '0')]
    expect(missingDays(rows, '2027-03-13', '2027-03-17')).toEqual([
      '2027-03-13',
      '2027-03-15',
      '2027-03-17',
    ])
  })

  it('is empty for an empty range', () => {
    expect(missingDays([], '2027-03-02', '2027-03-01')).toEqual([])
  })
})

describe('onTimeLogging', () => {
  const logged = (date: string, firstLoggedAt: string) => ({
    workDate: workDateToDb(date),
    firstLoggedAt: new Date(firstLoggedAt),
  })

  it('counts two days later as on time, in the local calendar', () => {
    const result = onTimeLogging(
      [
        logged('2027-01-10', '2027-01-13T05:30:00Z'), // Jan 12, 11:30 PM in Chicago
        logged('2027-01-11', '2027-01-14T06:30:00Z'), // Jan 14, 12:30 AM in Chicago
      ],
      'America/Chicago'
    )
    expect(result).toEqual({ loggedDays: 2, onTimeDays: 1, share: 0.5 })
  })

  it('treats a day as late when one of its salons was late', () => {
    const result = onTimeLogging(
      [logged('2027-01-10', '2027-01-10T23:00:00Z'), logged('2027-01-10', '2027-02-10T23:00:00Z')],
      'America/Chicago'
    )
    expect(result).toEqual({ loggedDays: 1, onTimeDays: 0, share: 0 })
  })

  it('has no share without entries', () => {
    expect(onTimeLogging([], 'America/Chicago').share).toBeNull()
  })
})

describe('trackedFrom', () => {
  // June 9, 11 PM in Chicago
  const setUpAt = new Date('2027-06-10T04:00:00Z')
  const from = (firstEntry: string | null) =>
    trackedFrom(setUpAt, firstEntry ? workDateToDb(firstEntry) : null, 'America/Chicago')

  it('starts on the day the log was set up, in the timezone of the tech', () => {
    expect(from(null)).toBe('2027-06-09')
    expect(from('2027-06-20')).toBe('2027-06-09')
  })

  it('starts earlier when earlier days were filled in', () => {
    expect(from('2027-01-02')).toBe('2027-01-02')
  })
})

describe('isLoggedOnTime', () => {
  it('counts two days on the calendar of the tech', () => {
    const workDate = workDateToDb('2027-03-10')
    // March 12, 11:59 PM in Los Angeles, already March 13 in Chicago
    const firstLoggedAt = new Date('2027-03-13T07:59:00Z')
    expect(isLoggedOnTime({ workDate, firstLoggedAt }, 'America/Los_Angeles')).toBe(true)
    expect(isLoggedOnTime({ workDate, firstLoggedAt }, 'America/Chicago')).toBe(false)
  })
})
