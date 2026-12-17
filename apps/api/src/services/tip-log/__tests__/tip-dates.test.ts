import { describe, expect, it } from 'vitest'
import {
  addDays,
  checkWorkDate,
  daysBetween,
  isValidTimezone,
  isWorkDate,
  localDateTime,
  localToday,
  monthRange,
  textToday,
  workDateFromDb,
  workDateToDb,
} from '../tip-dates'

const at = (iso: string) => new Date(iso)

describe('localToday', () => {
  it.each([
    // Close instants, different answers depending on the tech
    ['2027-01-16T04:30:00Z', 'America/New_York', '2027-01-15'],
    ['2027-01-16T05:30:00Z', 'America/New_York', '2027-01-16'],
    ['2027-01-16T05:30:00Z', 'America/Chicago', '2027-01-15'],
    ['2027-01-16T07:30:00Z', 'America/Los_Angeles', '2027-01-15'],
    ['2027-01-16T09:30:00Z', 'Pacific/Honolulu', '2027-01-15'],
    ['2027-01-16T10:30:00Z', 'Pacific/Honolulu', '2027-01-16'],
  ])('%s in %s is %s', (now, timezone, expected) => {
    expect(localToday(at(now), timezone)).toBe(expected)
  })

  it('reports midnight as hour 0, not 24', () => {
    expect(localDateTime(at('2027-01-16T06:00:00Z'), 'America/Chicago')).toEqual({
      date: '2027-01-16',
      hour: 0,
      minute: 0,
    })
  })
})

describe('textToday', () => {
  it('counts a 1 AM text as the evening before', () => {
    expect(textToday(at('2027-01-16T07:00:00Z'), 'America/Chicago')).toBe('2027-01-15')
  })

  it('switches to the new day at exactly 04:00 local', () => {
    expect(textToday(at('2027-01-16T09:59:59Z'), 'America/Chicago')).toBe('2027-01-15')
    expect(textToday(at('2027-01-16T10:00:00Z'), 'America/Chicago')).toBe('2027-01-16')
  })

  it("keeps New Year's Eve tips in the old year", () => {
    const oneAmOnNewYear = at('2028-01-01T07:00:00Z')
    expect(localToday(oneAmOnNewYear, 'America/Chicago')).toBe('2028-01-01')
    expect(textToday(oneAmOnNewYear, 'America/Chicago')).toBe('2027-12-31')
  })

  it('is right on both daylight-saving nights', () => {
    // Spring forward 2027-03-14: 01:59 CST is followed by 03:00 CDT
    expect(textToday(at('2027-03-14T07:30:00Z'), 'America/Chicago')).toBe('2027-03-13')
    expect(textToday(at('2027-03-14T08:30:00Z'), 'America/Chicago')).toBe('2027-03-13')
    expect(textToday(at('2027-03-14T09:00:00Z'), 'America/Chicago')).toBe('2027-03-14')
    // Fall back 2027-11-07: 01:30 happens twice
    expect(textToday(at('2027-11-07T06:30:00Z'), 'America/Chicago')).toBe('2027-11-06')
    expect(textToday(at('2027-11-07T07:30:00Z'), 'America/Chicago')).toBe('2027-11-06')
    expect(textToday(at('2027-11-07T10:00:00Z'), 'America/Chicago')).toBe('2027-11-07')
  })
})

describe('calendar arithmetic', () => {
  it('accepts only real calendar days', () => {
    expect(isWorkDate('2028-02-29')).toBe(true)
    for (const bad of ['2027-02-29', '2027-13-01', '2027-1-5', '12/17', '', '2027-01-01T00:00']) {
      expect(isWorkDate(bad)).toBe(false)
    }
  })

  it('steps across daylight-saving days, months and years one day at a time', () => {
    expect(addDays('2027-03-13', 1)).toBe('2027-03-14')
    expect(addDays('2027-03-14', 1)).toBe('2027-03-15')
    expect(addDays('2027-11-07', 1)).toBe('2027-11-08')
    expect(addDays('2028-01-01', -1)).toBe('2027-12-31')
    expect(daysBetween('2027-03-13', '2027-03-15')).toBe(2)
    expect(daysBetween('2028-01-01', '2027-12-31')).toBe(-1)
  })

  it('survives the trip to a database date and back', () => {
    expect(workDateToDb('2027-07-04').toISOString()).toBe('2027-07-04T00:00:00.000Z')
    expect(workDateFromDb(workDateToDb('2027-07-04'))).toBe('2027-07-04')
    expect(() => workDateToDb('2027-02-30')).toThrow(RangeError)
  })

  it('gives whole months', () => {
    expect(monthRange(2028, 2)).toEqual({ from: '2028-02-01', to: '2028-02-29' })
    expect(monthRange(2027, 12)).toEqual({ from: '2027-12-01', to: '2027-12-31' })
  })
})

describe('checkWorkDate', () => {
  const now = at('2027-01-16T03:00:00Z') // Jan 15, 9 PM in Chicago

  it.each([
    ['2027-01-15', null],
    ['2027-01-16', 'FUTURE_DATE'],
    ['2026-01-01', null],
    ['2025-12-31', 'DATE_TOO_OLD'],
    ['2027-02-30', 'INVALID_DATE'],
  ])('%s -> %s', (date, expected) => {
    expect(checkWorkDate(date, now, 'America/Chicago')).toBe(expected)
  })
})

describe('isValidTimezone', () => {
  it('wants IANA names', () => {
    for (const good of ['America/Chicago', 'America/Indiana/Knox', 'Pacific/Honolulu', 'UTC']) {
      expect(isValidTimezone(good)).toBe(true)
    }
    for (const bad of ['', 'Chicago', '+05:00', 'America/Nowhere', 'CST']) {
      expect(isValidTimezone(bad)).toBe(false)
    }
  })
})
