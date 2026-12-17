/** Reads a text as the answer to the question that is open with that phone */
import { hasAccents, isCommonWord, isNameWord, isRelative, splitWords } from './tip-sms-names'
import { canAddTo, type TipQuestion } from './tip-sms-questions'
import { POLITE_WORDS } from './tip-text-commands'
import { foldText } from './tip-text-normalize'

export interface TipAnswer {
  /** Number of the chosen option, from 1; one more than the options means "leave it as it is" */
  option: number
  /**
   * The text says what is meant ("tien mat", "Lan"). "1" or "yes" mean something
   * only to someone who has seen the question.
   */
  isSelfExplaining: boolean
  /** "tien mat" or "ok", without the number of the option */
  isInWords: boolean
}

const phrases = (list: string) => list.split(', ').map((phrase) => phrase.split(' '))

/** With their accents: "cô" (miss) is not "có" (yes), and "thế" (so) is not "thẻ" (card) */
const CASH = phrases('tiền mặt, mặt, tm, cash')
const CARD = phrases('thẻ, tiền thẻ, cà thẻ, quẹt thẻ, card, credit')
const YES = phrases(
  'yes, y, yeah, yep, ok, oke, okay, correct, right, có, đúng, đúng rồi, đúng vậy, phải, phải rồi, chính xác, dạ, vâng, ừ, uh, uhm'
)
const NO = phrases(
  'no, nope, n, wrong, sai, sai rồi, không, ko, không đúng, ko đúng, không phải, ko phải'
)
const REPLACE = phrases('thay, thay bằng, thay thế, change, replace')
const ADD = phrases('cộng, cộng thêm, thêm, add, add to it')
const KEEP = phrases('giữ, giữ nguyên, keep, không, ko, no, sai, thôi, hủy, huỷ')

/**
 * Without accents these could be other words as well ("the a" is "thẻ ạ" or
 * "thế à", "thay roi" is "I saw it"). They count only with these words around them.
 */
const DOUBTFUL: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['co', new Set(['da'])],
  ['the', new Set(['da'])],
  ['mat', new Set(['da', 'a'])],
  ['thay', new Set(['da'])],
  ['dung', new Set(['da', 'a', 'em'])],
])
/** Called from one person to another, without changing the answer: "đúng rồi chị ơi" */
const ADDRESS_WORDS = new Set(['chi', 'anh', 'oi', 'cam', 'on'])
const ALREADY = new Set(['roi'])
/** Besides those, words around a number: "số 1", "chọn 1", "1 cô ơi" */
const NUMBER_COMPANIONS = new Set(['so', 'chon', 'option', 'number', 'co'])

/** A word as it was typed, and without accents */
interface Word {
  typed: string
  plain: string
}

const toWords = (text: string): Word[] =>
  splitWords(text).map((typed) => ({ typed, plain: foldText(typed) }))

function isSameWord(word: Word, expected: string): boolean {
  if (hasAccents(word.typed)) return word.typed === expected
  // "đung" without its tone is still not a word with a plain "d"
  return word.plain === foldText(expected) && (word.typed === word.plain || /đ/.test(expected))
}

const isOneOf = (words: Word[], options: string[][]) =>
  options.some(
    (option) =>
      option.length === words.length &&
      option.every((part, index) => isSameWord(words[index], part))
  )

const without = (words: Word[], ...ignored: ReadonlySet<string>[]) =>
  words.filter(({ plain }) => !ignored.some((set) => set.has(plain)))

/** Whether the text, politeness aside, is one of the phrases */
function says(words: Word[], options: string[][]): boolean {
  const readings = [
    words,
    without(words, POLITE_WORDS),
    without(words, POLITE_WORDS, ADDRESS_WORDS),
    without(words, POLITE_WORDS, ADDRESS_WORDS, ALREADY),
  ]
  return readings.some((rest) => {
    if (!isOneOf(rest, options)) return false
    const companions =
      rest.length === 1 && !hasAccents(rest[0].typed) && DOUBTFUL.get(rest[0].plain)
    return !companions || words.every((word) => word === rest[0] || companions.has(word.plain))
  })
}

function optionFromNames(words: Word[], names: string[]): number | null {
  for (const wanted of [words, without(words, POLITE_WORDS, ADDRESS_WORDS)]) {
    if (wanted.length === 0 || wanted.every(({ typed }) => isRelative(typed))) continue
    const matches = names.flatMap((name, index) => {
      // "mình" (me) is not Minh, and "hủy" (cancel) is not Huy
      const isName = ({ typed }: Word) =>
        isNameWord(typed, name) && !(hasAccents(typed) && isCommonWord(typed, name))
      return wanted.every(isName) ? [index + 1] : []
    })
    if (matches.length === 1) return matches[0]
  }
  return null
}

function optionFromWords(question: TipQuestion, words: Word[], names: string[]): number | null {
  switch (question.type) {
    case 'PERSON':
    case 'WORKPLACE':
      return optionFromNames(words, names)
    case 'KIND':
      return says(words, CASH) ? 1 : says(words, CARD) ? 2 : null
    case 'CONFIRM':
      return says(words, YES) ? 1 : says(words, NO) ? 2 : null
    case 'EXISTING': {
      if (says(words, REPLACE)) return 1
      const canAdd = canAddTo(question)
      if (canAdd && says(words, ADD)) return 2
      return says(words, KEEP) ? (canAdd ? 3 : 2) : null
    }
  }
}

/** Null when the text is not an answer: then it is read like any other text */
export function readTipAnswer(
  question: TipQuestion,
  text: string,
  /** People or salons to choose from, as they are stored */
  names: string[]
): TipAnswer | null {
  const all = toWords(text)
  const numbers = all.filter(({ plain }) => /\d/.test(plain))
  const words = all.filter(({ plain }) => !/\d/.test(plain))
  // "$2" is an amount, not the second option
  if (numbers.length > 1 || (numbers.length === 1 && text.includes('$'))) return null

  const fromWords = words.length ? optionFromWords(question, words, names) : null
  if (numbers.length === 0) {
    const needsQuestion = question.type === 'CONFIRM' || question.type === 'EXISTING'
    return fromWords
      ? { option: fromWords, isSelfExplaining: !needsQuestion, isInWords: true }
      : null
  }

  const number = /^[1-9]$/.test(numbers[0].plain) ? Number(numbers[0].plain) : null
  if (number === null || number > (names.length || 2)) return null
  // "1 sai": the number says one thing and the word another
  const isConsistent =
    fromWords === number ||
    without(words, POLITE_WORDS, ADDRESS_WORDS, ALREADY, NUMBER_COMPANIONS).length === 0
  return isConsistent ? { option: number, isSelfExplaining: false, isInWords: false } : null
}
