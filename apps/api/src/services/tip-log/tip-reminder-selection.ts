/**
 * Who gets a reminder now, and which one.
 *
 * - Every day at the chosen time, as long as today is not logged.
 * - After 3 unanswered days: one text a week, on Sunday.
 * - After 4 unanswered weeks: nothing, until the tech is back.
 *
 * Any sign of life starts again with daily reminders: a new or changed day, an
 * understood text, or a change of the tip log itself (START, agreeing again,
 * switching reminders on, resuming a paused log).
 */
import { Prisma, type TipLog } from '@ella/db'
import { prisma } from '../../lib/db'
import { localDateTime, workDateFromDb, yearOf, type WorkDate } from './tip-dates'
import { reminderState } from './tip-page-view'

const MAX_UNANSWERED_DAYS = 3
const MAX_UNANSWERED_WEEKS = 4
const SUNDAY = 0

/** Automatic texts go out from 8:00 until just before 21:00 */
const FIRST_MINUTE = 8 * 60
const END_MINUTE = 21 * 60
/** How often the job looks for due reminders */
export const REMINDER_RUN_EVERY_MINUTES = 15
/** A run that comes later than this skips the day */
const SEND_WITHIN_MINUTES = 60
export const FACTS_PER_QUERY = 1000

export interface TipReminderFacts {
  /** Latest day with tips or a day off */
  lastEntryDate: WorkDate | null
  /** Latest day with a reminder to log or to sign, also one that failed */
  lastReminderDate: WorkDate | null
  /** Reminders since the last sign of life, without those that failed on our side */
  unansweredDays: number
  unansweredWeeks: number
  /** A text from this phone is not handled yet; it may be a STOP */
  hasWaitingText: boolean
  /** Years closed by the office: nothing can be logged in them */
  lockedYears: number[]
}

export interface DueTipReminder {
  kind: 'DAILY' | 'WEEKLY'
  /** Today for the tech */
  date: WorkDate
}

type ReminderLog = Pick<
  TipLog,
  'timezone' | 'reminderTime' | 'optedOutAt' | 'consentAt' | 'status' | 'reminderEnabled'
>

/**
 * Today for the tech when it is the time for a reminder, otherwise null. The last
 * run before 21:00 also serves those who chose a later time, up to 21:00 itself:
 * the next run would already be too late.
 */
export function reminderDate(
  { timezone, reminderTime }: Pick<TipLog, 'timezone' | 'reminderTime'>,
  now: Date
): WorkDate | null {
  const [hour, minute] = reminderTime.split(':').map(Number)
  const chosen = hour * 60 + minute
  return dateWhenDue(
    timezone,
    Math.max(FIRST_MINUTE, Math.min(chosen, END_MINUTE - REMINDER_RUN_EVERY_MINUTES)),
    now
  )
}

/** Today for the tech in the hour after `dueMinute` of the day, otherwise null */
export function dateWhenDue(timezone: string, dueMinute: number, now: Date): WorkDate | null {
  const { date, hour, minute } = localDateTime(now, timezone)
  const current = hour * 60 + minute
  const isDue =
    current >= dueMinute && current < dueMinute + SEND_WITHIN_MINUTES && current < END_MINUTE
  return isDue ? date : null
}

/** Twilio may hold back a text when many go out at once; after this time it must not send it */
export function secondsUntilEnd({ timezone }: Pick<TipLog, 'timezone'>, now: Date): number {
  const { hour, minute } = localDateTime(now, timezone)
  return (END_MINUTE - hour * 60 - minute) * 60 - now.getUTCSeconds()
}

/** No answer to any of the texts: the phone may belong to somebody else by now */
export const hasGoneQuiet = ({
  unansweredDays,
  unansweredWeeks,
}: Pick<TipReminderFacts, 'unansweredDays' | 'unansweredWeeks'>): boolean =>
  unansweredDays >= MAX_UNANSWERED_DAYS && unansweredWeeks >= MAX_UNANSWERED_WEEKS

export function decideReminder(
  log: ReminderLog,
  facts: TipReminderFacts,
  now: Date
): DueTipReminder | null {
  if (reminderState(log) !== 'ON' || facts.hasWaitingText) return null
  const date = reminderDate(log, now)
  if (!date) return null
  if (facts.lockedYears.includes(yearOf(date))) return null
  // ISO dates compare correctly as strings
  if (facts.lastEntryDate && facts.lastEntryDate >= date) return null
  // One reminder a day, whatever its kind
  if (facts.lastReminderDate && facts.lastReminderDate >= date) return null

  if (hasGoneQuiet(facts)) return null
  if (facts.unansweredDays < MAX_UNANSWERED_DAYS) return { kind: 'DAILY', date }
  const isSunday = new Date(date).getUTCDay() === SUNDAY
  return isSunday ? { kind: 'WEEKLY', date } : null
}

/** Texts that say nothing: an automatic answer of a phone must not keep reminders going */
const isUnderstood = Prisma.sql`
  COALESCE(m."result"->>'outcome', '') !~
    '^(UNCLEAR_.*|ASKED_AGAIN|REACTION|PHOTO|UNKNOWN_PHONE|FAILED|)$'
`

/**
 * A reminder the tech could have answered. When the sending side is blocked (queue,
 * account, campaign, daily limit, spam filter) nobody gets a text, and that must not
 * look like silence. Only errors about the phone itself count, so that a dead number
 * goes quiet: unreachable, blocked, unknown, landline, and the general 30008.
 */
const isUnanswered = Prisma.sql`
  r."createdAt" > alive."at" AND r."sentAt" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "TipSmsMessage" s
    WHERE s."twilioSid" = r."twilioSid"
      AND s."twilioStatus" ~ '^(failed|undelivered)'
      AND s."twilioStatus" !~ ':(30003|30004|30005|30006|30008)$'
  )
`

export async function loadReminderFacts(
  db: Prisma.TransactionClient,
  tipLogIds: string[]
): Promise<Map<string, TipReminderFacts>> {
  if (tipLogIds.length === 0) return new Map()
  const rows = await db.$queryRaw<
    (Omit<TipReminderFacts, 'lastEntryDate' | 'lastReminderDate'> & {
      tipLogId: string
      lastEntryDate: Date | null
      lastReminderDate: Date | null
    })[]
  >`
    SELECT l."id" AS "tipLogId",
      (SELECT MAX(e."workDate") FROM "TipEntry" e WHERE e."tipLogId" = l."id") AS "lastEntryDate",
      EXISTS (
        SELECT 1 FROM "TipSmsMessage" m
        WHERE m."organizationId" = l."organizationId" AND m."phone" = l."phone"
          AND m."direction" = 'INBOUND' AND m."processedAt" IS NULL
      ) AS "hasWaitingText",
      ARRAY(
        SELECT y."year" FROM "TipYear" y
        WHERE y."tipLogId" = l."id" AND y."lockedAt" IS NOT NULL
      ) AS "lockedYears",
      reminders.*
    FROM "TipLog" l
    CROSS JOIN LATERAL (
      SELECT GREATEST(
        l."updatedAt",
        (SELECT MAX(v."createdAt") FROM "TipEntryRevision" v WHERE v."tipLogId" = l."id"),
        (
          SELECT MAX(m."createdAt") FROM "TipSmsMessage" m
          WHERE m."organizationId" = l."organizationId" AND m."phone" = l."phone"
            -- Without a log: somebody on a shared phone, so it counts for all of them
            AND (m."tipLogId" = l."id" OR m."tipLogId" IS NULL)
            AND m."direction" = 'INBOUND' AND ${isUnderstood}
        )
      ) AS "at"
    ) alive
    CROSS JOIN LATERAL (
      SELECT MAX(r."localDate") AS "lastReminderDate",
        (COUNT(*) FILTER (WHERE r."kind" = 'DAILY' AND ${isUnanswered}))::int
          AS "unansweredDays",
        (COUNT(*) FILTER (WHERE r."kind" = 'WEEKLY' AND ${isUnanswered}))::int
          AS "unansweredWeeks"
      FROM "TipReminder" r
      -- The text about signing takes the place of the reminder of that day
      WHERE r."tipLogId" = l."id" AND r."kind" IN ('DAILY', 'WEEKLY', 'YEAR_SIGN')
    ) reminders
    WHERE l."id" IN (${Prisma.join(tipLogIds)})
  `
  return new Map(
    rows.map(({ tipLogId, lastEntryDate, lastReminderDate, ...facts }) => [
      tipLogId,
      {
        ...facts,
        lastEntryDate: lastEntryDate && workDateFromDb(lastEntryDate),
        lastReminderDate: lastReminderDate && workDateFromDb(lastReminderDate),
      },
    ])
  )
}

const reminderLogFields = {
  id: true,
  timezone: true,
  reminderTime: true,
  optedOutAt: true,
  consentAt: true,
  status: true,
  reminderEnabled: true,
} satisfies Prisma.TipLogSelect

/** Everybody who gets automatic texts: `reminderState` is ON and the office can send */
export function loadReminderLogs(): Promise<
  Prisma.TipLogGetPayload<{ select: typeof reminderLogFields }>[]
> {
  return prisma.tipLog.findMany({
    where: {
      optedOutAt: null,
      consentAt: { not: null },
      status: { not: 'PAUSED' },
      reminderEnabled: true,
      organization: { isActive: true, tipPhoneNumber: { not: null } },
    },
    select: reminderLogFields,
    orderBy: { id: 'asc' },
  })
}

/**
 * Tip logs of all organizations that are due for a reminder. Only a first choice:
 * each one is checked again, under a lock, right before its text is stored.
 */
export async function findDueReminders(now: Date): Promise<string[]> {
  const logs = await loadReminderLogs()
  const atThisTime = logs.filter((log) => reminderDate(log, now))
  const due: string[] = []
  for (let start = 0; start < atThisTime.length; start += FACTS_PER_QUERY) {
    const some = atThisTime.slice(start, start + FACTS_PER_QUERY)
    const facts = await loadReminderFacts(
      prisma,
      some.map(({ id }) => id)
    )
    for (const log of some) {
      const factsOfLog = facts.get(log.id)
      if (factsOfLog && decideReminder(log, factsOfLog, now)) due.push(log.id)
    }
  }
  return due
}
