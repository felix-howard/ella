/**
 * One year of a tip log as a whole: what the tech looks at before signing, what the
 * files say, and which signatures it has or had.
 */
import type { Prisma, TipEntry, TipLog, TipYear } from '@ella/db'
import { prisma } from '../../lib/db'
import { addDays, localToday, textToday, workDateToDb, type WorkDate } from './tip-dates'
import { moneyStrings, type MoneyTotals } from './tip-page-view'
import {
  missingDays,
  onTimeLogging,
  trackedFrom,
  yearTotals,
  type OnTimeLogging,
  type TipYearTotals,
} from './tip-totals'
import {
  isSignableYear,
  signatureOf,
  tipEntriesHash,
  type TipYearSignature,
} from './tip-year-signature'

export interface TipYearRecord {
  year: number
  entries: TipEntry[]
  totals: TipYearTotals
  /** Names exactly these days; sent back when they are signed */
  version: string
  /** The first day of the log when it starts later than January 1; nothing is missing before */
  startsOn: WorkDate | null
  /** Up to the end of the year, or up to yesterday while it is running */
  missingDays: WorkDate[]
  logging: OnTimeLogging
  /** Only a signature that belongs to these days */
  signature: TipYearSignature | null
}

/** The days of the year and the row with its signature, in the order of the days */
export async function readTipYear(
  db: Prisma.TransactionClient,
  { organizationId, id: tipLogId }: Pick<TipLog, 'organizationId' | 'id'>,
  year: number
): Promise<{ entries: TipEntry[]; tipYear: TipYear | null }> {
  // One after the other: inside a transaction there is only one connection
  const entries = await db.tipEntry.findMany({
    where: {
      organizationId,
      tipLogId,
      workDate: { gte: workDateToDb(`${year}-01-01`), lte: workDateToDb(`${year}-12-31`) },
    },
    orderBy: [{ workDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  })
  const tipYear = await db.tipYear.findUnique({ where: { tipLogId_year: { tipLogId, year } } })
  return { entries, tipYear }
}

export async function loadTipYear(
  log: TipLog,
  year: number,
  now: Date = new Date()
): Promise<TipYearRecord> {
  const { organizationId, id: tipLogId, timezone } = log
  const [{ entries, tipYear }, first] = await Promise.all([
    readTipYear(prisma, log, year),
    prisma.tipEntry.aggregate({
      where: { organizationId, tipLogId },
      _min: { workDate: true },
    }),
  ])
  const version = tipEntriesHash(entries)
  const signature = signatureOf(tipYear)

  const trackedSince = trackedFrom(log.createdAt, first._min.workDate, timezone)
  const [firstDay, lastDay] = [`${year}-01-01`, `${year}-12-31`]
  const startsOn = trackedSince > firstDay ? trackedSince : null
  const logDate = textToday(now, timezone)
  // On the last day everything should be there, also that day itself
  const lastExpected = logDate >= lastDay ? lastDay : addDays(logDate, -1)
  return {
    year,
    entries,
    totals: yearTotals(entries, year),
    version,
    startsOn,
    missingDays: missingDays(entries, startsOn ?? firstDay, lastExpected),
    logging: onTimeLogging(entries, timezone),
    signature: signature?.signedEntriesHash === version ? signature : null,
  }
}

/** What the tech sees before signing. Anyone with the link sees it, like the page itself. */
export interface TipYearReview extends MoneyTotals {
  year: number
  months: (MoneyTotals & { month: number })[]
  /** When the log starts later than January 1 */
  startsOn: WorkDate | null
  missingDays: WorkDate[]
  loggedDays: number
  version: string
}

export type TipYearReviewResult =
  | { status: 'OK'; review: TipYearReview }
  | { status: 'INVALID_YEAR' | 'NOTHING_TO_SIGN' }

export async function loadTipYearReview(
  log: TipLog,
  year: number,
  now: Date = new Date()
): Promise<TipYearReviewResult> {
  if (!isSignableYear(year, localToday(now, log.timezone))) return { status: 'INVALID_YEAR' }
  const { totals, startsOn, missingDays, logging, version } = await loadTipYear(log, year, now)
  if (totals.total.isZero()) return { status: 'NOTHING_TO_SIGN' }
  return {
    status: 'OK',
    review: {
      year,
      ...moneyStrings(totals),
      months: totals.months.map((item) => ({ month: item.month, ...moneyStrings(item) })),
      startsOn,
      missingDays,
      loggedDays: logging.loggedDays,
      version,
    },
  }
}

/** A signature that stopped counting, because somebody changed a day */
export interface TipFormerSignature {
  signedName: string
  signedOn: WorkDate
  clearedOn: WorkDate
  clearedSource: Prisma.TipYearFormerSignatureGetPayload<object>['clearedSource']
  clearedByName: string | null
}

export interface TipYearSignatures {
  current: { signedName: string; signedOn: WorkDate } | null
  former: TipFormerSignature[]
}

const MAX_FORMER_SIGNATURES = 20

/** For staff, latest first */
export async function loadTipYearSignatures(
  { id: tipLogId, timezone }: Pick<TipLog, 'id' | 'timezone'>,
  year: number
): Promise<TipYearSignatures> {
  const tipYear = await prisma.tipYear.findUnique({
    where: { tipLogId_year: { tipLogId, year } },
    include: {
      formerSignatures: {
        orderBy: [{ clearedAt: 'desc' }, { id: 'desc' }],
        take: MAX_FORMER_SIGNATURES,
        include: { clearedByStaff: { select: { name: true } } },
      },
    },
  })
  const current = signatureOf(tipYear)
  return {
    current: current && {
      signedName: current.signedName,
      signedOn: localToday(current.signedAt, timezone),
    },
    former: (tipYear?.formerSignatures ?? []).map((item) => ({
      signedName: item.signedName,
      signedOn: localToday(item.signedAt, timezone),
      clearedOn: localToday(item.clearedAt, timezone),
      clearedSource: item.clearedSource,
      clearedByName: item.clearedByStaff?.name ?? null,
    })),
  }
}
