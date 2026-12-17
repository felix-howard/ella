/**
 * Sends the reminders of one run. The `TipReminder` row and the text are stored
 * together before anything is sent: a crash can lose a reminder, never send two.
 */
import type { Prisma, TipLog } from '@ella/db'
import { prisma } from '../../lib/db'
import { forEachLimited } from '../../lib/for-each-limited'
import { addDays, workDateToDb, type WorkDate } from './tip-dates'
import { lockTipLogRow } from './tip-locks'
import { lockAndReadTipOptOut } from './tip-opt-out'
import { decideReminder, loadReminderFacts, secondsUntilEnd } from './tip-reminder-selection'
import { toPlainName } from './tip-sms-format'
import { tipLogUrl } from './tip-sms-recording'
import { deliverTipSms, queueTipSms } from './tip-sms-sender'
import { MAX_SMS_NAME_LENGTH, renderTipReply, type TipReply } from './tip-sms-templates'
import { missingDays, trackedFrom } from './tip-totals'

/** Each one holds a database connection for a moment */
const SEND_AT_ONCE = 5
const DAYS_PER_WEEK = 7
/** Somebody who was asked something a moment ago is still busy with it */
const CONVERSATION_MS = 10 * 60 * 1000

export interface TipReminderRun {
  sent: number
  /** Not due any more, for example logged a moment ago */
  skipped: number
  failed: number
}

/** Days without tips in the week that ended yesterday, so every Sunday has its own days */
async function countMissingDays(
  tx: Prisma.TransactionClient,
  log: TipLog,
  today: WorkDate
): Promise<number> {
  const weekStart = addDays(today, -DAYS_PER_WEEK)
  const isOfLog = { organizationId: log.organizationId, tipLogId: log.id }
  const [first, rows] = await Promise.all([
    tx.tipEntry.aggregate({ where: isOfLog, _min: { workDate: true } }),
    tx.tipEntry.findMany({
      where: { ...isOfLog, workDate: { gte: workDateToDb(weekStart) } },
      select: { workDate: true },
    }),
  ])
  const trackedSince = trackedFrom(log.createdAt, first._min.workDate, log.timezone)
  const from = trackedSince > weekStart ? trackedSince : weekStart
  return missingDays(rows, from, addDays(today, -1)).length
}

/**
 * The reminder asks about today. Closes an older open question, because the answer
 * would be taken for the day of that question. False while the tech may still be
 * answering it: then a later run looks again. The caller holds the phone lock.
 */
async function closeOpenQuestion(
  tx: Prisma.TransactionClient,
  { organizationId, phone }: Pick<TipLog, 'organizationId' | 'phone'>,
  now: Date
): Promise<boolean> {
  const session = await tx.tipSmsSession.findUnique({
    where: { organizationId_phone: { organizationId, phone } },
    select: { id: true, updatedAt: true },
  })
  if (!session) return true
  if (session.updatedAt.getTime() > now.getTime() - CONVERSATION_MS) return false
  await tx.tipSmsSession.delete({ where: { id: session.id } })
  return true
}

interface StoredReminder {
  log: TipLog
  messageId: string
  key: { tipLogId: string; localDate: Date; kind: 'DAILY' | 'WEEKLY' }
}

/** Null when there is nothing to send (any more) */
async function storeReminder(tipLogId: string, now: Date): Promise<StoredReminder | null> {
  const target = await prisma.tipLog.findUnique({
    where: { id: tipLogId },
    select: {
      organizationId: true,
      phone: true,
      organization: { select: { isActive: true, tipPhoneNumber: true } },
    },
  })
  if (!target?.organization.isActive || !target.organization.tipPhoneNumber) return null
  const { organizationId, phone } = target

  return prisma.$transaction(async (tx) => {
    // The phone lock comes first and keeps out a STOP until the text is stored
    const optedOutAt = await lockAndReadTipOptOut(tx, { organizationId, phone })
    if (optedOutAt || !(await lockTipLogRow(tx, organizationId, tipLogId))) return null
    const log = await tx.tipLog.findFirstOrThrow({ where: { id: tipLogId, organizationId } })
    if (log.phone !== phone) return null
    const facts = (await loadReminderFacts(tx, [tipLogId])).get(tipLogId)
    const due = facts && decideReminder(log, facts, now)
    if (!due) return null

    let reply: TipReply
    const phoneUsers = await tx.tipLog.count({ where: { organizationId, phone } })
    const name = toPlainName(log.displayName, MAX_SMS_NAME_LENGTH)
    // The name is only needed when the phone is shared
    const person = phoneUsers > 1 && name ? name : undefined
    if (due.kind === 'DAILY') {
      reply = renderTipReply(log.language, 'remindDay', person)
    } else {
      const missing = await countMissingDays(tx, log, due.date)
      if (missing === 0) return null
      reply = renderTipReply(
        log.language,
        'remindWeek',
        person,
        missing,
        tipLogUrl(log.accessToken)
      )
    }

    if (!(await closeOpenQuestion(tx, log, now))) return null
    const key = { tipLogId, localDate: workDateToDb(due.date), kind: due.kind }
    const reserved = await tx.tipReminder.createMany({
      data: { ...key, createdAt: now },
      skipDuplicates: true,
    })
    if (reserved.count === 0) return null
    const messageId = await queueTipSms(tx, { organizationId, tipLogId, phone, reply })
    return { log, messageId, key }
  })
}

async function sendReminder(tipLogId: string, clock: () => Date): Promise<keyof TipReminderRun> {
  const stored = await storeReminder(tipLogId, clock())
  if (!stored) return 'skipped'
  const sentAt = clock()
  await deliverTipSms(stored.messageId, {
    validForSeconds: secondsUntilEnd(stored.log, sentAt),
  })
  const message = await prisma.tipSmsMessage.findUnique({
    where: { id: stored.messageId },
    select: { twilioSid: true },
  })
  // Without a SID Twilio did not take it; the day is skipped, not tried again
  if (!message?.twilioSid) return 'failed'
  await prisma.tipReminder.update({
    where: { tipLogId_localDate_kind: stored.key },
    data: { sentAt, twilioSid: message.twilioSid },
  })
  return 'sent'
}

/** One failing reminder never stops the others. Safe to repeat with the same logs. */
export async function sendReminders(
  tipLogIds: string[],
  /** Read for every text, so that a slow run still stops at 21:00 */
  clock: () => Date = () => new Date()
): Promise<TipReminderRun> {
  const run: TipReminderRun = { sent: 0, skipped: 0, failed: 0 }
  await forEachLimited(tipLogIds, SEND_AT_ONCE, async (tipLogId) => {
    try {
      run[await sendReminder(tipLogId, clock)] += 1
    } catch (error) {
      run.failed += 1
      // The message can quote names, phones and links
      const reason = error instanceof Error ? error.name : 'unknown'
      console.error(`[TipLog] Reminder for log ${tipLogId} failed: ${reason}`)
    }
  })
  return run
}
