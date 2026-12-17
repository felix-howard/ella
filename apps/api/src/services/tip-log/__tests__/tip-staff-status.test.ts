import { describe, expect, it } from 'vitest'
import { tipStaffStatus } from '../tip-staff-status'

// June 15, 9 PM in Chicago
const NOW = new Date('2027-06-16T02:00:00Z')
const log = (extra: object = {}) => ({
  status: 'ACTIVE' as const,
  consentAt: new Date('2027-05-01T15:00:00Z'),
  createdAt: new Date('2027-05-01T15:00:00Z'),
  optedOutAt: null,
  timezone: 'America/Chicago',
  ...extra,
})

describe('tipStaffStatus', () => {
  it('turns quiet after seven days on the calendar of the tech', () => {
    expect(tipStaffStatus(log(), '2027-06-09', NOW)).toBe('ACTIVE')
    expect(tipStaffStatus(log(), '2027-06-08', NOW)).toBe('QUIET')
    // The day of the tech ends at 4 AM: June 16 has begun in New York, not yet in Chicago
    const newYork = log({ timezone: 'America/New_York' })
    const later = new Date('2027-06-16T08:30:00Z')
    expect(tipStaffStatus(log(), '2027-06-09', later)).toBe('ACTIVE')
    expect(tipStaffStatus(newYork, '2027-06-09', later)).toBe('QUIET')
  })

  it('gives someone who just agreed a week to start', () => {
    const consentAt = new Date('2027-06-12T15:00:00Z')
    expect(tipStaffStatus(log({ consentAt }), null, NOW)).toBe('ACTIVE')
    expect(tipStaffStatus(log(), null, NOW)).toBe('QUIET')
  })

  it('shows what stops texts before anything else', () => {
    const paused = { status: 'PAUSED' as const }
    expect(tipStaffStatus(log(paused), '2027-06-15', NOW)).toBe('PAUSED')
    expect(tipStaffStatus(log({ ...paused, optedOutAt: NOW }), '2027-06-15', NOW)).toBe('STOPPED')
  })

  it('is invited only until something is logged', () => {
    const invited = log({ status: 'INVITED', consentAt: null })
    expect(tipStaffStatus(invited, null, NOW)).toBe('INVITED')
    expect(tipStaffStatus(invited, '2027-06-15', NOW)).toBe('ACTIVE')
  })
})
