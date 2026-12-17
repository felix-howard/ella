/**
 * Turns an amount that was read from a text into a saved day, or into the one
 * question that has to be answered first: cash or card, right or wrong, which
 * salon, replace or add.
 */
import type { TipEntry } from '@ella/db'
import { config } from '../../lib/config'
import { monthOf, monthRange, workDateFromDb, yearOf } from './tip-dates'
import {
  markDayOff,
  saveEntry,
  type SaveTipEntryResult,
  type TipEntryRejection,
} from './tip-entry-service'
import { toSnapshot, type TipEntrySnapshot, type TipSaveMode } from './tip-entry-values'
import { acceptTipLog } from './tip-log-service'
import { loadPeriodTotals } from './tip-period-totals'
import {
  dayLabel,
  firstOptions,
  renderQuestion,
  type TipDayIntent,
  type TipLogWithWorkplaces,
  type TipPhoneContext,
  type TipQuestion,
} from './tip-sms-questions'
import { renderTipReply, type TipReply } from './tip-sms-templates'
import type { TipDataIntent } from './tip-text-intents'

/** Everything a text leads to, apart from what the services already saved */
export interface TipTextResult {
  /** Short code kept with the text, for staff and support */
  outcome: string
  tipLogId?: string
  /** Missing: send nothing */
  reply?: TipReply
  /** A question to keep open, null to close the open one, missing to leave it as it is */
  question?: TipQuestion | null
  /** Set when the open question is only repeated: when it was asked first */
  repeatOfAskedAt?: string
  /** The one text that may still go out after STOP: the confirmation of that STOP */
  isStopConfirmation?: boolean
}

export interface TipTextContext extends TipPhoneContext {
  /** The text being handled; it can change tips only once */
  smsMessageId: string
}

export const tipLogUrl = (accessToken: string) => `${config.portalUrl}/tips/${accessToken}`

export function ask(
  context: TipTextContext,
  question: TipQuestion,
  tipLogId?: string
): TipTextResult {
  return {
    outcome: `ASKED_${question.type}`,
    tipLogId,
    reply: renderQuestion(question, context),
    question,
  }
}

/** What the day holds now, with the total of its month over all salons */
export async function savedResult(
  context: TipTextContext,
  log: TipLogWithWorkplaces,
  entry: TipEntry,
  outcome = 'SAVED'
): Promise<TipTextResult> {
  const date = workDateFromDb(entry.workDate)
  const { from, to } = monthRange(yearOf(date), monthOf(date))
  const month = await loadPeriodTotals(
    { organizationId: context.organizationId, tipLogId: log.id },
    from,
    to
  )
  const label = dayLabel(log, context, date, entry.workplaceId)
  return {
    outcome,
    tipLogId: log.id,
    reply: renderTipReply(log.language, 'saved', label, toSnapshot(entry), month),
    question: null,
  }
}

function rejectedResult(
  log: TipLogWithWorkplaces,
  intent: TipDayIntent,
  code: TipEntryRejection
): TipTextResult {
  const result = (reply: TipReply): TipTextResult => ({
    outcome: `REJECTED_${code}`,
    tipLogId: log.id,
    reply,
    question: null,
  })
  switch (code) {
    // Both mean that the context is wrong, not the tech
    case 'TIP_LOG_NOT_FOUND':
    case 'SMS_MESSAGE_NOT_FOUND':
      throw new Error(`Tip text could not be saved: ${code}`)
    case 'INVALID_DATE':
    case 'FUTURE_DATE':
    case 'DATE_TOO_OLD':
    case 'INVALID_AMOUNT':
      return result(renderTipReply(log.language, 'unclear', code))
    case 'YEAR_LOCKED':
      return result(renderTipReply(log.language, 'yearLocked', yearOf(intent.date)))
    case 'NOTE_TOO_LONG':
      return result(renderTipReply(log.language, 'edit', tipLogUrl(log.accessToken)))
    default:
      return result(renderTipReply(log.language, 'notSaved'))
  }
}

function askWorkplace(
  context: TipTextContext,
  log: TipLogWithWorkplaces,
  intent: TipDayIntent
): TipTextResult {
  const workplaceIds = firstOptions(log.workplaces).map(({ id }) => id)
  return ask(context, { type: 'WORKPLACE', tipLogId: log.id, workplaceIds, intent }, log.id)
}

/** The tech agreed to the values and the date. Saves them, or asks what to do with the day. */
export async function recordDay(
  context: TipTextContext,
  log: TipLogWithWorkplaces,
  intent: TipDayIntent,
  options: {
    workplaceId?: string
    mode?: TipSaveMode
    /** What the day held when the tech chose to replace or add */
    expected?: TipEntrySnapshot
  } = {}
): Promise<TipTextResult> {
  const { workplaceId, mode = 'create', expected } = options
  const target = {
    organizationId: context.organizationId,
    tipLogId: log.id,
    workplaceId,
    workDate: intent.date,
    actor: { source: 'SMS', smsMessageId: context.smsMessageId },
    expected,
    now: context.receivedAt,
  } as const
  const result: SaveTipEntryResult =
    intent.type === 'LOG'
      ? await saveEntry({
          ...target,
          mode,
          cash: intent.cash,
          card: intent.card,
          note: intent.note,
        })
      : await markDayOff({ ...target, mode: mode === 'add' ? 'replace' : mode })

  switch (result.status) {
    case 'SAVED':
    case 'UNCHANGED':
    case 'ALREADY_APPLIED': {
      // Saving a tip is the tech's first valid reply to an invitation
      if (!log.consentAt) {
        await acceptTipLog({
          organizationId: context.organizationId,
          tipLogId: log.id,
          actor: { type: 'TECH' },
          source: 'SMS',
          phone: context.phone,
        })
      }
      const { entry } = result
      // Saved by this text, and removed by someone before the reply went out
      if (!entry) return { outcome: 'SAVED_THEN_DELETED', tipLogId: log.id, question: null }
      return savedResult(context, log, entry, result.status === 'UNCHANGED' ? 'UNCHANGED' : 'SAVED')
    }
    case 'CONFLICT': {
      const { entry } = result
      // The day was emptied after the question: ask again about the plain values
      if (!entry) return ask(context, { type: 'CONFIRM', tipLogId: log.id, intent }, log.id)
      return ask(
        context,
        {
          type: 'EXISTING',
          tipLogId: log.id,
          workplaceId: entry.workplaceId,
          intent,
          expected: toSnapshot(entry),
        },
        log.id
      )
    }
    case 'REJECTED':
      return result.code === 'WORKPLACE_REQUIRED' && log.workplaces.length > 1
        ? askWorkplace(context, log, intent)
        : rejectedResult(log, intent, result.code)
  }
}

/** Amounts as they were read from the text, not yet agreed to */
export async function recordReading(
  context: TipTextContext,
  log: TipLogWithWorkplaces,
  intent: TipDataIntent
): Promise<TipTextResult> {
  if (intent.type === 'ONE_NUMBER') {
    return ask(context, { type: 'KIND', tipLogId: log.id, intent }, log.id)
  }
  if (intent.needsConfirmation) {
    return ask(context, { type: 'CONFIRM', tipLogId: log.id, intent }, log.id)
  }
  return recordDay(context, log, intent)
}
