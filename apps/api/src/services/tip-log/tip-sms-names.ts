/** Finds out which tech on a shared phone a text is about: "lan 45 30" or "45 30 Lan" */
import { foldText } from './tip-text-normalize'
import { cleanText } from './tip-text-input'

/** Keeps the sign of "lan -45": only a dash between words or glued to the name is a separator */
const FIRST_WORD = /^[\s:;,.=-]*(\p{L}[\p{L}\p{M}'.]*)(?:[\s:;,=]|-(?=\s)|(?<=[\p{L}\p{M}'.])-)*/u
const LAST_WORD = /[\s:;,=-]*(?<![\p{L}\p{M}'.])(\p{L}[\p{L}\p{M}'.]*)[\s.!]*$/u

/**
 * Names that also mean something in a text about tips: "mai" is tomorrow, "minh"
 * is "I", "lam" is "made", "vo" is "wife", "le" a holiday and "thu hai" is Monday.
 */
const COMMON_WORDS = new Set(
  (
    'mai mot hai ba bon tu nam sau bay tam chin muoi tram thu chu nhat kia qua truoc hom ngay nay ' +
    'tuan thang sang trua chieu dem toi minh anh chi co chu bac ban hong khong ko chua dung huy thoi ' +
    'lam nhan duoc kiem dong toan loi luong thi dang bao tai ngan vang tien the mat cong tong them dua ' +
    'gui tra giao boa xong het nua chac no van con cho khach da a nha nhe em may april june bill cash ' +
    'vo chong chau me ma bo cha cau mo di ong be ut noi ngoai chung cung tho le tet ho ha lai my do ' +
    'ghi luu tinh lay ve om dau met so moi ta vu cam'
  ).split(' ')
)
/** "lan 45 30" and "lan nghi": nothing but the name and the tips */
const PLAIN_TIPS = /^(?:nghi|off|\$?\d[\d.]*\$?[\s/,-]+\$?\d[\d.]*\$?)[\s.!]*$/

/** Lower case words as typed, accents kept */
export const splitWords = (text: string) =>
  text
    .normalize('NFC')
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean)
/** Couples share phones: "vo" is the wife of Hung Vo, not Hung Vo */
const RELATIVES = new Set(['vo', 'chong', 'me', 'ma', 'bo', 'ba', 'con', 'em'])
export const isRelative = (typed: string) => RELATIVES.has(foldText(typed))

export const hasAccents = (word: string) => /\p{M}/u.test(word.normalize('NFD'))

/** "tiền" is not the name Tiến; without accents on either side any spelling is fine */
export function isNameWord(typed: string, name: string): boolean {
  const word = typed.normalize('NFC').toLowerCase()
  return splitWords(name).some((part) =>
    hasAccents(word) && hasAccents(part) ? word === part : foldText(word) === foldText(part)
  )
}

/**
 * Whether the word may be no name at all. Written with the accents of the name it
 * is one; with other accents ("làm" for Lam) it probably is another word. Except
 * "đồng", which is money as well: "45 30 đồng".
 */
export function isCommonWord(typed: string, name: string): boolean {
  const word = typed.normalize('NFC').toLowerCase()
  if (hasAccents(word) && word !== 'đồng' && splitWords(name).includes(word)) return false
  return COMMON_WORDS.has(foldText(word))
}

export interface NamedPerson<T> {
  person: T
  /** The text without the name */
  rest: string
  isCommonWord: boolean
  /** A clear name with nothing but tips; anything else is confirmed before it is saved */
  isPlain: boolean
}

function takeNames<T extends { displayName: string }>(
  text: string,
  people: T[],
  pattern: RegExp
): NamedPerson<T> | null {
  let candidates = people
  let rest = text
  const typedNames: string[] = []
  for (let match = pattern.exec(rest); match; match = pattern.exec(rest)) {
    const typed = match[1].replace(/['.]+$/, '')
    const matching = candidates.filter(({ displayName }) => isNameWord(typed, displayName))
    if (matching.length === 0) break
    candidates = matching
    typedNames.push(typed)
    rest = rest.slice(0, match.index) + rest.slice(match.index + match[0].length)
  }
  if (typedNames.length === 0 || candidates.length !== 1 || !rest.trim()) return null
  const [person] = candidates
  const isCommon = typedNames.some((typed) => isCommonWord(typed, person.displayName))
  // "thợ" for a stored "Tho": no word list is complete
  const isExact = typedNames.every(
    (typed) =>
      !hasAccents(typed) ||
      splitWords(person.displayName).includes(typed.normalize('NFC').toLowerCase())
  )
  const isPlain = !isCommon && isExact && PLAIN_TIPS.test(foldText(rest).trim())
  return { person, rest: rest.trim(), isCommonWord: isCommon, isPlain }
}

/** Null when no name is given or when it fits several people; never a guess */
export function takePersonName<T extends { displayName: string }>(
  text: string,
  people: T[]
): NamedPerson<T> | null {
  const line = cleanText(text)
  return takeNames(line, people, FIRST_WORD) ?? takeNames(line, people, LAST_WORD)
}
