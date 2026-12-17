/**
 * Editing one day at one salon, as plain state changes: what is typed, what still
 * needs a yes, what went wrong. Nothing here is lost when the form leaves the
 * screen; typed values stay until they are saved or cancelled.
 */
import {
  addDayValues,
  type DayDraft,
  draftFromValues,
  type DraftProblem,
  isBlankDraft,
  isSameDay,
  isUntouchedDraft,
  type TipDayValues,
} from '@ella/shared/tip-log'
import type { TipFailure } from './tip-api'

/** New values for the day, or null to empty it */
export type DayChange = TipDayValues | null

/** A change together with what the tech saw before agreeing to it */
export interface DayRequest {
  change: DayChange
  expected: TipDayValues | null
}

/** Asked before recorded or typed tips are replaced or dropped */
export interface DayQuestion extends DayRequest {
  /**
   * - `changed`: somebody else, for example a text, changed the day meanwhile
   * - `dayOff`: the day has tips; `typed`: tips are typed but not saved
   */
  reason: 'changed' | 'dayOff' | 'typed' | 'delete'
  /** Both together; only when the tech thought that the day was still empty */
  added: TipDayValues | null
}

export type DayProblem =
  | { type: 'draft'; code: DraftProblem }
  | { type: 'refused'; code: string }
  /** No answer. Sending `request` again is safe, also when it did arrive */
  | { type: 'notSent'; request: DayRequest }

export interface DayState {
  draft: DayDraft | null
  question: DayQuestion | null
  problem: DayProblem | null
  isSaving: boolean
  justSaved: 'saved' | 'deleted' | null
  /** Changes that never got an answer: when the day holds one of them now, it was ours */
  unanswered: DayChange[]
}

export const IDLE_DAY: DayState = {
  draft: null,
  question: null,
  problem: null,
  isSaving: false,
  justSaved: null,
  unanswered: [],
}

export type TypedFields = Partial<Pick<DayDraft, 'cash' | 'card' | 'note'>>

export const currentDraft = (state: DayState, logged: TipDayValues | null): DayDraft =>
  state.draft ?? draftFromValues(logged)

export function type(state: DayState, logged: TipDayValues | null, fields: TypedFields): DayState {
  const draft = { ...currentDraft(state, logged), ...fields }
  return {
    ...state,
    draft: draft.expected === null && isBlankDraft(draft) ? null : draft,
    problem: null,
    justSaved: null,
  }
}

export const edit = (state: DayState, logged: TipDayValues | null): DayState => ({
  ...state,
  draft: draftFromValues(logged),
  justSaved: null,
})

/** Back to what is logged */
export const discard = (state: DayState): DayState => ({
  ...IDLE_DAY,
  unanswered: state.unanswered,
})

/** What has to be asked before the day becomes a day off; null when nothing is dropped */
export function questionForDayOff(draft: DayDraft): DayQuestion | null {
  const change = dayOff(draft)
  const { expected } = draft
  const ask = (reason: DayQuestion['reason']) => ({ reason, change, expected, added: null })
  if (expected && !expected.isDayOff) return ask('dayOff')
  return draft.cash.trim() || draft.card.trim() ? ask('typed') : null
}

export function dayOff({ note }: DayDraft): TipDayValues {
  return { cashAmount: '0.00', cardAmount: '0.00', isDayOff: true, note: note.trim() || null }
}

/**
 * While `request` is on its way. When it replaces newer values than the tech typed
 * on, the form follows, so that saving again after a lost answer means the same.
 */
export function startSending(state: DayState, { change, expected }: DayRequest): DayState {
  const draft = change && !change.isDayOff ? { ...draftFromValues(change), expected } : state.draft
  return { ...state, draft, question: null, problem: null, justSaved: null, isSaving: true }
}

export const finishSending = (change: DayChange): DayState => ({
  ...IDLE_DAY,
  justSaved: change ? 'saved' : 'deleted',
})

/**
 * `resend` is set when the day was changed by our own earlier request whose answer
 * got lost. That is no news to the tech: the new values simply replace it.
 */
export function failSending(
  state: DayState,
  request: DayRequest,
  failure: TipFailure
): { state: DayState; resend?: DayRequest } {
  const stopped = { ...state, isSaving: false }
  const { change, expected } = request
  switch (failure.type) {
    case 'deadLink':
      return { state: stopped }
    case 'refused':
      return { state: { ...stopped, problem: failure } }
    case 'unanswered':
      return {
        state: {
          ...stopped,
          problem: { type: 'notSent', request },
          unanswered: [...state.unanswered, change],
        },
      }
    case 'changed': {
      const { current } = failure
      const unanswered = state.unanswered.filter((ours) => !isSameDay(current, ours))
      if (unanswered.length < state.unanswered.length) {
        return { state: { ...state, unanswered }, resend: { change, expected: current } }
      }
      const canAdd = !expected && change && !change.isDayOff && current && !current.isDayOff
      const added = canAdd ? addDayValues(current, change) : null
      return {
        state: { ...stopped, question: { reason: 'changed', change, expected: current, added } },
      }
    }
  }
}

/** The page was refreshed and shows that the change without an answer was saved after all */
export function settle(state: DayState, logged: TipDayValues | null): DayState {
  const { problem } = state
  return problem?.type === 'notSent' && isSameDay(logged, problem.request.change)
    ? finishSending(problem.request.change)
    : state
}

/** Something the tech would want to finish, worth pointing at when it is out of sight */
export function isUnfinished({ draft, question, problem, isSaving }: DayState): boolean {
  if (isSaving) return false
  if (question?.reason === 'changed') return true
  if (problem && problem.type !== 'draft') return true
  return draft !== null && !isUntouchedDraft(draft)
}
