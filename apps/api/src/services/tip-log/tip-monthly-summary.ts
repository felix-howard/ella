/**
 * The text with the totals of last month, so that the tech gives the report to the salon.
 *
 * One try per month, at 10:00 on the 1st. When that run did not happen, or a text of the
 * tech was still waiting, the 2nd and the 3rd are there to catch up. Texts go to the same
 * people as the evening reminders, and only when there are tips to report.
 */
import { Prisma, type TipLog } from '@ella/db'
import { prisma } from '../../lib/db'
import { addDays, monthOf, monthRange, yearOf, type WorkDate } from './tip-dates'
import { reminderState } from './tip-page-view'
import { dateWhenDue, FACTS_PER_QUERY, loadReminderLogs } from './tip-reminder-selection'
import {
  sendPreparedReminders,
  type PrepareReminder,
  type TipReminderRun,
} from './tip-reminder-sending'
import { tipLogUrl } from './tip-sms-recording'
import { renderTipReply } from './tip-sms-templates'

const LAST_DAY_OF_MONTH = 3
const SEND_AT_MINUTE = 10 * 60
/** Opens the page at the reports. One letter, so that cash and card still fit in the text. */
const REPORT_SECTION = '#r'

interface TipSummaryFacts {
  cash: Prisma.Decimal
  card: Prisma.Decimal
  /** In this month, also when it failed: after a timeout nobody knows whether it went out */
  isAlreadySent: boolean
  /** A text from this phone is not handled yet; it may be a STOP */
  hasWaitingText: boolean
}

/** Today for the tech when it is the time for the text about last month, otherwise null */
export function summaryDate({ timezone }: Pick<TipLog, 'timezone'>, now: Date): WorkDate | null {
  const date = dateWhenDue(timezone, SEND_AT_MINUTE, now)
  return date && Number(date.slice(8)) <= LAST_DAY_OF_MONTH ? date : null
}

/** The first and last day of the month before */
function lastMonthOf(date: WorkDate): { from: WorkDate; to: WorkDate } {
  const lastDay = addDays(`${date.slice(0, 7)}-01`, -1)
  return monthRange(yearOf(lastDay), monthOf(lastDay))
}

const isDue = ({ cash, card, isAlreadySent, hasWaitingText }: TipSummaryFacts) =>
  !isAlreadySent && !hasWaitingText && cash.plus(card).greaterThan(0)

/**
 * `date` is today for all of these techs. Dates go in as text: a JS date would move by
 * a day where the database is west of UTC.
 */
async function loadSummaryFacts(
  db: Prisma.TransactionClient,
  tipLogIds: string[],
  date: WorkDate
): Promise<Map<string, TipSummaryFacts>> {
  const { from, to } = lastMonthOf(date)
  const rows = await db.$queryRaw<(TipSummaryFacts & { tipLogId: string })[]>`
    SELECT l."id" AS "tipLogId", tips."cash", tips."card",
      EXISTS (
        SELECT 1 FROM "TipReminder" r
        WHERE r."tipLogId" = l."id" AND r."kind" = 'MONTHLY'
          AND r."localDate" > ${to}::date
      ) AS "isAlreadySent",
      EXISTS (
        SELECT 1 FROM "TipSmsMessage" m
        WHERE m."organizationId" = l."organizationId" AND m."phone" = l."phone"
          AND m."direction" = 'INBOUND' AND m."processedAt" IS NULL
      ) AS "hasWaitingText"
    FROM "TipLog" l
    CROSS JOIN LATERAL (
      SELECT COALESCE(SUM(e."cashAmount"), 0) AS "cash", COALESCE(SUM(e."cardAmount"), 0) AS "card"
      FROM "TipEntry" e
      WHERE e."tipLogId" = l."id"
        AND e."workDate" BETWEEN ${from}::date AND ${to}::date
    ) tips
    WHERE l."id" IN (${Prisma.join(tipLogIds)})
  `
  return new Map(rows.map(({ tipLogId, ...facts }) => [tipLogId, facts]))
}

/** Only a first choice, like `findDueReminders`: each one is checked again under a lock */
export async function findDueSummaries(now: Date): Promise<string[]> {
  const logs = await loadReminderLogs()
  const byDate = new Map<WorkDate, string[]>()
  for (const log of logs) {
    const date = summaryDate(log, now)
    if (date) byDate.set(date, [...(byDate.get(date) ?? []), log.id])
  }
  const due: string[] = []
  for (const [date, ids] of byDate) {
    for (let start = 0; start < ids.length; start += FACTS_PER_QUERY) {
      const facts = await loadSummaryFacts(prisma, ids.slice(start, start + FACTS_PER_QUERY), date)
      for (const [id, factsOfLog] of facts) if (isDue(factsOfLog)) due.push(id)
    }
  }
  return due
}

const prepareSummary: PrepareReminder = async (tx, log, { person, now }) => {
  const date = reminderState(log) === 'ON' ? summaryDate(log, now) : null
  const facts = date && (await loadSummaryFacts(tx, [log.id], date)).get(log.id)
  if (!date || !facts || !isDue(facts)) return null
  const { cash, card } = facts
  return {
    kind: 'MONTHLY',
    date,
    // Asks nothing, so a question that is still open stays open
    reply: renderTipReply(
      log.language,
      'monthSummary',
      person,
      lastMonthOf(date).from,
      { cash, card, total: cash.plus(card) },
      tipLogUrl(log.accessToken) + REPORT_SECTION
    ),
  }
}

export function sendSummaries(
  tipLogIds: string[],
  /** Read for every text, so that a slow run still stops at 21:00 */
  clock: () => Date = () => new Date()
): Promise<TipReminderRun> {
  return sendPreparedReminders(tipLogIds, prepareSummary, clock)
}
