/**
 * API of the personal tip page (/public/tips/:token).
 * Every call answers with the complete page, also after a change.
 */
import type { TipDayValues } from '@ella/shared/tip-log'
import { API_BASE_URL, ApiError, request, requestBlob } from '../../../lib/api-client'

/** Phones in a salon basement can wait forever; better to offer a retry */
const REQUEST_TIMEOUT_MS = 20_000

export type TipLanguage = 'VI' | 'EN'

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

export type TipReportStatus =
  | 'NOT_SHARED'
  /** Opened to share with the numbers of now; nobody knows whether the salon got it */
  | 'SHARED'
  /** Tips were changed after it was opened to share */
  | 'CHANGED'

/** What one salon can be given, with everything the PDF says */
export interface TipReport extends TipTotals {
  workplaceId: string
  /** YYYY-MM, or YYYY for a finished year */
  period: string
  isOver: boolean
  /** Last day in it: today while the month is still running */
  through: string
  yearToDate: TipTotals
  status: TipReportStatus
  /** YYYY-MM-DD */
  sharedOn: string | null
  version: string
  fileName: string
}

export type TipYearTotals = TipTotals & {
  year: number
  months: (TipTotals & { month: number })[]
}

/** A year the tech can sign, or has signed */
export interface TipYearSignature {
  year: number
  /** From December 31 on; before that only for who no longer works */
  isYearOver: boolean
  signedName: string | null
  /** YYYY-MM-DD */
  signedOn: string | null
  /** Was signed, and changed afterwards */
  isOutdated: boolean
}

/** Everything to look at before signing */
export interface TipYearReview extends TipYearTotals {
  /** When the log starts later than January 1; YYYY-MM-DD */
  startsOn: string | null
  missingDays: string[]
  loggedDays: number
  /** Names exactly these days */
  version: string
}

export interface TipYearSigning {
  version: string
  signedName: string
  signaturePngDataUrl: string
  hasStoppedWorking: boolean
}

export type TipYearFileFormat = 'xlsx' | 'pdf'

/** One report in the version that is on screen */
export type TipReportTarget = Pick<TipReport, 'workplaceId' | 'period' | 'version'>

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
  year: TipYearTotals
  /** Of this year and last year, latest first */
  reports: TipReport[]
  /** Of this year and last year, latest first */
  signatures: TipYearSignature[]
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

const pathOf = (token: string, path: string) => `/public/tips/${encodeURIComponent(token)}${path}`

async function withTimeout<T>(run: (options: RequestInit) => Promise<T>): Promise<T> {
  const timeout = new AbortController()
  const timer = setTimeout(() => timeout.abort(), REQUEST_TIMEOUT_MS)
  try {
    return await run({ signal: timeout.signal, referrerPolicy: 'no-referrer' })
  } finally {
    clearTimeout(timer)
  }
}

async function call(
  token: string,
  path: string,
  month: string | null,
  method = 'GET',
  body?: object,
  extra?: RequestInit
): Promise<TipPageData> {
  const query = month ? `?month=${month}` : ''
  const { data } = await withTimeout((options) =>
    request<{ data: TipPageData }>(pathOf(token, path) + query, {
      ...options,
      ...extra,
      method,
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
  )
  return data
}

const reportPath = (token: string, { period }: TipReportTarget, path: string) =>
  pathOf(token, `/reports/${encodeURIComponent(period)}${path}`)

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

  /** The PDF of exactly this version, or a refusal when the numbers changed */
  getReportPdf(token: string, target: TipReportTarget): Promise<Blob> {
    const { workplaceId, version } = target
    const query = new URLSearchParams({ workplaceId, version })
    return withTimeout((options) =>
      requestBlob(`${reportPath(token, target, '/pdf')}?${query}`, options)
    )
  },

  /** For the browser itself to download, with the numbers of now */
  reportDownloadUrl(token: string, target: TipReportTarget): string {
    const query = new URLSearchParams({ workplaceId: target.workplaceId })
    return `${API_BASE_URL}${reportPath(token, target, '/pdf')}?${query}`
  },

  /** Remembers that this version was opened to share */
  recordShare: (
    token: string,
    month: string | null,
    { period, workplaceId, version }: TipReportTarget
  ) =>
    call(
      token,
      `/reports/${encodeURIComponent(period)}/shares`,
      month,
      'POST',
      { workplaceId, version },
      // Arrives also when the phone has switched to the app that was chosen
      { keepalive: true }
    ),

  async getYear(token: string, year: number): Promise<TipYearReview> {
    const { data } = await withTimeout((options) =>
      request<{ data: TipYearReview }>(pathOf(token, `/years/${year}`), options)
    )
    return data
  },

  /** Signs exactly the version that was on screen */
  signYear: (token: string, month: string | null, year: number, signing: TipYearSigning) =>
    call(token, `/years/${year}/signature`, month, 'POST', { ...signing, isConfirmed: true }),

  /** For the browser itself to download, with the numbers of now */
  yearDownloadUrl: (token: string, year: number, format: TipYearFileFormat): string =>
    `${API_BASE_URL}${pathOf(token, `/years/${year}/${format}`)}`,

  /** Only for a salon without a name */
  nameWorkplace: (token: string, month: string | null, workplaceId: string, name: string) =>
    call(token, `/workplaces/${encodeURIComponent(workplaceId)}/name`, month, 'PUT', { name }),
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
