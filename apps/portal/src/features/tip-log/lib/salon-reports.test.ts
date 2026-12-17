import { describe, expect, it } from 'vitest'
import { countOpenMonths, findReport, nextReport } from './salon-reports'
import type { TipReport, TipReportStatus } from './tip-api'

const report = (
  period: string,
  status: TipReportStatus = 'NOT_SHARED',
  workplaceId = 'a',
  isOver = true
) => ({ workplaceId, period, status, isOver }) as TipReport

describe('reports for a salon', () => {
  it('starts with the latest finished month that the salon still needs', () => {
    const running = report('2027-02', 'NOT_SHARED', 'a', false)
    const reports = [running, report('2027-01', 'SHARED'), report('2026-12'), report('2026')]
    expect(nextReport(reports)?.period).toBe('2026-12')
    expect(nextReport([running, report('2027-01', 'SHARED')])).toBe(running)
    expect(nextReport([])).toBeUndefined()
  })

  it('starts with the year when tips of a shared year changed', () => {
    const reports = [report('2026-12', 'CHANGED'), report('2026', 'CHANGED')]
    expect(nextReport(reports)?.period).toBe('2026')
  })

  it('keeps the chosen report, and stays at its salon when it is gone', () => {
    const reports = [report('2027-01'), report('2027-01', 'SHARED', 'b'), report('2026-12')]
    expect(findReport(reports, { workplaceId: 'a', period: '2026-12' })).toBe(reports[2])
    expect(findReport(reports, { workplaceId: 'b', period: '2026-12' })).toBe(reports[1])
    expect(findReport(reports, { workplaceId: 'gone', period: '2027-01' })).toBe(reports[0])
    expect(findReport(reports, null)).toBe(reports[0])
  })

  it('counts a month once, and neither years nor the running month', () => {
    expect(
      countOpenMonths([
        report('2027-02', 'NOT_SHARED', 'a', false),
        report('2027-01'),
        report('2027-01', 'CHANGED', 'b'),
        report('2026-12', 'SHARED'),
        report('2026'),
      ])
    ).toBe(1)
  })
})
