/**
 * How the tip log works out lately: how many of the expected days were logged, and
 * how many texts Ella understood without asking the tech to write them again.
 * Two queries for any number of logs.
 */
import type { TipLog } from '@ella/db'
import { prisma } from '../../lib/db'
import { addDays, daysBetween, textToday, type WorkDate } from './tip-dates'

export const RECENT_USE_DAYS = 14

export interface TipRecentUse {
  /** Days with tips or a day off, up to yesterday */
  loggedDays: number
  expectedDays: number
  /** Texts Ella tried to read. On a shared phone it can be unclear whose: then they count for all. */
  texts: number
  understoodTexts: number
}

export interface RecentUseLog extends Pick<TipLog, 'id' | 'phone' | 'timezone'> {
  /** The day the tech agreed, or the first logged one when that is earlier */
  startedOn: WorkDate
}

/** Not about reading: a reaction, a photo, a stranger, or a fault of Ella */
const NOT_READ = '^(REACTION|PHOTO|UNKNOWN_PHONE|JOIN_NEEDS_REVIEW|FAILED)$'
/** REFUSED: Ella asked whether it read the text right, and the tech said no */
const NOT_UNDERSTOOD = '^(UNCLEAR_.*|ASKED_AGAIN|REFUSED)$'

interface TextCount extends Pick<TipRecentUse, 'texts' | 'understoodTexts'> {
  /** The tip log, or the phone when it is shared and nobody could say who wrote the text */
  owner: string
}

const sumTexts = (counts: (TextCount | undefined)[]) => ({
  texts: counts.reduce((sum, count) => sum + (count?.texts ?? 0), 0),
  understoodTexts: counts.reduce((sum, count) => sum + (count?.understoodTexts ?? 0), 0),
})

/** `logs` without techs who never started: nothing is expected of them yet */
export async function loadRecentUse(
  organizationId: string,
  logs: RecentUseLog[],
  now: Date
): Promise<{ byLog: Map<string, TipRecentUse>; total: TipRecentUse }> {
  const total: TipRecentUse = { loggedDays: 0, expectedDays: 0, texts: 0, understoodTexts: 0 }
  if (logs.length === 0) return { byLog: new Map(), total }

  const windows = logs.map(({ id, phone, timezone, startedOn }) => {
    const today = textToday(now, timezone)
    const start = addDays(today, -RECENT_USE_DAYS)
    return {
      id,
      phone,
      from: startedOn > start ? startedOn : start,
      to: addDays(today, -1),
    }
  })
  const ids = logs.map(({ id }) => id)
  const phones = [...new Set(logs.map(({ phone }) => phone))]
  const textsSince = new Date(now.getTime() - RECENT_USE_DAYS * 24 * 60 * 60 * 1000)

  // Dates and times go in as text: a JS date would move where the database is not on UTC
  const [days, texts] = await Promise.all([
    prisma.$queryRaw<{ tipLogId: string; loggedDays: number }[]>`
      SELECT w."id" AS "tipLogId", COUNT(DISTINCT e."workDate")::int AS "loggedDays"
      FROM unnest(
        ${ids}::text[],
        ${windows.map(({ from }) => from)}::text[],
        ${windows.map(({ to }) => to)}::text[]
      ) AS w("id", "from", "to")
      JOIN "TipEntry" e ON e."tipLogId" = w."id"
        AND e."organizationId" = ${organizationId}
        AND e."workDate" BETWEEN w."from"::date AND w."to"::date
      GROUP BY w."id"
    `,
    prisma.$queryRaw<TextCount[]>`
      SELECT COALESCE(m."tipLogId", m."phone") AS "owner", COUNT(*)::int AS "texts",
        (COUNT(*) FILTER (WHERE m."result"->>'outcome' !~ ${NOT_UNDERSTOOD}))::int
          AS "understoodTexts"
      FROM "TipSmsMessage" m
      WHERE m."organizationId" = ${organizationId}
        -- By tip log where it is known: the viewer may not see everybody on a shared
        -- phone, and a tech keeps the own texts after getting another number
        AND (
          m."tipLogId" = ANY(${ids}::text[])
          OR (m."tipLogId" IS NULL AND m."phone" = ANY(${phones}::text[]))
        )
        AND m."direction" = 'INBOUND'
        AND m."createdAt" >= ${textsSince.toISOString()}::timestamp
        -- Also leaves out texts that were not handled yet: they have no outcome
        AND m."result"->>'outcome' !~ ${NOT_READ}
      GROUP BY 1
    `,
  ])
  const loggedDays = new Map(days.map((row) => [row.tipLogId, row.loggedDays]))

  const textsOf = new Map(texts.map((row) => [row.owner, row]))

  const byLog = new Map<string, TipRecentUse>()
  for (const { id, phone, from, to } of windows) {
    const use: TipRecentUse = {
      loggedDays: loggedDays.get(id) ?? 0,
      expectedDays: Math.max(0, daysBetween(from, to) + 1),
      ...sumTexts([textsOf.get(id), textsOf.get(phone)]),
    }
    byLog.set(id, use)
    total.loggedDays += use.loggedDays
    total.expectedDays += use.expectedDays
  }
  // Not added up from the techs: a text can count for several of them
  return { byLog, total: { ...total, ...sumTexts(texts) } }
}
