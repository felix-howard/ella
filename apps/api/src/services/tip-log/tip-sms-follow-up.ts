/** Amounts that are sent while a question about earlier amounts is still open */
import type { WorkDate } from './tip-dates'
import type { TipQuestion } from './tip-sms-questions'
import { defaultDate, isDateLike } from './tip-text-dates'
import type { TipDataIntent, TipTextClock, TipTextIntent } from './tip-text-intents'
import { foldText, prepareText } from './tip-text-normalize'

const DAY_WORDS = new Set(
  (
    'today yesterday hom ngay nay qua kia truoc thang thu nhat ' +
    'mon monday tue tuesday wed wednesday thur thursday fri friday sat saturday sun sunday'
  ).split(' ')
)

function mentionsDay(text: string): boolean {
  return prepareText(foldText(text)).tokens.some((token) => {
    const [, first, second] = /^(\d{1,2})\/(\d{1,2})(?:\/\d+)?$/.exec(token) ?? []
    return DAY_WORDS.has(token) || (second && isDateLike(Number(first), Number(second)))
  })
}

const isData = (intent: TipTextIntent): intent is TipDataIntent =>
  intent.type === 'LOG' || intent.type === 'DAY_OFF' || intent.type === 'ONE_NUMBER'

const isOneSided = (intent: TipDataIntent): intent is Extract<TipDataIntent, { type: 'LOG' }> =>
  intent.type === 'LOG' && Number(intent.cash) > 0 !== Number(intent.card) > 0

function questionDay(question: TipQuestion): WorkDate | null {
  if (question.type !== 'PERSON') return question.intent.date
  return 'date' in question.request ? question.request.date : null
}

type OneNumber = Extract<TipDataIntent, { type: 'ONE_NUMBER' }>

/** The single amount the question is about, not yet known to be cash or card */
function openAmount(question: TipQuestion): OneNumber | null {
  if (question.type === 'KIND') return question.intent
  if (question.type !== 'PERSON' || question.request.type !== 'ONE_NUMBER') return null
  return question.request
}

/**
 * "45", then "30", "the 30" or "45 tien mat" while "cash or card?" is open: the
 * missing half, which gets confirmed, or the answer. Null for anything else.
 */
function completeAmount(
  amount: string,
  next: TipDataIntent,
  /** Amount or day were concluded, and the tech has not read them in a question yet */
  isUnseenGuess: boolean
): TipDataIntent | null {
  if (next.type === 'ONE_NUMBER') {
    if (next.amount === amount) return null
    const { date } = next
    return { type: 'LOG', cash: amount, card: next.amount, date, needsConfirmation: true }
  }
  if (!isOneSided(next)) return null
  const isCash = Number(next.cash) > 0
  if ((isCash ? next.cash : next.card) === amount) {
    return { ...next, needsConfirmation: next.needsConfirmation || isUnseenGuess }
  }
  return { ...next, [isCash ? 'card' : 'cash']: amount, needsConfirmation: true }
}

export interface FollowUp {
  intent: TipTextIntent
  /** Set when the text completes what was asked about this tip log */
  tipLogId?: string
}

/**
 * Reads tips together with the open question. Someone correcting or splitting the
 * tips of yesterday rarely repeats the day or the first amount: without a day of
 * its own the text is about the day of the question. Whatever is concluded here is
 * confirmed with the tech, except a plain answer to "cash or card?" from someone
 * who has read the amount and the day in that question.
 */
export function readFollowUp(
  question: TipQuestion,
  intent: TipTextIntent,
  text: string,
  clock: TipTextClock,
  /** The tech named in the text, if any */
  namedId: string | undefined,
  hasReadQuestion: boolean
): FollowUp {
  const day = questionDay(question)
  if (!day || !isData(intent)) return { intent }
  // Any other day than the default one was read from the text
  const isUndated = intent.date === defaultDate(clock) && !mentionsDay(text)
  if (intent.date !== day && !isUndated) return { intent }
  const sameDay = { ...intent, date: day }

  const askedId = question.type === 'PERSON' ? undefined : question.tipLogId
  const open = openAmount(question)
  if (open && (!askedId || !namedId || askedId === namedId)) {
    // "Tip cua ai?" shows neither the amount nor the day
    const isShown = question.type === 'KIND' && hasReadQuestion
    const isUnseenGuess = !isShown && (open.needsConfirmation || intent.date !== day)
    const completed = completeAmount(open.amount, sameDay, isUnseenGuess)
    if (completed) return { intent: completed, tipLogId: askedId }
  }
  // "the 40" may correct one half only; the question shows that the other is $0
  const needsConfirmation =
    intent.needsConfirmation || intent.date !== day || (!open && isOneSided(intent))
  return { intent: { ...sameDay, needsConfirmation } }
}
