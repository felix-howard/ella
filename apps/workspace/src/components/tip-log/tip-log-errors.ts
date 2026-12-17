/** What a failed request about a tip log means, in words for staff */
import type { TipDayValues } from '@ella/shared/tip-log'
import i18n from '../../lib/i18n'
import { ApiError } from '../../lib/api-client'

const KNOWN_CODES = new Set([
  'BUSY',
  'CLIENT_NOT_IDENTIFIED',
  'DATE_TOO_OLD',
  'DUPLICATE_NAME',
  'FUTURE_DATE',
  'INVALID_AMOUNT',
  'INVALID_NAME',
  'INVALID_PHONE',
  'INVALID_REASON',
  'INVALID_REMINDER_TIME',
  'INVALID_TIMEZONE',
  'INVALID_YEAR',
  'LAST_WORKPLACE',
  'NETWORK_ERROR',
  'NOTHING_LOGGED',
  'NOTE_TOO_LONG',
  'NOT_FOUND',
  'NO_TIP_NUMBER',
  'OPTED_OUT',
  'PAUSED',
  'PHONE_CHANGED',
  'SALON_NAME_MISSING',
  'SENT_RECENTLY',
  'TEXT_NOT_SENT',
  'TIMEOUT',
  'TIP_DAY_CHANGED',
  'TIP_REPORT_NOT_FOUND',
  'TOO_MANY_INVITATIONS',
  'TOO_MANY_WORKPLACES',
  'WORKPLACE_INACTIVE',
  'YEAR_LOCKED',
])

export function tipLogProblemText(code: string | undefined): string {
  return i18n.t(`tipLog.error.${code && KNOWN_CODES.has(code) ? code : 'UNKNOWN'}`)
}

export function tipLogErrorText(error: unknown): string {
  return tipLogProblemText(error instanceof ApiError ? error.code : undefined)
}

/** The day as it is now, when somebody changed it while staff were typing; undefined for other errors */
export function changedDay(error: unknown): TipDayValues | null | undefined {
  if (!(error instanceof ApiError) || error.code !== 'TIP_DAY_CHANGED') return undefined
  const payload = error.payload as { details?: { current?: TipDayValues | null } } | undefined
  return payload?.details?.current ?? null
}
