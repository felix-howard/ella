/**
 * API of the tip logs for staff (/tip-logs). Every change answers with the complete
 * log, so that the screen never has to add up amounts itself.
 */
import type { TipDayValues } from '@ella/shared/tip-log'
import { request, type Language } from './api-client'

export type TipLogStatus = 'INVITED' | 'ACTIVE' | 'QUIET' | 'STOPPED' | 'PAUSED'
export type TipReminderState = 'STOPPED' | 'NOT_ACCEPTED' | 'PAUSED_BY_OFFICE' | 'OFF' | 'ON'
export type TipSource = 'SMS' | 'PORTAL' | 'STAFF'

/** Exact decimal strings such as "45.00" */
export interface TipTotals {
  cash: string
  card: string
  total: string
}

/** The last 14 days, up to yesterday */
export interface TipRecentUse {
  loggedDays: number
  expectedDays: number
  /** Texts Ella tried to read. On a shared phone it can be unclear whose: then they count for all. */
  texts: number
  understoodTexts: number
}

export interface TipLogListRow {
  id: string
  clientId: string
  displayName: string
  phone: string
  status: TipLogStatus
  reminders: TipReminderState
  /** YYYY-MM-DD */
  lastEntryDate: string | null
  month: TipTotals & { month: string; missingDays: number }
  year: TipTotals & { year: number }
  /** Reports the tech opened to share with a salon, of this year and last year */
  salonReports: { lastSharedMonth: string | null; openMonths: number }
  /** Null for a tech who was invited but never started */
  recentUse: TipRecentUse | null
}

export interface TipLogListResponse {
  data: TipLogListRow[]
  /** For the current search, whatever status is chosen */
  counts: Record<TipLogStatus, number>
  /** Of everybody in `counts` who has started */
  recentUse: TipRecentUse
  pagination: { page: number; limit: number; total: number; totalPages: number }
}

export interface TipSignUpRequest {
  id: string
  phone: string
  requestedAt: string
  /** Not identified: the record of an unknown caller, which needs a name first */
  clients: { id: string; name: string; hasTipLog: boolean; isIdentified: boolean }[]
}

export interface TipWorkplace {
  id: string
  name: string | null
  isActive: boolean
}

export interface TipStaffEntry extends TipDayValues {
  date: string
  workplaceId: string
  total: string
  source: TipSource
  /** Written down more than two days after the work day */
  isLate: boolean
  firstLoggedAt: string
}

/** What the tech can share with one salon */
export interface TipSalonReport extends TipTotals {
  workplaceId: string
  /** YYYY-MM, or YYYY for a finished year */
  period: string
  isOver: boolean
  /** SHARED: the share window was opened; nobody knows whether the salon got it */
  status: 'NOT_SHARED' | 'SHARED' | 'CHANGED'
  /** YYYY-MM-DD */
  sharedOn: string | null
  fileName: string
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

/** A signature that stopped counting, because somebody changed a day */
export interface TipFormerSignature {
  signedName: string
  signedOn: string
  clearedOn: string
  clearedSource: TipSource
  /** Only when staff changed the day */
  clearedByName: string | null
}

export type TipYearFileFormat = 'xlsx' | 'pdf'

export interface TipStaffLog {
  id: string
  clientId: string
  displayName: string
  phone: string
  isClientPhoneDifferent: boolean
  language: Language
  timezone: string
  status: TipLogStatus
  /** Paused by the office; a phone that also said STOP has the status STOPPED */
  isPaused: boolean
  reminders: { state: TipReminderState; time: string }
  consentAt: string | null
  link: string
  /** Last time the current link was texted to the current phone */
  invitation: {
    sentAt: string
    status: 'SENT' | 'DELIVERED' | 'FAILED'
    /** Null when it may be sent again now */
    retryAt: string | null
  } | null
  /** False until the office has a tip number */
  canSendTexts: boolean
  /** Calendar date of the tech */
  today: string
  logDate: string
  firstMonth: string
  lastMonth: string
  editableFrom: string
  lockedYears: number[]
  lastEntryDate: string | null
  /** Former ones last */
  workplaces: TipWorkplace[]
  /** Entries of the shown month and of `logDate` */
  entries: TipStaffEntry[]
  month: TipTotals & { month: string; missingDays: string[] }
  year: TipTotals & { year: number; months: (TipTotals & { month: number })[] }
  /** Of this year and last year, latest first */
  reports: TipSalonReport[]
  /** Open: finished months some salon was not given, or only with old numbers */
  salonReports: { lastSharedMonth: string | null; openMonths: string[] }
  /** Of this year and last year, latest first */
  signatures: TipYearSignature[]
  /** Of the shown year */
  yearRecord: {
    current: { signedName: string; signedOn: string } | null
    /** Latest first */
    former: TipFormerSignature[]
    /** Files can be made once the year has a day */
    hasDays: boolean
    /** Without extension */
    fileName: string
  }
}

/** What to start with for a client without a tip log */
export interface TipLogSetup {
  displayName: string
  phone: string
  language: Language
  timezone: string
  canSendTexts: boolean
  isIdentified: boolean
}

export interface TipHistoryItem {
  id: string
  date: string
  workplaceId: string
  before: TipDayValues | null
  after: TipDayValues | null
  source: TipSource
  staffName: string | null
  reason: string | null
  changedAt: string
}

export interface TipLogSettingsInput {
  phone?: string
  /** Take over the number of the client record */
  useClientPhone?: true
  displayName?: string
  language?: Language
  timezone?: string
  reminderTime?: string
}

export interface EnrollTipLogInput extends Omit<TipLogSettingsInput, 'useClientPhone'> {
  clientId: string
  timezone: string
  workplaceName?: string
  sendInvitation: boolean
}

export interface EnrollTipLogResult {
  tipLog: TipStaffLog
  isNew: boolean
  invitation: { status: 'SENT' | 'FAILED' | 'NOT_FOUND' | 'REJECTED'; code?: string } | null
}

export interface TipDayTarget {
  workplaceId: string
  /** The day as it was shown; null for an empty day */
  expected: TipDayValues | null
  reason: string
}

interface DataResponse<T> {
  success: true
  data: T
}

const id = encodeURIComponent

async function change<T = TipStaffLog>(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  month?: string,
  body?: object
): Promise<T> {
  const { data } = await request<DataResponse<T>>(`/tip-logs${path}`, {
    method,
    params: { month },
    ...(body ? { body: JSON.stringify(body) } : {}),
    retries: 0,
  })
  return data
}

/** `month` is the one on screen: the answer shows it again */
export const tipLogApi = {
  list: (params: { page: number; limit: number; search?: string; status?: TipLogStatus }) =>
    request<TipLogListResponse>('/tip-logs', { params }),

  signUps: async () => (await request<{ data: TipSignUpRequest[] }>('/tip-logs/sign-ups')).data,

  getForClient: async (clientId: string, month?: string) => {
    const { data } = await request<
      DataResponse<{ tipLog: TipStaffLog; setup: null } | { tipLog: null; setup: TipLogSetup }>
    >(`/tip-logs/clients/${id(clientId)}`, { params: { month } })
    return data
  },

  history: async (logId: string, month: string) => {
    const { data } = await request<DataResponse<{ items: TipHistoryItem[]; hasMore: boolean }>>(
      `/tip-logs/${id(logId)}/history`,
      { params: { month } }
    )
    return data
  },

  /** With the numbers of now */
  reportPdf: (
    logId: string,
    { workplaceId, period }: Pick<TipSalonReport, 'workplaceId' | 'period'>
  ) =>
    request<Blob>(`/tip-logs/${id(logId)}/reports/${id(period)}/pdf`, {
      params: { workplaceId },
      responseType: 'blob',
    }),

  /** The whole year with the numbers of now */
  yearFile: (logId: string, year: number, format: TipYearFileFormat) =>
    request<Blob>(`/tip-logs/${id(logId)}/years/${year}/${format}`, { responseType: 'blob' }),

  enroll: (input: EnrollTipLogInput) => change<EnrollTipLogResult>('POST', '', undefined, input),

  updateSettings: (logId: string, settings: TipLogSettingsInput, month: string) =>
    change('PATCH', `/${id(logId)}`, month, settings),

  pause: (logId: string, month: string) => change('POST', `/${id(logId)}/pause`, month),
  resume: (logId: string, month: string) => change('POST', `/${id(logId)}/resume`, month),
  replaceLink: (logId: string, month: string) =>
    change('POST', `/${id(logId)}/replace-link`, month),
  invite: (logId: string, month: string) => change('POST', `/${id(logId)}/invite`, month),

  saveDay: (
    logId: string,
    date: string,
    { target, values }: { target: TipDayTarget; values: TipDayValues },
    month: string
  ) => {
    const { isDayOff, note, cashAmount, cardAmount } = values
    const day = isDayOff ? { isDayOff, note } : { isDayOff, note, cashAmount, cardAmount }
    return change('PUT', `/${id(logId)}/entries/${id(date)}`, month, { ...target, ...day })
  },

  deleteDay: (logId: string, date: string, target: TipDayTarget, month: string) =>
    change('DELETE', `/${id(logId)}/entries/${id(date)}`, month, target),

  addWorkplace: (logId: string, name: string, month: string) =>
    change('POST', `/${id(logId)}/workplaces`, month, { name }),

  updateWorkplace: (
    logId: string,
    workplaceId: string,
    input: { name?: string; isActive?: boolean },
    month: string
  ) => change('PATCH', `/${id(logId)}/workplaces/${id(workplaceId)}`, month, input),

  setYearLock: (logId: string, year: number, isLocked: boolean, month: string) =>
    change(isLocked ? 'PUT' : 'DELETE', `/${id(logId)}/years/${year}/lock`, month),
}
