/**
 * Handles waiting texts of one phone, oldest first.
 *
 * A text goes through three steps, each safe to repeat after a crash:
 * 1. decide: saves tips, consent or STOP (at most once per text)
 * 2. finish: stores reply, open question and outcome in one transaction
 * 3. deliver the reply (at most once), then set `processedAt`
 */
import type { Prisma, TipSmsMessage } from '@ella/db'
import { prisma } from '../../lib/db'
import { handleTipText, isStopText } from './tip-conversation'
import { lockTipPhone } from './tip-locks'
import { recordTipOptOut } from './tip-opt-out'
import {
  parsePendingQuestion,
  QUESTION_EXPIRES_AFTER_MS,
  type PendingQuestion,
  type TipPhoneContext,
} from './tip-sms-questions'
import { savedResult, type TipTextResult } from './tip-sms-recording'
import { deliverTipSms, queueTipSms } from './tip-sms-sender'
import { renderTipReply, type TipReply, type TipSmsTemplate } from './tip-sms-templates'
import type { TipTextClock, TipTextIntent } from './tip-text-intents'
import { readTipText } from './tip-text-reader'

const HOUR_MS = 60 * 60 * 1000

/**
 * Most replies of one kind to one phone. Strangers get one a day; the others
 * stop an endless exchange with another machine that answers by itself.
 */
const REPLY_LIMITS: Partial<Record<TipSmsTemplate, { count: number; withinMs: number }>> = {
  contactOffice: { count: 1, withinMs: 24 * HOUR_MS },
  unclear: { count: 10, withinMs: HOUR_MS },
  photo: { count: 10, withinMs: HOUR_MS },
  help: { count: 10, withinMs: HOUR_MS },
  tryAgain: { count: 3, withinMs: HOUR_MS },
}

/** Contents of `TipSmsMessage.result` of a received text */
interface InboundResult {
  mediaCount?: number
  /** Answer of the AI, kept so that a second run works with the same one */
  reading?: { text: string; intent: TipTextIntent }
  outcome?: string
  replyId?: string
}

const resultOf = (message: Pick<TipSmsMessage, 'result'>) => (message.result ?? {}) as InboundResult
const asJson = (value: object) => value as Prisma.InputJsonObject

async function loadContext(
  message: TipSmsMessage
): Promise<{ context: TipPhoneContext; pending: PendingQuestion | null }> {
  const { organizationId, phone, createdAt } = message
  const [organization, tipLogs, session] = await Promise.all([
    prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { smsLanguage: true },
    }),
    prisma.tipLog.findMany({
      where: { organizationId, phone },
      include: {
        workplaces: {
          where: { isActive: true },
          select: { id: true, name: true },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
    prisma.tipSmsSession.findUnique({
      where: { organizationId_phone: { organizationId, phone } },
    }),
  ])
  const isOpen = session !== null && session.expiresAt > createdAt
  return {
    context: {
      organizationId,
      phone,
      receivedAt: createdAt,
      language: organization.smsLanguage,
      tipLogs,
    },
    pending: isOpen ? parsePendingQuestion(session.pending) : null,
  }
}

/** Asks the AI once per text, whatever happens afterwards */
async function readOnce(
  message: TipSmsMessage,
  text: string,
  clock: TipTextClock
): Promise<TipTextIntent> {
  const known = resultOf(message).reading
  if (known?.text === text) return known.intent
  const intent = await readTipText(text, clock)
  await prisma.tipSmsMessage.update({
    where: { id: message.id },
    data: { result: asJson({ ...resultOf(message), reading: { text, intent } }) },
  })
  return intent
}

async function isOverLimit(
  tx: Prisma.TransactionClient,
  { organizationId, phone }: TipSmsMessage,
  { template }: TipReply
): Promise<boolean> {
  const limit = REPLY_LIMITS[template]
  if (!limit) return false
  const sent = await tx.tipSmsMessage.count({
    where: {
      organizationId,
      phone,
      direction: 'OUTBOUND',
      createdAt: { gt: new Date(Date.now() - limit.withinMs) },
      result: { path: ['template'], equals: template },
    },
  })
  return sent >= limit.count
}

async function saveQuestion(
  tx: Prisma.TransactionClient,
  { organizationId, phone }: TipSmsMessage,
  { question, repeatOfAskedAt }: TipTextResult
): Promise<void> {
  if (question === undefined) return
  if (question === null) {
    await tx.tipSmsSession.deleteMany({ where: { organizationId, phone } })
    return
  }
  const now = new Date()
  const pending = asJson({
    // An answer that was already on its way is still an answer to the repeated question
    askedAt: repeatOfAskedAt ?? now.toISOString(),
    isRepeated: repeatOfAskedAt !== undefined,
    question,
  } satisfies PendingQuestion)
  const expiresAt = new Date(now.getTime() + QUESTION_EXPIRES_AFTER_MS)
  await tx.tipSmsSession.upsert({
    where: { organizationId_phone: { organizationId, phone } },
    create: { organizationId, phone, pending, expiresAt },
    update: { pending, expiresAt },
  })
}

/**
 * Stores what the text led to. Returns the id of the reply, if there is one.
 * When two runs handled the same text, the first one to get here counts.
 */
async function finish(message: TipSmsMessage, result: TipTextResult): Promise<string | undefined> {
  const { organizationId, phone } = message
  return prisma.$transaction(async (tx) => {
    // A STOP or a reply limit must not change between this check and the new row
    await lockTipPhone(tx, organizationId, phone)
    const current = await tx.tipSmsMessage.findUniqueOrThrow({ where: { id: message.id } })
    const stored = resultOf(current)
    if (stored.outcome) return stored.replyId

    const isOptedOut =
      (await tx.tipPhoneOptOut.count({ where: { organizationId, phone } })) > 0 &&
      !result.isStopConfirmation
    const maySend = result.reply && !isOptedOut && !(await isOverLimit(tx, message, result.reply))
    const replyId =
      result.reply && maySend
        ? await queueTipSms(tx, {
            organizationId,
            tipLogId: result.tipLogId ?? null,
            phone,
            reply: result.reply,
            replyToId: message.id,
          })
        : undefined
    // A question nobody receives must not wait for an answer
    const isUnasked = result.question && !replyId
    await saveQuestion(tx, message, isUnasked ? { ...result, question: null } : result)
    await tx.tipSmsMessage.update({
      where: { id: message.id },
      data: {
        tipLogId: result.tipLogId,
        result: asJson({ ...stored, outcome: result.outcome, ...(replyId ? { replyId } : {}) }),
      },
    })
    return replyId
  })
}

async function handleMessage(message: TipSmsMessage): Promise<void> {
  const stored = resultOf(message)
  let replyId = stored.replyId
  if (!stored.outcome) {
    const { context, pending } = await loadContext(message)
    const result = await handleTipText({
      context: { ...context, smsMessageId: message.id },
      text: message.body,
      hasMedia: (stored.mediaCount ?? 0) > 0,
      pending,
      readWithAi: (text, clock) => readOnce(message, text, clock),
    })
    replyId = await finish(message, result)
  }
  if (replyId) await deliverTipSms(replyId)
  await markProcessed(message)
}

async function markProcessed(message: TipSmsMessage, result?: InboundResult): Promise<void> {
  await prisma.tipSmsMessage.update({
    where: { id: message.id },
    data: { processedAt: new Date(), ...(result ? { result: asJson(result) } : {}) },
  })
}

/** What to tell the tech: only a text that changed nothing may be sent again */
async function failureResult(
  message: TipSmsMessage,
  context: TipPhoneContext
): Promise<TipTextResult> {
  const applied = await prisma.tipEntryRevision.findUnique({
    where: { smsMessageId: message.id },
    select: { entryId: true, tipLogId: true },
  })
  const log = context.tipLogs.find(({ id }) => id === applied?.tipLogId)
  if (applied) {
    const entry = await prisma.tipEntry.findFirst({
      where: { id: applied.entryId, organizationId: message.organizationId },
    })
    return entry && log
      ? savedResult({ ...context, smsMessageId: message.id }, log, entry)
      : { outcome: 'SAVED_WITHOUT_REPLY', question: null }
  }
  const [firstLog] = context.tipLogs
  return {
    outcome: 'FAILED',
    ...(firstLog ? { reply: renderTipReply(firstLog.language, 'tryAgain') } : {}),
  }
}

/** Closes a text that keeps failing, so that the next ones of this phone get their turn */
async function giveUp(message: TipSmsMessage): Promise<void> {
  const { organizationId, phone } = message
  const { context } = await loadContext(message)
  // A STOP is never given up: when this fails too, the text stays waiting
  const isStop = isStopText(message.body, context)
  if (isStop) await recordTipOptOut({ organizationId, phone })
  try {
    const result = isStop
      ? { outcome: 'STOPPED', question: null }
      : await failureResult(message, context)
    const replyId = await finish(message, result)
    if (replyId) await deliverTipSms(replyId)
    await markProcessed(message)
  } catch (error) {
    console.error(`[TipLog] Text ${message.id} closed without a reply: ${describeError(error)}`)
    // An open question could be answered twice now; the tech starts again instead
    await prisma.tipSmsSession.deleteMany({ where: { organizationId, phone } })
    const stored = resultOf(
      await prisma.tipSmsMessage.findUniqueOrThrow({ where: { id: message.id } })
    )
    await markProcessed(message, { ...stored, outcome: stored.outcome ?? 'FAILED' })
  }
}

/** Where it failed, without the message: that can quote names, amounts and phones */
function describeError(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown error'
  const { code } = error as { code?: unknown }
  const frames = (error.stack ?? '').split('\n').filter((line) => /^\s+at /.test(line))
  return [`${error.name}${typeof code === 'string' ? ` ${code}` : ''}`, ...frames.slice(0, 5)].join(
    '\n'
  )
}

/**
 * Handles the oldest waiting text of the phone that `messageId` came from, which
 * may be another one. Returns false when nothing is waiting.
 */
export async function processOldestTipSms({
  messageId,
  isLastAttempt,
}: {
  messageId: string
  isLastAttempt: boolean
}): Promise<boolean> {
  const trigger = await prisma.tipSmsMessage.findFirst({
    where: { id: messageId, direction: 'INBOUND' },
    select: { organizationId: true, phone: true },
  })
  if (!trigger) return false
  const message = await prisma.tipSmsMessage.findFirst({
    where: { ...trigger, direction: 'INBOUND', processedAt: null },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  if (!message) return false

  try {
    await handleMessage(message)
  } catch (error) {
    console.error(`[TipLog] Text ${message.id} failed: ${describeError(error)}`)
    // Inngest stores this error, so it says no more than the log
    const neutralError = new Error(`Tip text ${message.id} failed`)
    if (!isLastAttempt) throw neutralError
    await giveUp(message).catch((reason: unknown) => {
      console.error(`[TipLog] Text ${message.id} stays waiting: ${describeError(reason)}`)
      throw neutralError
    })
  }
  return true
}
