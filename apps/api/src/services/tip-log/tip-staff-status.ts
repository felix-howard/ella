/** How a tip log is doing, as the office sees it. Pure, so that list, filter and page agree. */
import type { TipLog } from '@ella/db'
import { daysBetween, localToday, textToday, type WorkDate } from './tip-dates'

export const TIP_STAFF_STATUSES = ['INVITED', 'ACTIVE', 'QUIET', 'STOPPED', 'PAUSED'] as const
export type TipStaffStatus = (typeof TIP_STAFF_STATUSES)[number]

const QUIET_AFTER_DAYS = 7

/**
 * - STOPPED: the phone said STOP, no texts until START
 * - PAUSED: texts paused by the office
 * - INVITED: has not agreed to texts and has not logged anything
 * - QUIET: nothing logged for 7 days or more
 *
 * Someone who logs on the page without agreeing to texts counts as active.
 */
export function tipStaffStatus(
  log: Pick<TipLog, 'optedOutAt' | 'status' | 'consentAt' | 'createdAt' | 'timezone'>,
  lastEntryDate: WorkDate | null,
  now: Date
): TipStaffStatus {
  if (log.optedOutAt) return 'STOPPED'
  if (log.status === 'PAUSED') return 'PAUSED'
  if (!log.consentAt && !lastEntryDate) return 'INVITED'
  const since = lastEntryDate ?? localToday(log.consentAt ?? log.createdAt, log.timezone)
  return daysBetween(since, textToday(now, log.timezone)) >= QUIET_AFTER_DAYS ? 'QUIET' : 'ACTIVE'
}
