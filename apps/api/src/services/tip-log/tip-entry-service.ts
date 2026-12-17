/**
 * The only way to write a tip day, whatever the entry point (text, link, staff).
 *
 * Each change and its history row commit together, under a lock on that
 * workplace and day, so simultaneous saves are applied one after the other.
 */
import { Prisma, type TipEntry } from '@ella/db'
import { ACTIVITY_ACTIONS, ACTIVITY_TARGET_TYPES } from '../activity-actions'
import { logStaffActivity } from '../activity-log'
import { parseTipAmount, type TipAmount } from './tip-amounts'
import {
  recordRevision,
  rejected,
  withLockedDay,
  type AlreadyApplied,
  type LockedDay,
  type Rejected,
  type TipDayTarget,
} from './tip-day-transaction'
import {
  combineValues,
  matchesSnapshot,
  MAX_TIP_NOTE_LENGTH,
  sameValues,
  toSnapshot,
  type TipEntryChange,
  type TipEntrySnapshot,
  type TipSaveMode,
} from './tip-entry-values'
import { cleanText, textLength } from './tip-text-input'

export type { TipDayTarget, TipEntryActor, TipEntryRejection } from './tip-day-transaction'

/** The day holds something else than the caller assumed; `entry` is how it looks now */
interface Conflict {
  status: 'CONFLICT'
  entry: TipEntry | null
}

export type SaveTipEntryResult =
  | { status: 'SAVED'; entry: TipEntry; previous: TipEntrySnapshot | null }
  | { status: 'UNCHANGED'; entry: TipEntry }
  | Conflict
  | AlreadyApplied
  | Rejected

export type DeleteTipEntryResult =
  | { status: 'DELETED'; previous: TipEntrySnapshot }
  | { status: 'NOT_FOUND' }
  | Conflict
  | AlreadyApplied
  | Rejected

/** The office timeline shows staff changes only; amounts stay in the entry history */
async function logStaffChange(
  target: TipDayTarget,
  tipLog: LockedDay['tipLog'],
  action: 'ENTRY_CORRECTED' | 'ENTRY_DELETED'
): Promise<void> {
  if (target.actor.source !== 'STAFF') return
  await logStaffActivity({
    organizationId: target.organizationId,
    clientId: tipLog.clientId,
    actorStaffId: target.actor.staffId,
    action: ACTIVITY_ACTIONS.TIP_LOG[action],
    targetType: ACTIVITY_TARGET_TYPES.TIP_LOG,
    targetId: tipLog.id,
    targetLabel: tipLog.displayName,
    summary: action === 'ENTRY_DELETED' ? 'Deleted a tip log day' : 'Corrected a tip log day',
    metadata: { workDate: target.workDate },
  })
}

async function writeEntry(
  target: TipDayTarget,
  mode: TipSaveMode,
  change: TipEntryChange
): Promise<SaveTipEntryResult> {
  const { organizationId, actor } = target
  let changedLog: LockedDay['tipLog'] | null = null

  const result = await withLockedDay<SaveTipEntryResult>(target, async (day) => {
    const { tx, tipLog, workplace, workDate, existing } = day
    // Old days of a salon the tech left stay correctable; new days there do not start
    if (!existing && !workplace.isActive) return rejected('WORKPLACE_INACTIVE')

    const combined = combineValues(mode, existing, change)
    if (!combined.ok) return rejected(combined.code)
    const { values } = combined

    if (existing && sameValues(existing, values)) return { status: 'UNCHANGED', entry: existing }
    const isStale = target.expected !== undefined && !matchesSnapshot(existing, target.expected)
    if (isStale || (existing && mode === 'create')) return { status: 'CONFLICT', entry: existing }

    const previous = existing ? toSnapshot(existing) : null
    const entry = existing
      ? await tx.tipEntry.update({
          where: { id: existing.id },
          data: { ...values, source: actor.source },
        })
      : await tx.tipEntry.create({
          data: {
            ...values,
            organizationId,
            tipLogId: tipLog.id,
            workplaceId: workplace.id,
            workDate,
            source: actor.source,
            firstLoggedAt: day.now,
          },
        })
    await recordRevision(day, actor, entry.id, previous, toSnapshot(entry))
    changedLog = tipLog
    return { status: 'SAVED', entry, previous }
  })

  if (changedLog) await logStaffChange(target, changedLog, 'ENTRY_CORRECTED')
  return result
}

/** Undefined stays undefined (keep the note), blank becomes null (clear it) */
function normalizeNote(note: string | null | undefined): string | null | undefined {
  if (note === undefined) return undefined
  return note === null ? null : cleanText(note) || null
}

const isNoteTooLong = (note: string | null | undefined) =>
  Boolean(note && textLength(note) > MAX_TIP_NOTE_LENGTH)

export async function saveEntry(
  input: TipDayTarget & {
    mode: TipSaveMode
    cash: TipAmount
    card: TipAmount
    note?: string | null
  }
): Promise<SaveTipEntryResult> {
  const { mode, cash, card, note: rawNote, ...target } = input
  const cashAmount = parseTipAmount(cash)
  const cardAmount = parseTipAmount(card)
  if (!cashAmount || !cardAmount) return rejected('INVALID_AMOUNT')

  const note = normalizeNote(rawNote)
  if (isNoteTooLong(note)) return rejected('NOTE_TOO_LONG')

  return writeEntry(target, mode, { cashAmount, cardAmount, isDayOff: false, note })
}

/** A day off always has zero amounts; it counts as logged, unlike a missing day */
export async function markDayOff(
  input: TipDayTarget & { mode: Exclude<TipSaveMode, 'add'>; note?: string | null }
): Promise<SaveTipEntryResult> {
  const { mode, note: rawNote, ...target } = input
  const note = normalizeNote(rawNote)
  if (isNoteTooLong(note)) return rejected('NOTE_TOO_LONG')
  const zero = new Prisma.Decimal(0)
  return writeEntry(target, mode, { cashAmount: zero, cardAmount: zero, isDayOff: true, note })
}

/** Removes the day, so it shows as missing again. Its history is kept. */
export async function deleteEntry(target: TipDayTarget): Promise<DeleteTipEntryResult> {
  let changedLog: LockedDay['tipLog'] | null = null

  const result = await withLockedDay<DeleteTipEntryResult>(target, async (day) => {
    const { tx, existing } = day
    if (!existing) return { status: 'NOT_FOUND' }
    if (target.expected !== undefined && !matchesSnapshot(existing, target.expected)) {
      return { status: 'CONFLICT', entry: existing }
    }

    const previous = toSnapshot(existing)
    await tx.tipEntry.delete({ where: { id: existing.id } })
    await recordRevision(day, target.actor, existing.id, previous, null)
    changedLog = day.tipLog
    return { status: 'DELETED', previous }
  })

  if (changedLog) await logStaffChange(target, changedLog, 'ENTRY_DELETED')
  return result
}
