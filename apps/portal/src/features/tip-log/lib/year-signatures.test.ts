import { describe, expect, it } from 'vitest'
import type { TipYearSignature } from './tip-api'
import { isSignedYear, signaturesInOrder, yearToAskFor } from './year-signatures'

const item = (year: number, changed: Partial<TipYearSignature> = {}): TipYearSignature => ({
  year,
  isYearOver: false,
  signedName: null,
  signedOn: null,
  isOutdated: false,
  ...changed,
})
const signed = { signedName: 'Lan Nguyen', signedOn: '2028-01-03' }

describe('years to sign', () => {
  it('puts the year that is over first', () => {
    const signatures = [item(2028), item(2027, { isYearOver: true })]
    expect(signaturesInOrder({ signatures }).map(({ year }) => year)).toEqual([2027, 2028])
  })

  it('asks for a finished year once its last day can be logged no more as today', () => {
    const signatures = [item(2027, { isYearOver: true })]
    expect(yearToAskFor({ signatures, logDate: '2027-12-31' })).toBeUndefined()
    expect(yearToAskFor({ signatures, logDate: '2028-01-01' })?.year).toBe(2027)
  })

  it('asks again whenever a signed year was changed, and never for the running year', () => {
    const early = [item(2027, { isOutdated: true })]
    expect(yearToAskFor({ signatures: early, logDate: '2027-08-10' })?.year).toBe(2027)
    expect(yearToAskFor({ signatures: [item(2027)], logDate: '2027-08-10' })).toBeUndefined()
  })

  it('asks no more after signing', () => {
    const signatures = [item(2027, { isYearOver: true, ...signed })]
    expect(yearToAskFor({ signatures, logDate: '2028-01-04' })).toBeUndefined()
    expect(isSignedYear({ signatures }, 2027)).toBe(true)
    expect(isSignedYear({ signatures }, 2028)).toBe(false)
  })
})
