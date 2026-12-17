/** Texts that ask for something instead of reporting tips */
import { unclear, type TipCommandIntent, type UnclearIntent } from './tip-text-intents'

/** Twilio's reserved opt-out and opt-in words, and the Vietnamese one our invitation uses */
const STOP_WORDS = new Set(
  'stop stopall unsubscribe cancel end quit revoke optout ngung'.split(' ')
)
const START_WORDS = new Set(['start', 'yes', 'unstop'])
/** What may follow a stop word without changing it: "quit texting me", "end now" */
const STOP_FOLLOWERS = new Set(
  'all me now these to texts texting messages messaging sending reminders nhan gui tin'.split(' ')
)
/**
 * Refusals in a sentence, read without accents, polite words and "ok", "hey" in
 * front or "thanks" at the end. Other words may turn the meaning around ("don't
 * text me on Sunday"), except after "anymore" or "nua": then all is said.
 */
const ENGLISH_REFUSALS: readonly RegExp[] = [
  // "stop by", "stop working", "stop lam" are about something else; with a number it may be a tip
  /^stop\b(?! (?:by|at|working|lam)\b)\D*$/,
  /^\D*\b(?:unsubscribe|optout)\b\D*$/,
  /^(?:(?:can|could) you )?stop (?:texting|sending|messaging)\b/,
  /^(?:do not|don t|dont) (?:text|message) me(?:(?: (?:ever|now|texts|messages))*$|(?: ever)? (?:any ?more|again)\b)/,
  /^no more (?:texts?|messages?|texting)\b/,
  /^remove me\b/,
]
const VIETNAMESE_REFUSALS: readonly RegExp[] = [
  // "dung nhan tin", "ngung gui tin nhan cho toi", "dung nhan cho em"
  /^(?:(?:xin|thoi|toi|minh|chi) )*(?:dung|ngung) (?:co )?(?:nhan|gui)(?:(?: (?:tin|nhan|cho|toi|minh|chi|anh))+$|(?: (?:tin|nhan|cho|toi|minh|chi|anh))* nua\b)/,
  // "khong muon nhan tin nhan nay"
  /^(?:(?:toi|minh|chi) )*(?:khong|ko) muon nhan(?: (?:tin|nhan|nay|nua))+$/,
  // "khong nhan tin nua", "dung text nua"
  /^(?:(?:toi|minh|thoi|chi) )*(?:dung|ngung|khong|ko)(?: (?:co|muon|can|toi|minh))* (?:nhan|gui|text)(?: (?:tin|nhan|text|cho|toi|minh))* nua$/,
]
/** "đúng" (right) and "dùng" (use) look like "đừng" (do not) once the accents are gone */
const LOOKS_LIKE_DO_NOT = /đúng|dùng/i

/** Politeness that changes nothing: "da", "a", "nha", "nhe", "em" */
export const POLITE_WORDS: ReadonlySet<string> = new Set(['da', 'a', 'nha', 'nhe', 'em'])
const PLEASE = new Set(['please', 'pls', 'plz'])
const OPENERS = /^(?:(?:ok|okay|hey|hi|chi|anh|oi) )+/
const CLOSERS = /(?: (?:thanks|thank you|thx|cam on)(?: (?:chi|anh))?)+$/

/** Words of our own menus and the option they belong to: "1 = dung", "2 = cong them" */
const MENU_WORDS: ReadonlyMap<string, number> = new Map([
  ...['dung', 'ok', 'yes', 'thay', 'bang'].map((word) => [word, 1] as const),
  ...['sai', 'no', 'cong', 'them'].map((word) => [word, 2] as const),
])

const COMMANDS: Readonly<Record<string, Exclude<TipCommandIntent['type'], 'CHOICE' | 'KIND'>>> = {
  tong: 'TOTAL',
  'tong cong': 'TOTAL',
  'tong thang': 'TOTAL',
  'tong thang nay': 'TOTAL',
  'thang nay': 'TOTAL',
  total: 'TOTAL',
  sua: 'EDIT',
  'sua lai': 'EDIT',
  edit: 'EDIT',
  link: 'LINK',
  'gui link': 'LINK',
  help: 'HELP',
  info: 'HELP',
  giup: 'HELP',
  'huong dan': 'HELP',
  tip: 'JOIN',
  tips: 'JOIN',
}

/**
 * Looked for before amounts and commands: a refusal must not be missed, also
 * when it is more than the exact word Twilio blocks by itself.
 */
export function readConsentWord(text: string, folded: string): TipCommandIntent | null {
  const sentence = folded
    .replace(/\bopt\W+(?:me\W+)?out\b/g, 'optout')
    .split(/[^a-z0-9]+/)
    .filter((word) => word && !POLITE_WORDS.has(word) && !PLEASE.has(word))
    .join(' ')
    .replace(OPENERS, '')
    .replace(CLOSERS, '')
  const [first, ...rest] = sentence.split(' ')

  const isStop =
    (STOP_WORDS.has(first) && rest.every((word) => STOP_FOLLOWERS.has(word))) ||
    ENGLISH_REFUSALS.some((refusal) => refusal.test(sentence)) ||
    (!LOOKS_LIKE_DO_NOT.test(text.normalize('NFC')) &&
      VIETNAMESE_REFUSALS.some((refusal) => refusal.test(sentence)))
  if (isStop) return { type: 'STOP' }
  return START_WORDS.has(sentence) ? { type: 'START' } : null
}

export function readCommand(
  folded: string,
  tokens: string[]
): TipCommandIntent | UnclearIntent | null {
  if (/^[\s?]*\?[\s?]*$/.test(folded)) return { type: 'HELP' }

  const words = tokens.filter((token) => !POLITE_WORDS.has(token))
  const [first, ...rest] = words
  // "1" answers a menu, "$1" is an amount
  if (/^[1-9]$/.test(first) && rest.every((word) => MENU_WORDS.has(word))) {
    const n = Number(first)
    // "1 sai": the digit says one thing and the word another
    const isConsistent = rest.every((word) => MENU_WORDS.get(word) === n)
    return isConsistent ? { type: 'CHOICE', n } : unclear('AMBIGUOUS_NUMBER')
  }
  const command = words.join(' ')
  return Object.hasOwn(COMMANDS, command) ? { type: COMMANDS[command] } : null
}
