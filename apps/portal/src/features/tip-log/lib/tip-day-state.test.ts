import { describe, expect, it } from 'vitest'
import type { TipDayValues } from '@ella/shared/tip-log'
import {
  currentDraft,
  discard,
  edit,
  failSending,
  finishSending,
  IDLE_DAY,
  isUnfinished,
  questionForDayOff,
  settle,
  startSending,
  type,
  type DayRequest,
} from './tip-day-state'

const tips = (cashAmount: string, cardAmount: string): TipDayValues => ({
  cashAmount,
  cardAmount,
  isDayOff: false,
  note: null,
})
const DAY_OFF: TipDayValues = { ...tips('0.00', '0.00'), isDayOff: true }
const OLD = tips('45.00', '0.00')
const NEW = tips('50.00', '0.00')

const send = (request: DayRequest, from = IDLE_DAY) => startSending(from, request)

describe('typing a day', () => {
  it('keeps the day as it was when typing started, also when it is logged meanwhile', () => {
    const state = type(type(IDLE_DAY, null, { cash: '5' }), OLD, { cash: '50' })
    expect(state.draft).toEqual({ cash: '50', card: '', note: '', expected: null })
    expect(currentDraft(IDLE_DAY, OLD).expected).toEqual(OLD)
  })

  it('counts as unfinished only when something is at stake', () => {
    const typed = type(IDLE_DAY, null, { cash: '5' })
    expect(isUnfinished(typed)).toBe(true)
    expect(isUnfinished(type(typed, null, { cash: '' }))).toBe(false)
    expect(isUnfinished(edit(IDLE_DAY, OLD))).toBe(false)
    expect(isUnfinished(type(edit(IDLE_DAY, OLD), OLD, { cash: '' }))).toBe(true)
    expect(isUnfinished(discard(typed))).toBe(false)
    expect(isUnfinished(finishSending(NEW))).toBe(false)
  })

  it('asks before a day off drops logged or typed tips, and keeps the note', () => {
    const draft = currentDraft(IDLE_DAY, null)
    expect(questionForDayOff({ ...draft, note: 'Sick' })).toBeNull()
    expect(questionForDayOff({ ...draft, card: '5', note: ' Sick ' })).toEqual({
      reason: 'typed',
      change: { ...DAY_OFF, note: 'Sick' },
      expected: null,
      added: null,
    })
    expect(questionForDayOff(currentDraft(IDLE_DAY, OLD))?.reason).toBe('dayOff')
    expect(questionForDayOff(currentDraft(IDLE_DAY, DAY_OFF))).toBeNull()
  })
})

describe('sending a day', () => {
  it('keeps the request when there is no answer, and sees that it arrived after all', () => {
    const request = { change: NEW, expected: OLD }
    const { state, resend } = failSending(send(request), request, { type: 'unanswered' })
    expect(resend).toBeUndefined()
    expect(state).toMatchObject({ isSaving: false, problem: { type: 'notSent', request } })
    expect(isUnfinished(state)).toBe(true)
    expect(settle(state, OLD)).toBe(state)
    expect(settle(state, NEW)).toEqual(finishSending(NEW))
  })

  it('replaces its own earlier change without a question when that answer got lost', () => {
    const first = { change: OLD, expected: null }
    const lost = failSending(send(first), first, { type: 'unanswered' }).state
    const second = { change: NEW, expected: null }
    const sent = send(second, type(lost, null, { cash: '50' }))
    const { state, resend } = failSending(sent, second, { type: 'changed', current: OLD })
    expect(resend).toEqual({ change: NEW, expected: OLD })
    expect(state).toMatchObject({ isSaving: true, question: null, unanswered: [] })
  })

  it('recognizes its own change also when a second answer got lost after it', () => {
    const first = { change: OLD, expected: null }
    const lost = failSending(send(first), first, { type: 'unanswered' }).state
    const second = { change: NEW, expected: null }
    const lostAgain = failSending(send(second, lost), second, { type: 'unanswered' }).state
    for (const current of [OLD, NEW]) {
      const retried = failSending(send(second, lostAgain), second, { type: 'changed', current })
      expect(retried.resend).toEqual({ change: NEW, expected: current })
      expect(retried.state.question).toBeNull()
    }
  })

  it('never adds its own lost sum a second time', () => {
    const sum = { change: tips('95.00', '0.00'), expected: OLD }
    const lost = failSending(send(sum), sum, { type: 'unanswered' }).state
    // The form holds the sum now, so that saving again sends the sum and not the part
    expect(lost.draft).toMatchObject({ cash: '95', expected: OLD })
    const again = failSending(send(sum, lost), sum, { type: 'changed', current: sum.change })
    expect(again.resend).toEqual({ change: sum.change, expected: sum.change })
  })

  it('asks when somebody else changed the day, with a sum only for a second report', () => {
    const ask = (request: DayRequest, current: TipDayValues | null) =>
      failSending(send(request), request, { type: 'changed', current }).state.question
    expect(ask({ change: NEW, expected: null }, OLD)).toEqual({
      reason: 'changed',
      change: NEW,
      expected: OLD,
      added: tips('95.00', '0.00'),
    })
    expect(ask({ change: NEW, expected: OLD }, tips('1.00', '0.00'))?.added).toBeNull()
    expect(ask({ change: NEW, expected: null }, DAY_OFF)?.added).toBeNull()
    expect(ask({ change: null, expected: OLD }, NEW)).toMatchObject({ change: null, added: null })
  })

  it('keeps what was typed when the server refuses it', () => {
    const request = { change: NEW, expected: null }
    const { state } = failSending(send(request), request, { type: 'refused', code: 'YEAR_LOCKED' })
    expect(state).toMatchObject({ draft: { cash: '50' }, problem: { code: 'YEAR_LOCKED' } })
  })
})
