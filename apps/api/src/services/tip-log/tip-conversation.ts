/**
 * Decides what a text to the tip number leads to. Saves tips, consent and STOP
 * through their services; the reply and the open question are returned, so that
 * the caller stores them together with the text.
 *
 * Safe to repeat for the same text: every service it calls is.
 */
import { clearTipOptOut, recordTipOptOut } from './tip-opt-out'
import { agreeByText } from './tip-sign-up'
import { readTipAnswer } from './tip-sms-answers'
import { readFollowUp } from './tip-sms-follow-up'
import { takePersonName } from './tip-sms-names'
import {
  firstOptions,
  isStillValid,
  optionNames,
  renderQuestion,
  type PendingQuestion,
  type TipPhoneContext,
  type TipLogWithWorkplaces,
  type TipRequest,
} from './tip-sms-questions'
import { ask, type TipTextContext, type TipTextResult } from './tip-sms-recording'
import { contactOffice, handleAnswer, handleRequest, joinNew } from './tip-sms-requests'
import { renderTipReply } from './tip-sms-templates'
import type { TipTextClock, TipTextIntent, UnclearIntent } from './tip-text-intents'
import { readTipTextByRules } from './tip-text-rules'
import { timezoneForState } from './tip-us-timezones'

export interface IncomingTipText {
  context: TipTextContext
  text: string
  hasMedia: boolean
  /** Open question of this phone that has not expired */
  pending: PendingQuestion | null
  /** Full reader including the AI. Must give the same answer when a text is handled again. */
  readWithAi: (text: string, clock: TipTextClock) => Promise<TipTextIntent>
}

/**
 * Time a question needs to reach the phone. "ok" or "tien mat" before that says
 * nothing about amounts that only the question shows.
 */
const QUESTION_ARRIVES_WITHIN_MS = 8_000

/** Exactly these are answered by Twilio itself, which also blocks the number */
const TWILIO_STOP_WORDS = /^\s*(?:stop|stopall|unsubscribe|cancel|end|quit|revoke|optout)\s*$/i

/** "Lan stop" on a shared phone is a STOP as well: consent belongs to the phone */
export function isStopText(text: string, { receivedAt, tipLogs }: TipPhoneContext): boolean {
  const clock = { now: receivedAt, timezone: timezoneForState(null) }
  const texts = [text, takePersonName(text, tipLogs)?.rest ?? '']
  return texts.some((part) => readTipTextByRules(part, clock).type === 'STOP')
}

/**
 * "yes" answers an invitation or a STOP. Without either it is a late answer to a
 * question that is closed, and thanking for it would look as if tips were saved.
 */
function isStartText(text: string, { tipLogs }: TipTextContext, hasPending: boolean): boolean {
  if (!/yes/i.test(text)) return true
  if (hasPending) return false
  return tipLogs.length === 0 || tipLogs.some((log) => !log.consentAt || log.optedOutAt)
}

const onlyLogId = ({ tipLogs }: TipTextContext) =>
  tipLogs.length === 1 ? tipLogs[0].id : undefined

async function stop({ context, text }: IncomingTipText): Promise<TipTextResult> {
  const { organizationId, phone, receivedAt, tipLogs, language } = context
  // An earlier time means that this phone had stopped before, and heard about it then
  const isNews = (await recordTipOptOut({ organizationId, phone })) >= receivedAt
  return {
    outcome: 'STOPPED',
    tipLogId: onlyLogId(context),
    question: null,
    ...(isNews && !TWILIO_STOP_WORDS.test(text)
      ? {
          reply: renderTipReply(tipLogs[0]?.language ?? language, 'stopped'),
          isStopConfirmation: true,
        }
      : {}),
  }
}

async function start({ context }: IncomingTipText): Promise<TipTextResult> {
  const { organizationId, phone, tipLogs } = context
  await clearTipOptOut({ organizationId, phone })
  if (tipLogs.length === 0) return contactOffice(context, 'UNKNOWN_PHONE')
  // The answer comes from the phone, so it holds for everyone who was invited on it
  for (const log of tipLogs) {
    if (!log.consentAt) await agreeByText(log, phone)
  }
  return {
    outcome: 'STARTED',
    tipLogId: onlyLogId(context),
    reply: renderTipReply(tipLogs[0].language, 'started'),
    question: null,
  }
}

/** Null for texts that are not about the log of one tech */
function toRequest(intent: TipTextIntent): TipRequest | null {
  switch (intent.type) {
    case 'LOG':
    case 'DAY_OFF':
    case 'ONE_NUMBER':
      return intent
    case 'TOTAL':
    case 'EDIT':
    case 'LINK':
    case 'JOIN':
      return { type: intent.type }
    default:
      return null
  }
}

function askAgain(context: TipTextContext, { question, askedAt }: PendingQuestion): TipTextResult {
  return {
    outcome: 'ASKED_AGAIN',
    tipLogId: onlyLogId(context),
    reply: renderQuestion(question, context),
    question,
    repeatOfAskedAt: askedAt,
  }
}

/** Not understood: the open question once more, or else how to write a text */
function notUnderstood(
  { context, pending }: IncomingTipText,
  intent: UnclearIntent,
  log: TipLogWithWorkplaces
): TipTextResult {
  if (intent.reason === 'REACTION') return { outcome: 'REACTION', tipLogId: onlyLogId(context) }
  const tipLogId = onlyLogId(context)
  if (intent.reason === 'NOT_UNDERSTOOD' && pending && !pending.isRepeated) {
    return askAgain(context, pending)
  }
  return {
    outcome: `UNCLEAR_${intent.reason}`,
    tipLogId,
    reply: renderTipReply(log.language, 'unclear', intent.reason),
    // A mistyped new text leaves the question open; a second miss closes it
    ...(intent.reason === 'NOT_UNDERSTOOD' ? { question: null } : {}),
  }
}

export async function handleTipText(incoming: IncomingTipText): Promise<TipTextResult> {
  const { context, text, hasMedia, readWithAi } = incoming
  const { tipLogs, receivedAt } = context
  const pending =
    incoming.pending && isStillValid(incoming.pending.question, context) ? incoming.pending : null
  const sinceQuestion = pending ? receivedAt.getTime() - Date.parse(pending.askedAt) : -1
  const hasReadQuestion = sinceQuestion >= QUESTION_ARRIVES_WITHIN_MS
  const current = { ...incoming, pending }
  const timezone = tipLogs[0]?.timezone ?? timezoneForState(null)
  let clock: TipTextClock = { now: receivedAt, timezone }
  let intent = readTipTextByRules(text, clock)

  // Before everything else: a refusal must never be taken for an answer
  if (isStopText(text, context)) return stop(current)

  if (pending) {
    const { question } = pending
    const answer = readTipAnswer(question, text, optionNames(question, context))
    // "1" written before the question went out answers something else
    if (answer && (answer.isSelfExplaining || sinceQuestion >= 0)) {
      const isRead = hasReadQuestion || !answer.isInWords
      const isEarlyYes = question.type === 'CONFIRM' && answer.option === 1 && !isRead
      if (isEarlyYes) return askAgain(context, pending)
      return handleAnswer(context, question, answer.option, isRead)
    }
  }

  if (intent.type === 'START' && isStartText(text, context, pending !== null)) return start(current)
  if (tipLogs.length === 0) {
    if (intent.type === 'JOIN') return joinNew(context)
    const isReaction = intent.type === 'UNCLEAR' && intent.reason === 'REACTION'
    return isReaction ? { outcome: 'REACTION' } : contactOffice(context, 'UNKNOWN_PHONE')
  }
  if (intent.type === 'HELP') {
    return {
      outcome: 'HELP',
      tipLogId: onlyLogId(context),
      reply: renderTipReply(tipLogs[0].language, 'help'),
    }
  }

  let log: TipLogWithWorkplaces | null = tipLogs.length === 1 ? tipLogs[0] : null
  let ownText = text
  const isNotUnderstood = () => intent.type === 'UNCLEAR' && intent.reason === 'NOT_UNDERSTOOD'
  const named = isNotUnderstood() ? takePersonName(text, tipLogs) : null
  if (named) {
    const ownClock = { now: receivedAt, timezone: named.person.timezone }
    const ownIntent = readTipTextByRules(named.rest, ownClock)
    const isRead = ownIntent.type !== 'UNCLEAR'
    if (ownIntent.type === 'START' && isStartText(named.rest, context, pending !== null)) {
      return start(current)
    }
    // "thu hai 45 30" without its first word would be another text
    if (isRead || !named.isCommonWord) {
      log = named.person
      ownText = named.rest
      clock = ownClock
      const needsConfirmation = !named.isPlain && 'needsConfirmation' in ownIntent
      intent = needsConfirmation ? { ...ownIntent, needsConfirmation: true } : ownIntent
    }
  }
  // A lone digit is an attempt to answer the open question, not a $1 tip
  const isFailedAnswer = pending && /^\D*[1-9]\D*$/.test(ownText)
  if (isNotUnderstood() && !isFailedAnswer) intent = await readWithAi(ownText, clock)
  if (pending) {
    const followUp = readFollowUp(
      pending.question,
      intent,
      ownText,
      clock,
      named ? log?.id : undefined,
      hasReadQuestion
    )
    intent = followUp.intent
    log ??= tipLogs.find(({ id }) => id === followUp.tipLogId) ?? null
  }

  const request = toRequest(intent)
  if (request && log) return handleRequest(context, log, request)
  if (request) {
    return ask(context, {
      type: 'PERSON',
      tipLogIds: firstOptions(tipLogs).map(({ id }) => id),
      request,
      timezone: clock.timezone,
    })
  }

  const reader = log ?? tipLogs[0]
  const isReaction = intent.type === 'UNCLEAR' && intent.reason === 'REACTION'
  if (hasMedia && !isReaction) {
    return {
      outcome: 'PHOTO',
      tipLogId: onlyLogId(context),
      reply: renderTipReply(reader.language, 'photo'),
    }
  }
  // Commands left over here, such as a menu number, mean nothing on their own
  const unclearIntent: UnclearIntent =
    intent.type === 'UNCLEAR' ? intent : { type: 'UNCLEAR', reason: 'NOT_UNDERSTOOD' }
  return notUnderstood(current, unclearIntent, reader)
}
