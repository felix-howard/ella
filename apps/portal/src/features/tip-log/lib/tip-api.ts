/**
 * API of the personal tip page (/public/tips/:token).
 * Every call answers with the complete page, also after a change.
 */
import { ApiError, request } from '../../../lib/api-client'

/** Phones in a salon basement can wait forever; better to offer a retry */
const REQUEST_TIMEOUT_MS = 20_000

export type TipLanguage = 'VI' | 'EN'

/** Amounts are exact decimal strings such as "45.00" */
export interface TipDayValues {
  cashAmount: string
  cardAmount: string
  isDayOff: boolean
  note: string | null
}

export interface TipEntry extends TipDayValues {
  /** YYYY-MM-DD */
  date: string
  workplaceId: string
  total: string
}

export interface TipTotals {
  cash: string
  card: string
  total: string
}

export interface TipWorkplace {
  id: string
  name: string | null
  isActive: boolean
}

export type TipReminderState = 'STOPPED' | 'NOT_ACCEPTED' | 'PAUSED_BY_OFFICE' | 'OFF' | 'ON'

export interface TipPageData {
  displayName: string
  language: TipLanguage
  reminders: { state: TipReminderState; time: string }
  /** Calendar date in the tech's timezone, whatever the phone says */
  today: string
  /** The day to log now: the evening before until 4 AM */
  logDate: string
  /** YYYY-MM */
  firstMonth: string
  lastMonth: string
  lockedYears: number[]
  /** Also former ones */
  workplaces: TipWorkplace[]
  /** Entries of the shown month and of `logDate` */
  entries: TipEntry[]
  month: TipTotals & { month: string; missingDays: string[] }
  year: TipTotals & { year: number; months: (TipTotals & { month: number })[] }
}

/** The day to change, with what the page showed (null: an empty day) */
export interface TipDayTarget {
  date: string
  workplaceId: string
  expected: TipDayValues | null
}

export interface TipSettings {
  language?: TipLanguage
  reminderTime?: string
  reminderEnabled?: boolean
}

async function call(
  token: string,
  path: string,
  month: string | null,
  method = 'GET',
  body?: object
): Promise<TipPageData> {
  const query = month ? `?month=${month}` : ''
  const timeout = new AbortController()
  const timer = setTimeout(() => timeout.abort(), REQUEST_TIMEOUT_MS)
  try {
    const { data } = await request<{ data: TipPageData }>(
      `/public/tips/${encodeURIComponent(token)}${path}${query}`,
      {
        method,
        signal: timeout.signal,
        referrerPolicy: 'no-referrer',
        ...(body ? { body: JSON.stringify(body) } : {}),
      }
    )
    return data
  } finally {
    clearTimeout(timer)
  }
}

/** `month` is the month on screen (YYYY-MM), null for the current one */
export const tipApi = {
  getPage: (token: string, month: string | null) => call(token, '', month),

  saveDay(
    token: string,
    month: string | null,
    { date, workplaceId, expected }: TipDayTarget,
    values: TipDayValues
  ) {
    const { isDayOff, cashAmount, cardAmount, note } = values
    return call(token, `/entries/${date}`, month, 'PUT', {
      workplaceId,
      expected,
      ...(isDayOff ? { isDayOff, note } : { isDayOff, cashAmount, cardAmount, note }),
    })
  },

  deleteDay: (token: string, month: string | null, { date, workplaceId, expected }: TipDayTarget) =>
    call(token, `/entries/${date}`, month, 'DELETE', { workplaceId, expected }),

  updateSettings: (token: string, month: string | null, settings: TipSettings) =>
    call(token, '/settings', month, 'PATCH', settings),

  acceptReminders: (token: string, month: string | null) => call(token, '/accept', month, 'POST'),
}

export type TipFailure =
  | { type: 'deadLink' }
  /** The day was changed meanwhile; `current` is what it holds now (null: nothing) */
  | { type: 'changed'; current: TipDayValues | null }
  /** The same request would be refused again */
  | { type: 'refused'; code: string }
  /** The answer is missing: the change may or may not have been saved */
  | { type: 'unanswered' }

export function describeFailure(error: unknown): TipFailure {
  if (!(error instanceof ApiError)) return { type: 'unanswered' }
  const { status, code, details } = error
  if (status === 404) return { type: 'deadLink' }
  if (code === 'TIP_DAY_CHANGED') {
    const current = (details as { current?: TipDayValues | null } | undefined)?.current ?? null
    return { type: 'changed', current }
  }
  const isRefusal = status >= 400 && status < 500 && status !== 429
  return isRefusal ? { type: 'refused', code } : { type: 'unanswered' }
}

/** Unknown or replaced link */
export const isDeadLink = (error: unknown) => describeFailure(error).type === 'deadLink'
