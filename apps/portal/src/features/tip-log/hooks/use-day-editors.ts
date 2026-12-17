/**
 * All days being edited, kept for the whole page: switching the month or the
 * salon, closing a day or a new day starting never drops what was typed.
 */
import { useState } from 'react'
import { describeFailure, type TipDayValues, type TipPageData } from '../lib/tip-api'
import { monthOfDate, yearOfDate } from '../lib/tip-calendar'
import { readDraft, toDayValues } from '../lib/tip-day-draft'
import {
  currentDraft,
  dayOff,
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
  type DayState,
  type TypedFields,
} from '../lib/tip-day-state'
import type { TipPageState } from './use-tip-page'

const keyOf = (date: string, workplaceId: string) => `${date} ${workplaceId}`

export function useDayEditors(
  data: TipPageData,
  page: Pick<TipPageState, 'saveDay' | 'deleteDay'>
) {
  const [states, setStates] = useState<Record<string, DayState>>({})

  const loggedOn = (date: string, workplaceId: string): TipDayValues | null =>
    toDayValues(
      data.entries.find((entry) => entry.date === date && entry.workplaceId === workplaceId)
    )
  const isLoaded = (date: string) => date === data.logDate || monthOfDate(date) === data.month.month

  // The fresh page may show that a change without an answer was saved after all
  const settled = Object.entries(states).map(([key, state]): [string, DayState] => {
    const [date, workplaceId] = key.split(' ')
    return [key, isLoaded(date) ? settle(state, loggedOn(date, workplaceId)) : state]
  })
  if (settled.some(([key, state]) => state !== states[key])) setStates(Object.fromEntries(settled))

  function editor(date: string, workplaceId: string) {
    const key = keyOf(date, workplaceId)
    const logged = loggedOn(date, workplaceId)
    const state = states[key] ?? IDLE_DAY
    const draft = currentDraft(state, logged)
    const { question, problem } = state

    const update = (next: (state: DayState) => DayState) =>
      setStates((all) => ({ ...all, [key]: next(all[key] ?? IDLE_DAY) }))

    async function send(request: DayRequest): Promise<void> {
      // The answers to come are judged by this state, not by what is on screen then
      let sent = startSending(state, request)
      update(() => sent)
      for (let next: DayRequest | undefined = request; next; ) {
        const { change, expected } = next
        try {
          const target = { date, workplaceId, expected }
          await (change ? page.saveDay(target, change) : page.deleteDay(target))
          update(() => finishSending(change))
          return
        } catch (error) {
          const failed = failSending(sent, next, describeFailure(error))
          sent = failed.state
          next = failed.resend
          update(() => sent)
        }
      }
    }

    return {
      ...state,
      draft,
      /** The form is shown for an empty day and while a logged day is being changed */
      isEditing: state.draft !== null || !logged,
      isChangingEntry: draft.expected !== null && state.draft !== null,

      edit: () => update(() => edit(state, logged)),
      type: (fields: TypedFields) => update(() => type(state, logged, fields)),
      cancel: () => update(discard),

      save: () => {
        const read = readDraft(draft)
        if (read.ok) void send({ change: read.values, expected: draft.expected })
        else update(() => ({ ...state, problem: { type: 'draft', code: read.problem } }))
      },
      markDayOff: () => {
        const asked = questionForDayOff(draft)
        if (asked) update(() => ({ ...state, problem: null, question: asked }))
        else void send({ change: dayOff(draft), expected: draft.expected })
      },
      askToDelete: () =>
        update(() => ({
          ...state,
          problem: null,
          question: { reason: 'delete', change: null, expected: draft.expected, added: null },
        })),
      retry: () => {
        if (problem?.type === 'notSent') void send(problem.request)
      },

      confirm: () => {
        if (question) void send({ change: question.change, expected: question.expected })
      },
      confirmAdded: () => {
        if (question?.added) void send({ change: question.added, expected: question.expected })
      },
      /** Leaves the day as it is now */
      decline: () =>
        update((current) =>
          question?.reason === 'changed' ? discard(current) : { ...current, question: null }
        ),
    }
  }

  const unfinishedKeys = Object.keys(states).filter((key) => {
    const [date] = key.split(' ')
    return !data.lockedYears.includes(yearOfDate(date)) && isUnfinished(states[key])
  })

  return {
    editor,
    isUnfinished: (date: string, workplaceId: string) =>
      unfinishedKeys.includes(keyOf(date, workplaceId)),
    unfinishedDates: [...new Set(unfinishedKeys.map((key) => key.split(' ')[0]))].sort(),
  }
}

export type DayEditors = ReturnType<typeof useDayEditors>
export type DayEditor = ReturnType<DayEditors['editor']>
