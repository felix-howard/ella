import { describe, expect, it } from 'vitest'
import type { TipDayValues } from './tip-api'
import {
  addDayValues,
  draftFromValues,
  draftTotal,
  isUntouchedDraft,
  readDraft,
  toDayValues,
} from './tip-day-draft'

const values = (cashAmount: string, cardAmount: string, note: string | null = null) =>
  ({ cashAmount, cardAmount, isDayOff: false, note }) satisfies TipDayValues
const typed = (cash: string, card: string, note = '') => ({ cash, card, note, expected: null })

describe('a typed day', () => {
  it('counts one empty field as zero, but not two', () => {
    expect(readDraft(typed('45', ''))).toEqual({ ok: true, values: values('45.00', '0.00') })
    expect(readDraft(typed('', '30,5', ' Rain '))).toEqual({
      ok: true,
      values: values('0.00', '30.50', 'Rain'),
    })
    expect(readDraft(typed('0', '0'))).toEqual({ ok: true, values: values('0.00', '0.00') })
    expect(readDraft(typed(' ', '', 'Rain'))).toEqual({ ok: false, problem: 'EMPTY' })
  })

  it('names the field that is wrong and shows no total for it', () => {
    expect(readDraft(typed('x', '30'))).toEqual({ ok: false, problem: 'INVALID_CASH' })
    expect(readDraft(typed('45', '1.200'))).toEqual({ ok: false, problem: 'INVALID_CARD' })
    expect(draftTotal(typed('45', '1.200'))).toBeNull()
    expect(draftTotal(typed('0.10', '0.20'))).toBe('0.30')
  })

  it('remembers the values that were shown when editing started', () => {
    const logged = values('45.00', '30.50', 'Rain')
    const entry = { ...logged, date: '2027-01-05', workplaceId: 'w', total: '75.50' }
    expect(toDayValues(entry)).toEqual(logged)
    const draft = draftFromValues(logged)
    expect(draft).toEqual({ cash: '45', card: '30.50', note: 'Rain', expected: logged })
    expect(isUntouchedDraft(draft)).toBe(true)
    expect(isUntouchedDraft({ ...draft, card: '31' })).toBe(false)
    const dayOff = { ...values('0.00', '0.00'), isDayOff: true }
    expect(draftFromValues(dayOff)).toMatchObject({
      cash: '',
      card: '',
      expected: { isDayOff: true },
    })
    expect(draftFromValues(null).expected).toBeNull()
  })

  it('adds two reports of one day exactly and keeps both notes', () => {
    expect(addDayValues(values('45.10', '30.00', 'Text'), values('0.20', '5.00', 'Page'))).toEqual(
      values('45.30', '35.00', 'Text\nPage')
    )
    expect(addDayValues(values('9999.00', '0.00'), values('1.00', '0.00'))).toBeNull()
    const long = 'x'.repeat(300)
    expect(addDayValues(values('1.00', '0.00', long), values('1.00', '0.00', long))).toBeNull()
  })
})
