/**
 * Reads a text sent to the tip number: fixed rules first, AI only for free text
 * with a number in it. Whatever the AI returns is checked again here and is
 * never saved before the tech confirms it.
 */
import { z } from 'zod'
import { generateJsonContent } from '../ai/gemini-client'
import { getTipTextPrompt } from '../ai/prompts/tip-text-reader'
import { defaultDate, readMonthDay, readRelativeDay, type DateReading } from './tip-text-dates'
import { cleanText, textLength, truncateText } from './tip-text-input'
import {
  buildLog,
  buildOneNumber,
  unclear,
  type AiTipTextIntent,
  type TipDataIntent,
  type TipTextClock,
  type TipTextIntent,
} from './tip-text-intents'
import { foldText, SPECIAL_DASHES } from './tip-text-normalize'
import { MAX_TIP_TEXT_LENGTH, readTipTextByRules } from './tip-text-rules'

const MAX_AI_NOTE_LENGTH = 200

/** Some models return 45 instead of "45"; the text form is what gets checked */
const amountSchema = z.union([z.string(), z.number().transform(String)])
const dateSchema = z
  .union([
    z.object({ daysAgo: z.number().int().min(0).max(31) }).strict(),
    z
      .object({
        month: z.number().int().min(1).max(12),
        day: z.number().int().min(1).max(31),
        year: z.number().int().min(2000).max(2100).nullish(),
      })
      .strict(),
  ])
  .nullish()

const aiResponseSchema = z.discriminatedUnion('intent', [
  z.object({
    intent: z.literal('LOG'),
    cash: amountSchema,
    card: amountSchema,
    date: dateSchema,
    note: z.string().nullish(),
  }),
  z.object({ intent: z.literal('ONE_NUMBER'), amount: amountSchema, date: dateSchema }),
  z.object({ intent: z.literal('DAY_OFF'), date: dateSchema }),
  z.object({ intent: z.literal('UNCLEAR') }),
])

const PRIVATE_DETAILS: ReadonlyArray<[RegExp, string]> = [
  [/(?:https?:\/\/|www\.)\S+/gi, '[link]'],
  [/[^\s@]{1,64}@[^\s@]{1,255}/g, '[email]'],
  // Bank cards, phone numbers, Social Security numbers, any other long number
  [/(?<!\d)\d{4}(?:[ .-]\d{4}){2,3}(?!\d)/g, '[number]'],
  [/(?<!\d)\d{4}[ .-]\d{6}[ .-]\d{5}(?!\d)/g, '[number]'],
  [/(?<!\d)(?:\+?1[ .-]{0,3})?\(?\d{3}\)?[ ./-]{0,3}\d{3}[ ./-]{0,3}\d{4}(?!\d)/g, '[number]'],
  // Vietnamese: +84 903 123 456, 0903.123.456
  [/(?<!\d)\(?(?:\+?84[ .-]?|0)\d{2,3}\)?(?:[ .-]{0,3}\d{3,4}){2}(?!\d)/g, '[number]'],
  [/(?<=\bssn\W{0,3})\d{3}[ .-]?\d{3}[ .-]?\d{3}(?!\d)/gi, '[number]'],
  [/(?<!\d)\d{3}[ .-]{1,3}\d{2}[ .-]{1,3}\d{4}(?!\d)/g, '[number]'],
  [/\d{7,}/g, '[number]'],
]
const PLACEHOLDERS = /\[(?:link|email|number)\]/g

const NUMBER_WORDS = new Set(
  (
    'mot hai ba bon tu nam lam sau bay tam chin muoi chuc tram ngan nghin ' +
    'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen ' +
    'sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred'
  ).split(' ')
)

function toOneLine(text: string): string {
  return cleanText(text).normalize('NFC').replace(/\s+/g, ' ')
}

/**
 * The only thing the AI ever sees: no phone, no name of the tech, no history.
 * Null for a long text: cutting it could cut an amount, so it is not read.
 */
function sanitizeForAi(text: string): string | null {
  const line = toOneLine(text).replace(SPECIAL_DASHES, '-')
  if (textLength(line) > MAX_TIP_TEXT_LENGTH) return null
  const sanitized = PRIVATE_DETAILS.reduce(
    (result, [pattern, replacement]) => result.replace(pattern, replacement),
    line
  )
  return textLength(sanitized) > MAX_TIP_TEXT_LENGTH ? null : sanitized
}

function mentionsNumber(text: string): boolean {
  return (
    /\d/.test(text) ||
    foldText(text)
      .split(/[^a-z]+/)
      .some((word) => NUMBER_WORDS.has(word))
  )
}

/** The part of the text the AI points at; nothing when the AI wrote the words itself */
function ownWords(note: string | null | undefined, text: string): string | undefined {
  const candidate = toOneLine(note ?? '')
  if (!candidate) return undefined
  const literal = candidate.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')
  const words = new RegExp(literal, 'iu').exec(text)?.[0].replace(PLACEHOLDERS, '')
  return words ? truncateText(toOneLine(words), MAX_AI_NOTE_LENGTH).trim() || undefined : undefined
}

function readAiDate(date: z.infer<typeof dateSchema>, clock: TipTextClock): DateReading {
  if (!date) return { ok: true, date: defaultDate(clock), needsConfirmation: true }
  if ('daysAgo' in date) return readRelativeDay(date.daysAgo, clock)
  return readMonthDay(date.month, date.day, date.year ?? null, clock)
}

function confirmFirst(intent: TipDataIntent | null): AiTipTextIntent {
  return intent ? { ...intent, needsConfirmation: true } : unclear('INVALID_AMOUNT')
}

async function readTipTextWithAi(text: string, clock: TipTextClock): Promise<AiTipTextIntent> {
  const sanitized = sanitizeForAi(text)
  if (!sanitized || !mentionsNumber(sanitized)) return unclear('NOT_UNDERSTOOD')

  const response = await generateJsonContent<unknown>(getTipTextPrompt(sanitized), undefined, {
    isPrivate: true,
  }).catch(() => ({ success: false, data: undefined, error: 'Request failed' }))
  const parsed = aiResponseSchema.safeParse(response.data)
  if (!response.success || !parsed.success) {
    // Never the text or the answer: both are private
    console.warn(`[TipLog] AI could not read a text: ${response.error ?? 'unexpected answer'}`)
    return unclear('NOT_UNDERSTOOD')
  }
  if (parsed.data.intent === 'UNCLEAR') return unclear('NOT_UNDERSTOOD')

  const reading = parsed.data
  const day = readAiDate(reading.date, clock)
  if (!day.ok) return unclear(day.problem)

  switch (reading.intent) {
    case 'DAY_OFF':
      return { type: 'DAY_OFF', date: day.date, needsConfirmation: true }
    case 'ONE_NUMBER':
      return confirmFirst(buildOneNumber(reading.amount, day.date, true))
    case 'LOG': {
      const log = buildLog(reading, day.date, true)
      const note = ownWords(reading.note, sanitized)
      return confirmFirst(log && note ? { ...log, note } : log)
    }
  }
}

/**
 * `clock.now` must be when the text was received, not when it is processed: a
 * late job would otherwise log the tips on the wrong day.
 */
export async function readTipText(text: string, clock: TipTextClock): Promise<TipTextIntent> {
  const intent = readTipTextByRules(text, clock)
  const mayAskAi = intent.type === 'UNCLEAR' && intent.reason === 'NOT_UNDERSTOOD'
  return mayAskAi ? readTipTextWithAi(text, clock) : intent
}
