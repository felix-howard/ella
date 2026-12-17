/**
 * One text in January to techs who have not signed last year yet.
 *
 * It goes to the same people as the evening reminders, so not to a phone that answered
 * none of them, and takes the place of the one of that day: nobody gets more texts than
 * agreed. One try a year: after the text, or after a failure, nothing more is sent.
 */
import { Prisma, type TipLog } from '@ella/db'
import { prisma } from '../../lib/db'
import { monthOf, yearOf, type WorkDate } from './tip-dates'
import { reminderState } from './tip-page-view'
import {
  FACTS_PER_QUERY,
  hasGoneQuiet,
  loadReminderFacts,
  loadReminderLogs,
  reminderDate,
  type TipReminderFacts,
} from './tip-reminder-selection'
import {
  sendPreparedReminders,
  type PrepareReminder,
  type TipReminderRun,
} from './tip-reminder-sending'
import { tipLogUrl } from './tip-sms-recording'
import { renderTipReply } from './tip-sms-templates'
import { FIRST_SIGNED_YEAR } from './tip-year-signature'

/** After the holidays, and after the text with the totals of December */
const FIRST_DAY = 5
/** In the morning, also for those who are reminded in the evening */
const LATEST_TIME = '10:00'
/** Opens the page at the signature. One letter, to keep the text short. */
const SIGNATURE_SECTION = '#y'

interface TipSignatureFacts extends TipReminderFacts {
  hasTips: boolean
  isSigned: boolean
  /** Also when it failed: after a timeout nobody knows whether it went out */
  isAlreadySent: boolean
}

/** Today for the tech when it is the time for this text, otherwise null */
export function signatureReminderDate(
  { timezone, reminderTime }: Pick<TipLog, 'timezone' | 'reminderTime'>,
  now: Date
): WorkDate | null {
  // Never after the reminder of the day, which would make it two
  const time = reminderTime < LATEST_TIME ? reminderTime : LATEST_TIME
  const date = reminderDate({ timezone, reminderTime: time }, now)
  if (!date || monthOf(date) !== 1 || Number(date.slice(8)) < FIRST_DAY) return null
  return yearOf(date) - 1 >= FIRST_SIGNED_YEAR ? date : null
}

const isDue = (facts: TipSignatureFacts, date: WorkDate) =>
  facts.hasTips &&
  !facts.isSigned &&
  !facts.isAlreadySent &&
  // Closed by the office: the return is done
  !facts.lockedYears.includes(yearOf(date) - 1) &&
  !(facts.lastReminderDate && facts.lastReminderDate >= date) &&
  !facts.hasWaitingText &&
  !hasGoneQuiet(facts)

async function loadSignatureFacts(
  db: Prisma.TransactionClient,
  tipLogIds: string[],
  date: WorkDate
): Promise<Map<string, TipSignatureFacts>> {
  const year = yearOf(date) - 1
  const reminderFacts = await loadReminderFacts(db, tipLogIds)
  // Dates go in as text: a JS date would move by a day where the database is west of UTC
  const rows = await db.$queryRaw<
    (Omit<TipSignatureFacts, keyof TipReminderFacts> & { tipLogId: string })[]
  >`
    SELECT l."id" AS "tipLogId",
      EXISTS (
        SELECT 1 FROM "TipEntry" e
        WHERE e."tipLogId" = l."id"
          AND e."workDate" BETWEEN ${`${year}-01-01`}::date AND ${`${year}-12-31`}::date
          AND (e."cashAmount" > 0 OR e."cardAmount" > 0)
      ) AS "hasTips",
      COALESCE(y."signedAt" IS NOT NULL, false) AS "isSigned",
      EXISTS (
        SELECT 1 FROM "TipReminder" r
        WHERE r."tipLogId" = l."id" AND r."kind" = 'YEAR_SIGN'
          AND r."localDate" > ${`${year}-12-31`}::date
      ) AS "isAlreadySent"
    FROM "TipLog" l
    LEFT JOIN "TipYear" y ON y."tipLogId" = l."id" AND y."year" = ${year}
    WHERE l."id" IN (${Prisma.join(tipLogIds)})
  `
  const facts = new Map<string, TipSignatureFacts>()
  for (const { tipLogId, ...ofSignature } of rows) {
    const ofReminders = reminderFacts.get(tipLogId)
    if (ofReminders) facts.set(tipLogId, { ...ofReminders, ...ofSignature })
  }
  return facts
}

/** Only a first choice, like `findDueReminders`: each one is checked again under a lock */
export async function findDueSignatureReminders(now: Date): Promise<string[]> {
  const byDate = new Map<WorkDate, string[]>()
  for (const log of await loadReminderLogs()) {
    const date = signatureReminderDate(log, now)
    if (date) byDate.set(date, [...(byDate.get(date) ?? []), log.id])
  }
  const due: string[] = []
  for (const [date, ids] of byDate) {
    for (let start = 0; start < ids.length; start += FACTS_PER_QUERY) {
      const some = ids.slice(start, start + FACTS_PER_QUERY)
      const facts = await loadSignatureFacts(prisma, some, date)
      for (const [id, factsOfLog] of facts) if (isDue(factsOfLog, date)) due.push(id)
    }
  }
  return due
}

const prepareSignatureReminder: PrepareReminder = async (tx, log, { person, now }) => {
  const date = reminderState(log) === 'ON' ? signatureReminderDate(log, now) : null
  const facts = date && (await loadSignatureFacts(tx, [log.id], date)).get(log.id)
  if (!date || !facts || !isDue(facts, date)) return null
  return {
    kind: 'YEAR_SIGN',
    date,
    // Asks nothing, so a question that is still open stays open
    reply: renderTipReply(
      log.language,
      'signYear',
      person,
      yearOf(date) - 1,
      tipLogUrl(log.accessToken) + SIGNATURE_SECTION
    ),
  }
}

export function sendSignatureReminders(
  tipLogIds: string[],
  /** Read for every text, so that a slow run still stops at 21:00 */
  clock: () => Date = () => new Date()
): Promise<TipReminderRun> {
  return sendPreparedReminders(tipLogIds, prepareSignatureReminder, clock)
}
