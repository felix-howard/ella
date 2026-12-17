/**
 * One tip log as staff see it: the page of the tech plus contact, status, where
 * each day came from, and what was changed.
 */
import type { TipLog, TipSource } from '@ella/db'
import { prisma } from '../../lib/db'
import { formatPhoneToE164 } from '../sms/twilio-client'
import {
  isWorkDate,
  localToday,
  monthOf,
  monthRange,
  workDateFromDb,
  workDateToDb,
  yearOf,
  type WorkDate,
} from './tip-dates'
import type { TipEntrySnapshot } from './tip-entry-values'
import { findLastTipInvitation, type LastTipInvitation } from './tip-invitation'
import { loadTipPage, type TipMonth, type TipPageEntry, type TipPageView } from './tip-page-view'
import { summarizeTipReports, type TipReportSummary } from './tip-report-periods'
import { tipLogUrl } from './tip-sms-recording'
import { tipStaffStatus, type TipStaffStatus } from './tip-staff-status'
import { isLoggedOnTime } from './tip-totals'
import { tipYearFileName } from './tip-year-export'
import { loadTipYearSignatures, type TipYearSignatures } from './tip-year-service'

const MAX_HISTORY_ITEMS = 200

export interface TipStaffEntry extends TipPageEntry {
  source: TipSource
  /** Written down more than two days after the work day */
  isLate: boolean
  firstLoggedAt: string
}

export interface TipStaffView extends Omit<TipPageView, 'entries'> {
  id: string
  clientId: string
  /** E.164, unmasked: the route decides what the viewer may see */
  phone: string
  /** The client record has another number, so it was changed on one side only */
  isClientPhoneDifferent: boolean
  timezone: string
  status: TipStaffStatus
  /** Paused by the office; a phone that also said STOP has the status STOPPED */
  isPaused: boolean
  consentAt: string | null
  link: string
  invitation: LastTipInvitation | null
  /** False until the office has a tip number: then only the link can be shared */
  canSendTexts: boolean
  /** Earlier days can be read, but no longer be changed by anybody */
  editableFrom: WorkDate
  lastEntryDate: WorkDate | null
  entries: TipStaffEntry[]
  /** What the salons were given so far */
  salonReports: TipReportSummary
  /** Of the shown year; its files can be made once it has a day */
  yearRecord: TipYearSignatures & { hasDays: boolean; fileName: string }
}

export type TipStaffViewResult =
  | { status: 'OK'; view: TipStaffView }
  | { status: 'INVALID_MONTH' }
  | { status: 'NOT_FOUND' }

export async function loadTipStaffView(
  log: TipLog,
  month?: TipMonth,
  now: Date = new Date()
): Promise<TipStaffViewResult> {
  const { organizationId, id: tipLogId, timezone } = log
  const [owner, range, invitation] = await Promise.all([
    prisma.tipLog.findFirst({
      where: { id: tipLogId, organizationId },
      select: {
        client: { select: { phone: true } },
        organization: { select: { tipPhoneNumber: true } },
      },
    }),
    prisma.tipEntry.aggregate({
      where: { organizationId, tipLogId },
      _min: { workDate: true },
      _max: { workDate: true },
    }),
    findLastTipInvitation(log, now),
  ])
  if (!owner) return { status: 'NOT_FOUND' }

  const firstEntry = range._min.workDate && workDateFromDb(range._min.workDate)
  const page = await loadTipPage(log, month, now, firstEntry ? firstEntry.slice(0, 7) : undefined)
  if (page.status !== 'OK') return page

  const { year } = page.view.year
  const signatures = await loadTipYearSignatures(log, year)
  const lastEntryDate = range._max.workDate && workDateFromDb(range._max.workDate)
  return {
    status: 'OK',
    view: {
      ...page.view,
      id: tipLogId,
      clientId: log.clientId,
      phone: log.phone,
      isClientPhoneDifferent: formatPhoneToE164(owner.client.phone) !== log.phone,
      timezone,
      status: tipStaffStatus(log, lastEntryDate, now),
      isPaused: log.status === 'PAUSED',
      consentAt: log.consentAt?.toISOString() ?? null,
      link: tipLogUrl(log.accessToken),
      invitation,
      canSendTexts: owner.organization.tipPhoneNumber !== null,
      editableFrom: `${yearOf(localToday(now, timezone)) - 1}-01-01`,
      lastEntryDate,
      salonReports: summarizeTipReports(page.reports),
      yearRecord: {
        ...signatures,
        hasDays: page.hasDaysInYear,
        fileName: tipYearFileName(log.displayName, year),
      },
      entries: page.view.entries.map((entry, index) => {
        const row = page.shownRows[index]
        return {
          ...entry,
          source: row.source,
          isLate: !isLoggedOnTime(row, timezone),
          firstLoggedAt: row.firstLoggedAt.toISOString(),
        }
      }),
    },
  }
}

export interface TipHistoryItem {
  id: string
  date: WorkDate
  workplaceId: string
  /** Null when the day was empty before */
  before: TipEntrySnapshot | null
  /** Null when the day was deleted */
  after: TipEntrySnapshot | null
  source: TipSource
  staffName: string | null
  reason: string | null
  changedAt: string
}

/** Every change to the days of one month, latest first. Null for something that is no month. */
export async function loadTipHistory(
  log: Pick<TipLog, 'id'>,
  month: TipMonth
): Promise<{ items: TipHistoryItem[]; hasMore: boolean } | null> {
  const monthStart = `${month}-01`
  if (!isWorkDate(monthStart)) return null
  const { from, to } = monthRange(yearOf(monthStart), monthOf(monthStart))
  const rows = await prisma.tipEntryRevision.findMany({
    where: { tipLogId: log.id, workDate: { gte: workDateToDb(from), lte: workDateToDb(to) } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: MAX_HISTORY_ITEMS + 1,
    include: { actorStaff: { select: { name: true } } },
  })
  return {
    hasMore: rows.length > MAX_HISTORY_ITEMS,
    items: rows.slice(0, MAX_HISTORY_ITEMS).map((row) => ({
      id: row.id,
      date: workDateFromDb(row.workDate),
      workplaceId: row.workplaceId,
      before: row.before as TipEntrySnapshot | null,
      after: row.after as TipEntrySnapshot | null,
      source: row.source,
      staffName: row.actorStaff?.name ?? null,
      reason: row.reason,
      changedAt: row.createdAt.toISOString(),
    })),
  }
}
