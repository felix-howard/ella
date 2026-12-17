import { describe, expect, it } from 'vitest'
import type { TipStaffEntry, TipStaffLog } from '../../lib/tip-log-api'
import { canChangeDay, dayToAdd, listDays } from './tip-day-rows'

const entry = (date: string, workplaceId = 'w1') => ({ date, workplaceId }) as TipStaffEntry
const month = (missingDays: string[]) => ({ month: '2026-12', missingDays }) as TipStaffLog['month']

describe('listDays', () => {
  it('mixes logged and missing days, latest first, and leaves out other months', () => {
    const rows = listDays({
      entries: [
        entry('2026-12-01'),
        entry('2026-12-03'),
        entry('2026-12-03', 'w2'),
        entry('2027-01-01'),
      ],
      month: month(['2026-12-02']),
    })
    expect(rows.map(({ date, entry: logged }) => [date, logged?.workplaceId])).toEqual([
      ['2026-12-03', 'w1'],
      ['2026-12-03', 'w2'],
      ['2026-12-02', undefined],
      ['2026-12-01', 'w1'],
    ])
  })
})

describe('canChangeDay', () => {
  const limits = { editableFrom: '2025-01-01', today: '2026-12-17', lockedYears: [2025] }
  it.each([
    ['2026-12-17', true],
    ['2026-01-01', true],
    ['2026-12-18', false],
    ['2025-06-01', false],
    ['2024-12-31', false],
    ['', false],
  ])('%s -> %s', (date, expected) => expect(canChangeDay(limits, date)).toBe(expected))
})

describe('dayToAdd', () => {
  it('suggests the last missing day, then today, then the first of an older month', () => {
    expect(dayToAdd({ month: month(['2026-12-02', '2026-12-09']), logDate: '2026-12-17' })).toBe(
      '2026-12-09'
    )
    expect(dayToAdd({ month: month([]), logDate: '2026-12-17' })).toBe('2026-12-17')
    expect(dayToAdd({ month: month([]), logDate: '2027-01-02' })).toBe('2026-12-01')
  })
})
