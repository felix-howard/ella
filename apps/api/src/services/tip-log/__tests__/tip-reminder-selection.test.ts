import { describe, expect, it } from 'vitest'
import { localDateTime } from '../tip-dates'
import {
  decideReminder,
  reminderDate,
  secondsUntilEnd,
  REMINDER_RUN_EVERY_MINUTES,
  type TipReminderFacts,
} from '../tip-reminder-selection'

const CENTRAL = 'America/Chicago'
const log = {
  timezone: CENTRAL,
  reminderTime: '20:30',
  optedOutAt: null,
  consentAt: new Date('2027-01-01T12:00:00Z'),
  status: 'ACTIVE' as const,
  reminderEnabled: true,
}
const facts: TipReminderFacts = {
  lastEntryDate: null,
  lastReminderDate: null,
  unansweredDays: 0,
  unansweredWeeks: 0,
  hasWaitingText: false,
  lockedYears: [],
}
/** Wednesday 20:30 Central (summer time) */
const WEDNESDAY = new Date('2027-06-16T01:30:00Z')
/** Sunday 20:30 Central */
const SUNDAY = new Date('2027-06-21T01:30:00Z')

/** Local times at which the job would send during two days around `date` */
function sendingTimes(timezone: string, reminderTime: string, date: string) {
  const times: { date: string; localTime: string; utc: string }[] = []
  const start = Date.parse(`${date}T00:00:00Z`) - 12 * 60 * 60_000
  for (let run = 0; run < (60 * 60) / REMINDER_RUN_EVERY_MINUTES; run++) {
    const now = new Date(start + run * REMINDER_RUN_EVERY_MINUTES * 60_000)
    const sentFor = reminderDate({ timezone, reminderTime }, now)
    if (sentFor !== date) continue
    const { hour, minute } = localDateTime(now, timezone)
    times.push({
      date: sentFor,
      localTime: `${hour}:${String(minute).padStart(2, '0')}`,
      utc: now.toISOString().slice(0, 16),
    })
  }
  return times
}

describe('time of the reminder', () => {
  it.each([
    ['America/Los_Angeles', '2027-07-15', '2027-07-16T03:30'],
    [CENTRAL, '2027-07-15', '2027-07-16T01:30'],
    ['America/New_York', '2027-07-15', '2027-07-16T00:30'],
    ['Pacific/Honolulu', '2027-07-15', '2027-07-16T06:30'],
    ['America/Los_Angeles', '2027-01-15', '2027-01-16T04:30'],
    [CENTRAL, '2027-01-15', '2027-01-16T02:30'],
    ['America/New_York', '2027-01-15', '2027-01-16T01:30'],
    ['Pacific/Honolulu', '2027-01-15', '2027-01-16T06:30'],
  ])('%s on %s: first run at 20:30 local time', (timezone, date, utc) => {
    const times = sendingTimes(timezone, '20:30', date)
    expect(times[0]).toEqual({ date, localTime: '20:30', utc })
    expect(times.map(({ localTime }) => localTime)).toEqual(['20:30', '20:45'])
  })

  it.each([
    // Clocks go forward on March 14 and back on November 7, 2027
    ['2027-03-13', '2027-03-14T02:30'],
    ['2027-03-14', '2027-03-15T01:30'],
    ['2027-11-06', '2027-11-07T01:30'],
    ['2027-11-07', '2027-11-08T02:30'],
  ])('keeps the local time when the clocks change (%s)', (date, utc) => {
    expect(sendingTimes(CENTRAL, '20:30', date)[0]).toEqual({ date, localTime: '20:30', utc })
  })

  it.each([
    ['America/Los_Angeles', '2027-03-13', '2027-03-14T04:30'],
    ['America/Los_Angeles', '2027-03-14', '2027-03-15T03:30'],
    ['America/Los_Angeles', '2027-11-06', '2027-11-07T03:30'],
    ['America/Los_Angeles', '2027-11-07', '2027-11-08T04:30'],
    ['America/New_York', '2027-03-13', '2027-03-14T01:30'],
    ['America/New_York', '2027-03-14', '2027-03-15T00:30'],
    ['America/New_York', '2027-11-06', '2027-11-07T00:30'],
    ['America/New_York', '2027-11-07', '2027-11-08T01:30'],
  ])('keeps 20:30 local time when the clocks change in %s (%s)', (timezone, date, utc) => {
    expect(sendingTimes(timezone, '20:30', date)[0]).toEqual({ date, localTime: '20:30', utc })
  })

  it('is open for one hour, so that a missed run can be made up for', () => {
    const times = sendingTimes(CENTRAL, '18:00', '2027-06-15').map(({ localTime }) => localTime)
    expect(times).toEqual(['18:00', '18:15', '18:30', '18:45'])
  })

  it.each(['08:00', '20:30', '20:45', '20:50', '21:00'])(
    'serves %s, and never before 8:00 or from 21:00 on',
    (reminderTime) => {
      const hours = sendingTimes(CENTRAL, reminderTime, '2027-06-15').map(({ localTime }) =>
        Number(localTime.split(':')[0])
      )
      expect(hours.length).toBeGreaterThan(0)
      expect(Math.min(...hours)).toBeGreaterThanOrEqual(8)
      expect(Math.max(...hours)).toBeLessThan(21)
    }
  )

  it('stops exactly at 21:00', () => {
    const at = (utc: string) => reminderDate(log, new Date(utc))
    expect(at('2027-06-16T01:59:59Z')).toBe('2027-06-15')
    expect(at('2027-06-16T02:00:00Z')).toBeNull()
  })
})

describe('time left until 21:00', () => {
  it.each([
    [CENTRAL, '2027-06-16T01:45:00Z', 900],
    [CENTRAL, '2027-06-16T01:59:59Z', 1],
    [CENTRAL, '2027-06-16T02:00:00Z', 0],
    ['Pacific/Honolulu', '2027-06-16T06:30:10Z', 1790],
  ])('%s at %s', (timezone, now, seconds) =>
    expect(secondsUntilEnd({ timezone }, new Date(now))).toBe(seconds)
  )
})

describe('which reminder', () => {
  const decide = (changed: Partial<TipReminderFacts> = {}, now = WEDNESDAY) =>
    decideReminder(log, { ...facts, ...changed }, now)

  it('asks for today when nothing is logged', () => {
    expect(decide()).toEqual({ kind: 'DAILY', date: '2027-06-15' })
    expect(decide({ lastEntryDate: '2027-06-14', lastReminderDate: '2027-06-14' })?.kind).toBe(
      'DAILY'
    )
  })

  it.each<[string, Partial<TipReminderFacts>]>([
    ['today is logged or a day off', { lastEntryDate: '2027-06-15' }],
    ['today already had a reminder', { lastReminderDate: '2027-06-15' }],
    ['a text of this phone is not handled yet', { hasWaitingText: true }],
    ['the office closed the year', { lockedYears: [2026, 2027] }],
  ])('sends nothing when %s', (_reason, changed) => {
    expect(decide(changed)).toBeNull()
  })

  it.each([
    ['STOP', { optedOutAt: new Date() }],
    ['no consent', { consentAt: null }],
    ['paused by the office', { status: 'PAUSED' as const }],
    ['switched off', { reminderEnabled: false }],
  ])('sends nothing after %s', (_reason, changed) => {
    expect(decideReminder({ ...log, ...changed }, facts, WEDNESDAY)).toBeNull()
  })

  it('ignores a closed last year', () => {
    expect(decide({ lockedYears: [2026] })?.kind).toBe('DAILY')
  })

  it('goes from daily to weekly to nothing', () => {
    expect(decide({ unansweredDays: 2 })?.kind).toBe('DAILY')
    expect(decide({ unansweredDays: 3 })).toBeNull()
    expect(decide({ unansweredDays: 3 }, SUNDAY)).toEqual({ kind: 'WEEKLY', date: '2027-06-20' })
    expect(decide({ unansweredDays: 3, unansweredWeeks: 3 }, SUNDAY)?.kind).toBe('WEEKLY')
    expect(decide({ unansweredDays: 3, unansweredWeeks: 4 }, SUNDAY)).toBeNull()
  })

  it('never adds the weekly text to a daily one on the same Sunday', () => {
    expect(decide({ unansweredDays: 3, lastReminderDate: '2027-06-20' }, SUNDAY)).toBeNull()
  })
})
