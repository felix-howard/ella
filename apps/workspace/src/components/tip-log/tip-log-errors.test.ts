import { beforeAll, describe, expect, it, vi } from 'vitest'
import en from '../../locales/en.json'
import i18n from '../../lib/i18n'
import { ApiError } from '../../lib/api-client'
import { changedDay, tipLogErrorText, tipLogProblemText } from './tip-log-errors'

const PREFIX = 'tipLog.error.'
const texts = Object.entries(en as Record<string, string>).filter(([key]) => key.startsWith(PREFIX))

describe('texts for failed requests', () => {
  beforeAll(async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await i18n.changeLanguage('en')
  })

  it.each(texts)('%s has its own text', (key, text) => {
    expect(tipLogProblemText(key.slice(PREFIX.length))).toBe(text)
  })

  it('never shows a technical message', () => {
    const unknown = i18n.t(`${PREFIX}UNKNOWN`)
    expect(tipLogErrorText(new Error('ECONNRESET'))).toBe(unknown)
    expect(tipLogErrorText(new ApiError(500, 'SOMETHING_NEW', 'stack'))).toBe(unknown)
  })
})

describe('changedDay', () => {
  const day = { isDayOff: false, cashAmount: '45.00', cardAmount: '30.00', note: null }
  const conflict = (current: unknown) =>
    new ApiError(409, 'TIP_DAY_CHANGED', '', { details: { current } } as never)

  it('tells a changed day, a deleted day and other errors apart', () => {
    expect(changedDay(conflict(day))).toEqual(day)
    expect(changedDay(conflict(null))).toBeNull()
    expect(changedDay(new ApiError(409, 'YEAR_LOCKED', ''))).toBeUndefined()
    expect(changedDay(new Error('offline'))).toBeUndefined()
  })
})
