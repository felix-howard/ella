/**
 * One guarded transaction around one tip day: validates who and what is asked,
 * takes the locks, and writes the history row that goes with every change.
 */
import { Prisma, type TipEntry, type TipYear } from '@ella/db'
import { prisma } from '../../lib/db'
import {
  checkWorkDate,
  workDateToDb,
  yearOf,
  type WorkDate,
  type WorkDateProblem,
} from './tip-dates'
import type { TipEntrySnapshot } from './tip-entry-values'
import { lockTipDay, lockTipYear } from './tip-locks'
import { cleanText, textLength } from './tip-text-input'
import { clearYearSignature } from './tip-year-signature'

const MAX_REASON_LENGTH = 500

/** Who changes the day. A text is identified so that a retried job cannot apply it twice. */
export type TipEntryActor =
  | { source: 'SMS'; smsMessageId: string }
  | { source: 'PORTAL' }
  | { source: 'STAFF'; staffId: string; reason: string }

export interface TipDayTarget {
  organizationId: string
  tipLogId: string
  /** Required as soon as the tech has more than one active workplace */
  workplaceId?: string
  workDate: WorkDate
  actor: TipEntryActor
  /**
   * What the person saw before choosing to replace, add or delete (null: an empty
   * day). Pass it whenever time passes between question and answer: if the day
   * changed meanwhile the result is CONFLICT instead of a silent overwrite.
   */
  expected?: TipEntrySnapshot | null
  now?: Date
}

export type TipEntryRejection =
  | WorkDateProblem
  | 'TIP_LOG_NOT_FOUND'
  | 'SMS_MESSAGE_NOT_FOUND'
  | 'WORKPLACE_NOT_FOUND'
  | 'WORKPLACE_REQUIRED'
  | 'WORKPLACE_INACTIVE'
  | 'INVALID_AMOUNT'
  | 'NOTE_TOO_LONG'
  | 'INVALID_REASON'
  | 'YEAR_LOCKED'

export interface Rejected {
  status: 'REJECTED'
  code: TipEntryRejection
}

/** This text was already applied; `entry` is how the day looks now */
export interface AlreadyApplied {
  status: 'ALREADY_APPLIED'
  entry: TipEntry | null
}

export interface LockedDay {
  tx: Prisma.TransactionClient
  tipLog: { id: string; clientId: string; displayName: string }
  workplace: { id: string; isActive: boolean }
  workDate: Date
  now: Date
  existing: TipEntry | null
  /** The year of the day; null as long as it was never signed or closed */
  tipYear: TipYear | null
}

export const rejected = (code: TipEntryRejection): Rejected => ({ status: 'REJECTED', code })

async function resolveWorkplace(
  tx: Prisma.TransactionClient,
  tipLogId: string,
  workplaceId: string | undefined
): Promise<LockedDay['workplace'] | Rejected> {
  const select = { id: true, isActive: true } as const
  if (workplaceId) {
    const workplace = await tx.tipWorkplace.findFirst({
      where: { id: workplaceId, tipLogId },
      select,
    })
    return workplace ?? rejected('WORKPLACE_NOT_FOUND')
  }
  const active = await tx.tipWorkplace.findMany({
    where: { tipLogId, isActive: true },
    select,
    take: 2,
  })
  if (active.length === 0) return rejected('WORKPLACE_NOT_FOUND')
  // Tips end up on one salon's 1099, so never guess between two
  return active.length === 1 ? active[0] : rejected('WORKPLACE_REQUIRED')
}

/**
 * Finds out whether this text changed a day before, in whichever log or day that
 * was. The row lock makes two runs of one text wait for each other.
 */
async function checkSmsMessage(
  tx: Prisma.TransactionClient,
  organizationId: string,
  smsMessageId: string
): Promise<AlreadyApplied | Rejected | null> {
  const messages = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "TipSmsMessage"
    WHERE "id" = ${smsMessageId} AND "organizationId" = ${organizationId}
      AND "direction" = 'INBOUND'
    FOR NO KEY UPDATE
  `
  if (messages.length === 0) return rejected('SMS_MESSAGE_NOT_FOUND')

  const applied = await tx.tipEntryRevision.findUnique({
    where: { smsMessageId },
    select: { entryId: true },
  })
  if (!applied) return null
  const entry = await tx.tipEntry.findFirst({ where: { id: applied.entryId, organizationId } })
  return { status: 'ALREADY_APPLIED', entry }
}

/** Validates the target, takes the locks and hands the current entry to `change` */
export async function withLockedDay<T>(
  target: TipDayTarget,
  change: (day: LockedDay) => Promise<T>
): Promise<T | AlreadyApplied | Rejected> {
  const { organizationId, actor } = target
  const now = target.now ?? new Date()

  if (actor.source === 'STAFF') {
    const length = textLength(cleanText(actor.reason))
    if (length === 0 || length > MAX_REASON_LENGTH) return rejected('INVALID_REASON')
  }

  return prisma.$transaction(async (tx) => {
    if (actor.source === 'SMS') {
      const handled = await checkSmsMessage(tx, organizationId, actor.smsMessageId)
      if (handled) return handled
    }

    const tipLog = await tx.tipLog.findFirst({
      where: { id: target.tipLogId, organizationId },
      select: { id: true, clientId: true, displayName: true, timezone: true },
    })
    if (!tipLog) return rejected('TIP_LOG_NOT_FOUND')

    const dateProblem = checkWorkDate(target.workDate, now, tipLog.timezone)
    if (dateProblem) return rejected(dateProblem)

    const workplace = await resolveWorkplace(tx, tipLog.id, target.workplaceId)
    if ('status' in workplace) return workplace

    const year = yearOf(target.workDate)
    const workDate = workDateToDb(target.workDate)
    await lockTipYear(tx, tipLog.id, year, 'shared')
    await lockTipDay(tx, workplace.id, target.workDate)

    const existing = await tx.tipEntry.findUnique({
      where: { workplaceId_workDate: { workplaceId: workplace.id, workDate } },
    })

    const tipYear = await tx.tipYear.findUnique({
      where: { tipLogId_year: { tipLogId: tipLog.id, year } },
    })
    if (tipYear?.lockedAt) return rejected('YEAR_LOCKED')

    return change({ tx, tipLog, workplace, workDate, now, existing, tipYear })
  })
}

/**
 * Writes the history of a change. The signature under that year no longer fits, so it
 * stops counting in the same transaction, whoever made the change.
 */
export async function recordRevision(
  day: LockedDay,
  actor: TipEntryActor,
  entryId: string,
  before: TipEntrySnapshot | null,
  after: TipEntrySnapshot | null
): Promise<void> {
  await day.tx.tipEntryRevision.create({
    data: {
      tipLogId: day.tipLog.id,
      entryId,
      workplaceId: day.workplace.id,
      workDate: day.workDate,
      before: before ?? Prisma.DbNull,
      after: after ?? Prisma.DbNull,
      source: actor.source,
      reason: actor.source === 'STAFF' ? cleanText(actor.reason) : null,
      actorStaffId: actor.source === 'STAFF' ? actor.staffId : null,
      smsMessageId: actor.source === 'SMS' ? actor.smsMessageId : null,
      // Real time while holding the lock, so history sorts in the order it was applied
      createdAt: new Date(),
    },
  })
  await clearYearSignature(day.tx, day.tipYear, {
    source: actor.source,
    staffId: actor.source === 'STAFF' ? actor.staffId : null,
  })
}
