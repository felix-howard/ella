/**
 * Questions the tip number can have open with a phone, kept in
 * `TipSmsSession.pending`, and how each one is worded.
 */
import type { Language, TipLog } from '@ella/db'
import { z } from 'zod'
import { localToday, type WorkDate } from './tip-dates'
import { toPlainName } from './tip-sms-format'
import {
  MAX_SMS_NAME_LENGTH,
  renderTipReply,
  type TipDayLabel,
  type TipDayValues,
  type TipReply,
} from './tip-sms-templates'

export const QUESTION_EXPIRES_AFTER_MS = 12 * 60 * 60 * 1000
/** Menu answers are one digit */
export const MAX_OPTIONS = 9
const MAX_OPTION_LENGTH = 60

const logSchema = z.object({
  type: z.literal('LOG'),
  cash: z.string(),
  card: z.string(),
  date: z.string(),
  note: z.string().optional(),
  needsConfirmation: z.boolean(),
})
const dayOffSchema = z.object({
  type: z.literal('DAY_OFF'),
  date: z.string(),
  needsConfirmation: z.boolean(),
})
const oneNumberSchema = z.object({
  type: z.literal('ONE_NUMBER'),
  amount: z.string(),
  date: z.string(),
  needsConfirmation: z.boolean(),
})
const dayIntentSchema = z.discriminatedUnion('type', [logSchema, dayOffSchema])
/** What can be asked for one tech's log */
const requestSchema = z.discriminatedUnion('type', [
  logSchema,
  dayOffSchema,
  oneNumberSchema,
  z.object({ type: z.enum(['TOTAL', 'EDIT', 'LINK', 'JOIN']) }),
])
const snapshotSchema = z.object({
  cashAmount: z.string(),
  cardAmount: z.string(),
  isDayOff: z.boolean(),
  note: z.string().nullable(),
})

const questionSchema = z.discriminatedUnion('type', [
  /** Several techs share the phone. `timezone` is the one the date was read in. */
  z.object({
    type: z.literal('PERSON'),
    tipLogIds: z.array(z.string()),
    request: requestSchema,
    timezone: z.string(),
  }),
  z.object({ type: z.literal('KIND'), tipLogId: z.string(), intent: oneNumberSchema }),
  z.object({ type: z.literal('CONFIRM'), tipLogId: z.string(), intent: dayIntentSchema }),
  z.object({
    type: z.literal('WORKPLACE'),
    tipLogId: z.string(),
    workplaceIds: z.array(z.string()),
    intent: dayIntentSchema,
  }),
  /** The day already holds `expected` */
  z.object({
    type: z.literal('EXISTING'),
    tipLogId: z.string(),
    workplaceId: z.string(),
    intent: dayIntentSchema,
    expected: snapshotSchema,
  }),
])

const pendingSchema = z.object({
  askedAt: z.string(),
  /** Asked a second time after an answer that was not understood */
  isRepeated: z.boolean(),
  question: questionSchema,
})

export type TipDayIntent = z.infer<typeof dayIntentSchema>
export type TipRequest = z.infer<typeof requestSchema>
export type TipQuestion = z.infer<typeof questionSchema>
export type PendingQuestion = z.infer<typeof pendingSchema>

export type TipLogWithWorkplaces = TipLog & {
  /** Active ones, oldest first */
  workplaces: { id: string; name: string | null }[]
}

/** What is known about the phone a text came from */
export interface TipPhoneContext {
  organizationId: string
  phone: string
  /** When the text arrived; every "today" is based on it */
  receivedAt: Date
  /** Language of the office, for phones without a tip log */
  language: Language
  /** Logs on this phone, oldest first */
  tipLogs: TipLogWithWorkplaces[]
}

/** Null when nothing is open, also when the question was stored in an older form */
export function parsePendingQuestion(value: unknown): PendingQuestion | null {
  const parsed = pendingSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

/** False when a person or salon it is about is gone from this phone */
export function isStillValid(question: TipQuestion, context: TipPhoneContext): boolean {
  const hasLog = (id: string) => context.tipLogs.some((log) => log.id === id)
  if (question.type === 'PERSON') return question.tipLogIds.every(hasLog)
  const log = context.tipLogs.find(({ id }) => id === question.tipLogId)
  if (!log) return false
  return (
    question.type !== 'WORKPLACE' ||
    question.workplaceIds.every((id) => log.workplaces.some((workplace) => workplace.id === id))
  )
}

export function firstOptions<T>(items: T[]): T[] {
  return items.slice(0, MAX_OPTIONS)
}

/** Names to choose from, in the order of the numbers; empty for questions with fixed answers */
export function optionNames(question: TipQuestion, context: TipPhoneContext): string[] {
  if (question.type === 'PERSON') {
    return question.tipLogIds.map(
      (id) => context.tipLogs.find((log) => log.id === id)?.displayName ?? ''
    )
  }
  if (question.type === 'WORKPLACE') {
    const log = context.tipLogs.find(({ id }) => id === question.tipLogId)
    return question.workplaceIds.map(
      (id) => log?.workplaces.find((workplace) => workplace.id === id)?.name ?? ''
    )
  }
  return []
}

function plainOptionNames(
  question: TipQuestion,
  context: TipPhoneContext,
  language: Language
): string[] {
  const isPerson = question.type === 'PERSON'
  const unnamed = language === 'VI' ? (isPerson ? 'Nguoi' : 'Tiem') : isPerson ? 'Person' : 'Salon'
  return optionNames(question, context).map(
    (name, index) => toPlainName(name, MAX_OPTION_LENGTH) || `${unnamed} ${index + 1}`
  )
}

function questionLanguage(question: TipQuestion, context: TipPhoneContext): Language {
  const id = question.type === 'PERSON' ? question.tipLogIds[0] : question.tipLogId
  return context.tipLogs.find((log) => log.id === id)?.language ?? context.language
}

/** The tech's name, only when the phone is shared: otherwise it is obvious */
export function personName(log: TipLog, context: TipPhoneContext): string | undefined {
  if (context.tipLogs.length < 2) return undefined
  return toPlainName(log.displayName, MAX_SMS_NAME_LENGTH) || undefined
}

export function dayLabel(
  log: TipLogWithWorkplaces,
  context: TipPhoneContext,
  date: WorkDate,
  workplaceId?: string
): TipDayLabel {
  const workplace = log.workplaces.find(({ id }) => id === workplaceId)
  return {
    person: personName(log, context),
    workplace:
      log.workplaces.length > 1
        ? toPlainName(workplace?.name, MAX_SMS_NAME_LENGTH) || undefined
        : undefined,
    date,
    today: localToday(context.receivedAt, log.timezone),
  }
}

export function intentValues(intent: TipDayIntent): TipDayValues {
  return intent.type === 'DAY_OFF'
    ? { cashAmount: '0', cardAmount: '0', isDayOff: true }
    : { cashAmount: intent.cash, cardAmount: intent.card, isDayOff: false }
}

/** Tips can be added to tips; a day off can only be replaced or kept */
export function canAddTo(question: Extract<TipQuestion, { type: 'EXISTING' }>): boolean {
  return question.intent.type === 'LOG' && !question.expected.isDayOff
}

export function renderQuestion(question: TipQuestion, context: TipPhoneContext): TipReply {
  const language = questionLanguage(question, context)
  if (question.type === 'PERSON') {
    return renderTipReply(language, 'askPerson', plainOptionNames(question, context, language))
  }
  if (question.type === 'WORKPLACE') {
    return renderTipReply(language, 'askWorkplace', plainOptionNames(question, context, language))
  }

  const log = context.tipLogs.find(({ id }) => id === question.tipLogId)
  if (!log) throw new Error('The question is about a tip log that is not on this phone')
  const { intent } = question
  switch (question.type) {
    case 'KIND':
      return renderTipReply(
        language,
        'askKind',
        dayLabel(log, context, intent.date),
        question.intent.amount
      )
    case 'CONFIRM':
      return renderTipReply(
        language,
        'askConfirm',
        dayLabel(log, context, intent.date),
        intentValues(question.intent),
        question.intent.type === 'LOG' && Boolean(question.intent.note)
      )
    case 'EXISTING':
      return renderTipReply(
        language,
        'askExisting',
        dayLabel(log, context, intent.date, question.workplaceId),
        question.expected,
        intentValues(question.intent),
        canAddTo(question)
      )
  }
}
