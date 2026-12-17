/**
 * The tip log list of the office. Statuses and missing days depend on the clock
 * of each tech, so the logs are read once in a light form and sorted out here;
 * only the shown page gets totals. The number of queries never grows with the list.
 */
import type { Prisma } from '@ella/db'
import { maskPhone } from '../../lib/phone-privacy'
import { prisma } from '../../lib/db'
import {
  addDays,
  monthOf,
  monthRange,
  textToday,
  workDateFromDb,
  workDateToDb,
  yearOf,
  type WorkDate,
} from './tip-dates'
import {
  moneyStrings,
  reminderState,
  type MoneyTotals,
  type TipReminderState,
} from './tip-page-view'
import { loadRecentUse, type RecentUseLog, type TipRecentUse } from './tip-recent-use'
import { toPlainName } from './tip-sms-format'
import { buildTipReports, summarizeTipReports, sumTipMonths } from './tip-report-periods'
import { firstReportYear, loadReportSources } from './tip-salon-report-service'
import { TIP_STAFF_STATUSES, tipStaffStatus, type TipStaffStatus } from './tip-staff-status'
import { missingDays, trackedFrom } from './tip-totals'

const MIN_PHONE_SEARCH_DIGITS = 3
const MAX_SEARCH_LENGTH = 120

export interface TipListRow {
  id: string
  clientId: string
  displayName: string
  phone: string
  status: TipStaffStatus
  reminders: TipReminderState
  lastEntryDate: WorkDate | null
  /** The month and year it is now for the tech */
  month: MoneyTotals & { month: string; missingDays: number }
  year: MoneyTotals & { year: number }
  /** `openMonths`: finished months that some salon has not been given with the numbers of now */
  salonReports: { lastSharedMonth: string | null; openMonths: number }
  /** Null for a tech who was invited but never agreed or logged anything */
  recentUse: TipRecentUse | null
}

export interface TipList {
  rows: TipListRow[]
  total: number
  /** Of everything that matches the search, whatever status is chosen */
  counts: Record<TipStaffStatus, number>
  /** Of the same logs as `counts`, without techs who never started */
  recentUse: TipRecentUse
}

export interface TipListInput {
  organizationId: string
  /** Which clients the viewer may see */
  clientScope: Prisma.ClientWhereInput
  canViewFullPhone: boolean
  search?: string
  status?: TipStaffStatus
  page: number
  limit: number
  now?: Date
}

/** "Đặng Thị Lan" is also found as "dang lan" */
function searchWords(text: string): string[] {
  return toPlainName(text, MAX_SEARCH_LENGTH).toLowerCase().split(' ').filter(Boolean)
}

function matchesSearch(search: string, names: string[], shownPhone: string): boolean {
  const typed = search.trim().toLowerCase()
  const digits = search.replace(/\D/g, '')
  // Only what the viewer can see on screen can be searched
  if (
    digits.length >= MIN_PHONE_SEARCH_DIGITS &&
    /^[\d\s()+.*-]+$/.test(search) &&
    shownPhone.replace(/\D/g, '').includes(digits)
  ) {
    return true
  }
  if (names.some((name) => name.toLowerCase().includes(typed))) return true
  const words = searchWords(search)
  const plainName = searchWords(names.join(' ')).join(' ')
  return words.length > 0 && words.every((word) => plainName.includes(word))
}

export async function loadTipList(input: TipListInput): Promise<TipList> {
  const { organizationId, clientScope, canViewFullPhone, status, now = new Date() } = input
  const search = input.search?.trim()

  const [logs, entryRanges] = await Promise.all([
    prisma.tipLog.findMany({
      where: { organizationId, client: { ...clientScope, organizationId } },
      select: {
        id: true,
        clientId: true,
        displayName: true,
        phone: true,
        timezone: true,
        status: true,
        consentAt: true,
        optedOutAt: true,
        reminderEnabled: true,
        createdAt: true,
        client: { select: { name: true } },
      },
    }),
    prisma.tipEntry.groupBy({
      by: ['tipLogId'],
      where: { organizationId },
      _min: { workDate: true },
      _max: { workDate: true },
    }),
  ])
  const ranges = new Map(entryRanges.map((range) => [range.tipLogId, range]))

  const counts = Object.fromEntries(TIP_STAFF_STATUSES.map((key) => [key, 0])) as TipList['counts']
  const found = logs
    .map((log) => {
      const range = ranges.get(log.id)
      const last = range?._max.workDate
      const lastEntryDate = last ? workDateFromDb(last) : null
      return {
        log,
        phone: canViewFullPhone ? log.phone : maskPhone(log.phone),
        firstEntry: range?._min.workDate ?? null,
        lastEntryDate,
        staffStatus: tipStaffStatus(log, lastEntryDate, now),
      }
    })
    .filter(({ log, phone }) =>
      search ? matchesSearch(search, [log.displayName, log.client.name], phone) : true
    )
  for (const { staffStatus } of found) counts[staffStatus] += 1

  const chosen = found
    .filter(({ staffStatus }) => !status || staffStatus === status)
    .sort(
      (a, b) =>
        a.log.displayName.localeCompare(b.log.displayName, 'vi', { sensitivity: 'base' }) ||
        a.log.id.localeCompare(b.log.id)
    )
  const shown = chosen
    .slice((input.page - 1) * input.limit, input.page * input.limit)
    .map((item) => {
      const today = textToday(now, item.log.timezone)
      const { from } = monthRange(yearOf(today), monthOf(today))
      return { ...item, today, monthStart: from }
    })
  // Nothing is expected of a tech between the invitation and the answer to it
  const started: RecentUseLog[] = found.flatMap(({ log, firstEntry }) => {
    if (log.consentAt) {
      return [{ ...log, startedOn: trackedFrom(log.consentAt, firstEntry, log.timezone) }]
    }
    return firstEntry ? [{ ...log, startedOn: workDateFromDb(firstEntry) }] : []
  })
  const [details, recentUse] = await Promise.all([
    loadPageDetails(organizationId, shown, now),
    loadRecentUse(organizationId, started, now),
  ])

  return {
    total: chosen.length,
    counts,
    recentUse: recentUse.total,
    rows: shown.map(({ log, phone, today, monthStart, firstEntry, lastEntryDate, staffStatus }) => {
      const trackedSince = trackedFrom(log.createdAt, firstEntry, log.timezone)
      const month = today.slice(0, 7)
      const year = String(yearOf(today))
      const isOfLog = (item: { tipLogId: string }) => item.tipLogId === log.id
      const months = details.months.filter(isOfLog)
      const reportYear = firstReportYear(log, now)
      // Around New Year the page is read from the earliest year any of its techs is in
      const isInReports = (period: string) => Number(period.slice(0, 4)) >= reportYear
      const { lastSharedMonth, openMonths } = summarizeTipReports(
        buildTipReports(
          months.filter((item) => isInReports(item.month)),
          details.shares.filter((share) => isOfLog(share) && isInReports(share.period)),
          { timezone: log.timezone, now }
        )
      )
      return {
        id: log.id,
        clientId: log.clientId,
        displayName: log.displayName,
        phone,
        status: staffStatus,
        reminders: reminderState(log),
        lastEntryDate,
        month: {
          month,
          ...moneyStrings(sumTipMonths(months.filter((item) => item.month === month))),
          missingDays: missingDays(
            details.loggedDays.filter(isOfLog),
            trackedSince > monthStart ? trackedSince : monthStart,
            addDays(today, -1)
          ).length,
        },
        year: {
          year: yearOf(today),
          ...moneyStrings(sumTipMonths(months.filter((item) => item.month.startsWith(year)))),
        },
        salonReports: { lastSharedMonth, openMonths: openMonths.length },
        recentUse: recentUse.byLog.get(log.id) ?? null,
      }
    }),
  }
}

/** Totals and reports of the shown page in two queries, its logged days in a third */
async function loadPageDetails(
  organizationId: string,
  shown: { log: { id: string; timezone: string }; monthStart: WorkDate }[],
  now: Date
) {
  if (shown.length === 0) return { months: [], shares: [], loggedDays: [] }
  const ids = shown.map(({ log }) => log.id)
  // Around midnight techs in different zones can be in different months and years
  const firstYear = Math.min(...shown.map(({ log }) => firstReportYear(log, now)))
  const firstMonthStart = shown.map(({ monthStart }) => monthStart).sort()[0]
  const [sources, loggedDays] = await Promise.all([
    loadReportSources(organizationId, ids, firstYear),
    prisma.tipEntry.findMany({
      where: {
        organizationId,
        tipLogId: { in: ids },
        workDate: { gte: workDateToDb(firstMonthStart) },
      },
      select: { tipLogId: true, workDate: true },
    }),
  ])
  return { ...sources, loggedDays }
}
