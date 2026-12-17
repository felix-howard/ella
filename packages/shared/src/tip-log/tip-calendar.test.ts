import { describe, expect, it, vi } from 'vitest'
import {
  daysOfMonth,
  formatDay,
  formatMonth,
  formatShortDay,
  formatShortMonth,
  formatTime,
  groupDays,
  reminderTimes,
  shiftMonth,
} from './tip-calendar'

describe('tip calendar', () => {
  it.each(['Pacific/Kiritimati', 'Pacific/Honolulu'])('ignores a phone set to %s', (zone) => {
    vi.stubEnv('TZ', zone)
    try {
      expect(formatDay('2027-01-01', 'en')).toBe('Friday, January 1')
      expect(formatDay('2027-01-01', 'vi')).toBe('Thứ Sáu, 1 tháng 1')
      expect(formatMonth('2027-01', 'en')).toBe('January 2027')
      expect(shiftMonth('2027-01', -1)).toBe('2026-12')
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('joins days in a row, also across months, years and the change of the clocks', () => {
    expect(groupDays([])).toEqual([])
    expect(
      groupDays([
        '2026-12-31',
        '2027-01-01',
        '2027-03-13',
        '2027-03-14',
        '2027-03-15',
        '2027-05-02',
      ])
    ).toEqual([
      { from: '2026-12-31', to: '2027-01-01' },
      { from: '2027-03-13', to: '2027-03-15' },
      { from: '2027-05-02', to: '2027-05-02' },
    ])
  })

  it('writes short days, with the year only when it is another one', () => {
    expect(formatShortDay('2027-12-07', 'en', 2027)).toBe('Tue, Dec 7')
    expect(formatShortDay('2026-12-07', 'en', 2027)).toBe('Mon, Dec 7, 2026')
    expect(formatShortDay('2027-12-07', 'vi')).toMatch(/ 3, 7 thg 12$/)
  })

  it('names months', () => {
    expect(formatMonth('2027-12', 'vi')).toBe('Tháng 12/2027')
    expect([formatShortMonth('2027-12', 'vi'), formatShortMonth('2027-12', 'en')]).toEqual([
      'Th 12',
      'Dec',
    ])
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
  })

  it('lists days, latest first and none in the future', () => {
    expect(daysOfMonth('2027-01', '2027-01-03')).toEqual(['2027-01-03', '2027-01-02', '2027-01-01'])
    expect(daysOfMonth('2028-02', '2028-03-10')).toHaveLength(29)
    expect(daysOfMonth('2027-02', '2027-03-10')[0]).toBe('2027-02-28')
  })

  it('offers reminder times from 8 AM to 9 PM and the one already set', () => {
    const times = reminderTimes('20:30')
    expect([times[0], times.at(-1), times.length]).toEqual(['08:00', '21:00', 27])
    expect(reminderTimes('20:45')).toContain('20:45')
    expect(['00:15', '12:00', '20:30'].map(formatTime)).toEqual(['12:15 AM', '12:00 PM', '8:30 PM'])
  })
})
