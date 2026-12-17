/**
 * The tip log list of the office. Statuses and missing days depend on the clock
 * of each tech, so the logs are read once in a light form and sorted out here;
 * only the shown page gets totals. The number of queries never grows with the list.
 */
import { Prisma } from '@ella/db'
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
import { toPlainName } from './tip-sms-format'
import { TIP_STAFF_STATUSES, tipStaffStatus, type TipStaffStatus } from './tip-staff-status'
import { missingDays, sumTips, trackedFrom } from './tip-totals'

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
}

export interface TipList {
  rows: TipListRow[]
  total: number
  /** Of everything that matches the search, whatever status is chosen */
  counts: Record<TipStaffStatus, number>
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
  const details = await loadPageDetails(organizationId, shown)

  return {
    total: chosen.length,
    counts,
    rows: shown.map(({ log, phone, today, monthStart, firstEntry, lastEntryDate, staffStatus }) => {
      const trackedSince = trackedFrom(log.createdAt, firstEntry, log.timezone)
      const month = today.slice(0, 7)
      const year = String(yearOf(today))
      const sums = details.sums.filter((sum) => sum.tipLogId === log.id)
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
          ...moneyStrings(sumTips(sums.filter((sum) => sum.month === month))),
          missingDays: missingDays(
            details.loggedDays.filter((day) => day.tipLogId === log.id),
            trackedSince > monthStart ? trackedSince : monthStart,
            addDays(today, -1)
          ).length,
        },
        year: {
          year: yearOf(today),
          ...moneyStrings(sumTips(sums.filter((sum) => sum.month.startsWith(year)))),
        },
      }
    }),
  }
}

interface MonthSum {
  tipLogId: string
  /** YYYY-MM */
  month: string
  cashAmount: Prisma.Decimal
  cardAmount: Prisma.Decimal
}

/** One query for all totals and one for all logged days of the shown page */
async function loadPageDetails(
  organizationId: string,
  shown: { log: { id: string }; today: WorkDate; monthStart: WorkDate }[]
): Promise<{ sums: MonthSum[]; loggedDays: { tipLogId: string; workDate: Date }[] }> {
  if (shown.length === 0) return { sums: [], loggedDays: [] }
  const ids = shown.map(({ log }) => log.id)
  // Around midnight techs in different zones can be in different months and years
  const earliest = (dates: WorkDate[]) => dates.reduce((a, b) => (a < b ? a : b))
  const firstYear = yearOf(earliest(shown.map(({ today }) => today)))
  const [sums, loggedDays] = await Promise.all([
    prisma.$queryRaw<MonthSum[]>`
      SELECT "tipLogId", to_char("workDate", 'YYYY-MM') AS "month",
        SUM("cashAmount") AS "cashAmount", SUM("cardAmount") AS "cardAmount"
      FROM "TipEntry"
      WHERE "organizationId" = ${organizationId}
        AND "tipLogId" IN (${Prisma.join(ids)})
        AND "workDate" >= ${`${firstYear}-01-01`}::date
      GROUP BY 1, 2
    `,
    prisma.tipEntry.findMany({
      where: {
        organizationId,
        tipLogId: { in: ids },
        workDate: { gte: workDateToDb(earliest(shown.map(({ monthStart }) => monthStart))) },
      },
      select: { tipLogId: true, workDate: true },
    }),
  ])
  return { sums, loggedDays }
}
