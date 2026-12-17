import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TFunction } from 'i18next'
import {
  formatMoment,
  isCompletePhone,
  timezoneOptions,
  usPhoneInput,
  workplaceLabel,
} from './tip-log-labels'

describe('usPhoneInput', () => {
  it.each([
    ['+1 713 555 0147', '(713) 555-0147'],
    ['17135550147', '(713) 555-0147'],
    ['7135550147', '(713) 555-0147'],
    ['1', ''],
    ['713', '(713'],
    ['', ''],
  ])('%s -> %s', (typed, shown) => expect(usPhoneInput(typed)).toBe(shown))

  it('knows when the number is complete', () => {
    expect(isCompletePhone(usPhoneInput('+17135550147'))).toBe(true)
    expect(isCompletePhone(usPhoneInput('713555014'))).toBe(false)
  })
})

describe('timezoneOptions', () => {
  it('offers the zones of the US once, plus the current one when it is another', () => {
    const us = timezoneOptions('America/Chicago', 'en')
    expect(us.filter(({ value }) => value === 'America/Chicago')).toHaveLength(1)
    expect(us.find(({ value }) => value === 'America/Chicago')?.label).toBe(
      'Central Time (Chicago)'
    )
    const other = timezoneOptions('America/Boise', 'en')
    expect(other).toHaveLength(us.length + 1)
    expect(other[0].value).toBe('America/Boise')
  })
})

describe('formatMoment', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('uses the clock of the reader', () => {
    const iso = '2026-12-18T04:30:00.000Z'
    vi.stubEnv('TZ', 'America/Chicago')
    expect(formatMoment(iso, 'en')).toMatch(/Dec 17, 2026.*10:30\sPM/)
    vi.stubEnv('TZ', 'America/New_York')
    expect(formatMoment(iso, 'en')).toMatch(/Dec 17, 2026.*11:30\sPM/)
  })
})

describe('workplaceLabel', () => {
  it('names a salon without a name by its place in the list', () => {
    const t = ((key: string, { number }: { number: number }) => `${key} ${number}`) as TFunction
    const salons = [
      { id: 'a', name: 'Queen Nails', isActive: true },
      { id: 'b', name: null, isActive: true },
    ]
    expect(workplaceLabel(salons, 'a', t)).toBe('Queen Nails')
    expect(workplaceLabel(salons, 'b', t)).toBe('tipLog.unnamedSalon 2')
  })
})
