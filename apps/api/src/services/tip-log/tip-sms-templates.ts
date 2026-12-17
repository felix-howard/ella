/**
 * Every text the tip number sends, in both languages. No accents and one
 * segment, also with the longest names and amounts (see the tests).
 */
import { Prisma, type Language } from '@ella/db'
import { monthOf, type WorkDate } from './tip-dates'
import type { TipEntrySnapshot } from './tip-entry-values'
import {
  firstThatFits,
  formatDay,
  formatDayInWords,
  formatMoney,
  formatOptions,
  monthInWords,
  SMS_SEGMENT_LENGTH,
} from './tip-sms-format'
import type { UnclearReason } from './tip-text-intents'
import type { TipTotals } from './tip-totals'

/** Longest name put in front of a text */
export const MAX_SMS_NAME_LENGTH = 18

export type TipDayValues = Pick<TipEntrySnapshot, 'cashAmount' | 'cardAmount' | 'isDayOff'>

/** Whose day it is. Names are plain and only given when there is more than one to mix up. */
export interface TipDayLabel {
  person?: string
  workplace?: string
  date: WorkDate
  /** The day the tech wrote, to leave out the current year */
  today: WorkDate
}

type SmsUnclearReason = Exclude<UnclearReason, 'REACTION'>

export interface TipSmsCopy {
  saved(day: TipDayLabel, values: TipDayValues, month: TipTotals): string
  kept(day: TipDayLabel, values: TipDayValues): string
  askKind(day: TipDayLabel, amount: string): string
  askConfirm(day: TipDayLabel, values: TipDayValues, hasNote: boolean): string
  askExisting(day: TipDayLabel, existing: TipDayValues, next: TipDayValues, canAdd: boolean): string
  askPerson(names: string[]): string
  askWorkplace(names: string[]): string
  total(month: TipTotals, year: TipTotals, today: WorkDate): string
  link(person: string, url: string): string
  joined(person: string, url: string): string
  /** Sent by staff: who writes, what it is, how often, and how to stop */
  invite(office: string, person: string, url: string): string
  /** Sent by staff to a tech who has agreed to texts before, after the link changed */
  newLink(person: string, url: string): string
  /** `person` only when the phone is shared */
  remindDay(person?: string): string
  /** Once a week, after daily reminders stayed unanswered */
  remindWeek(person: string | undefined, missingDays: number, url: string): string
  /** On the first days of a month: `month` is any day of the month before */
  monthSummary(person: string | undefined, month: WorkDate, totals: TipTotals, url: string): string
  /** Once in January, when last year is not signed yet */
  signYear(person: string | undefined, year: number, url: string): string
  edit(url: string): string
  help(): string
  started(): string
  stopped(): string
  /** `otherDay` is set when the refused tips were not about today */
  sendAgain(otherDay?: TipDayLabel): string
  photo(): string
  unclear(reason: SmsUnclearReason): string
  yearLocked(year: number): string
  notSaved(): string
  /** For phones without a tip log: says nothing about who is a client */
  contactOffice(): string
  tryAgain(): string
}

const prefix = (person?: string) => (person ? `${person}: ` : '')
const money = (totals: TipTotals) => ({
  cash: formatMoney(totals.cash),
  card: formatMoney(totals.card),
  total: formatMoney(totals.total),
})
const dayTotal = ({ cashAmount, cardAmount }: TipDayValues) =>
  formatMoney(new Prisma.Decimal(cashAmount).plus(cardAmount))
/** The office may be shortened but is never left out: the tech has to know who is asking */
const invitation = (
  office: string,
  intro: (person: string) => string,
  names: string[],
  end: string
) => {
  const versions = names.map((name) => intro(name) + end)
  const room = SMS_SEGMENT_LENGTH - versions[versions.length - 1].length
  return firstThatFits(
    ...versions.map((version) => office + version),
    office.slice(0, room).trim() + versions[versions.length - 1]
  )
}
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
const isSameMonth = (a: WorkDate, b: WorkDate) => a.slice(0, 7) === b.slice(0, 7)
const monthLabel = (date: WorkDate) => `${Number(date.slice(5, 7))}/${date.slice(0, 4)}`

function optionsText(before: string, names: string[]): string {
  return `${before}${formatOptions(names, SMS_SEGMENT_LENGTH - before.length)}`
}

const viValues = ({ cashAmount, cardAmount, isDayOff }: TipDayValues) =>
  isDayOff ? 'nghi' : `mat ${formatMoney(cashAmount)}, the ${formatMoney(cardAmount)}`
const viPlace = ({ workplace }: TipDayLabel) => (workplace ? ` tai ${workplace}` : '')

const VI_UNCLEAR: Record<SmsUnclearReason, string> = {
  NOT_UNDERSTOOD: 'Chua hieu. Nhan 2 so: tien mat roi the. Vi du: 45 30. Ngung nhan tin: STOP',
  AMBIGUOUS_NUMBER:
    'Chua ro so tien. Nhan 2 so, cach nhau bang khoang trang: tien mat roi the. Vi du: 45 30',
  AMBIGUOUS_DATE:
    'Chua ro ngay nao. Moi ngay nhan 1 tin: thang/ngay, tien mat, the. Vi du: 12/15 45 30',
  INVALID_AMOUNT: 'Moi so phai tu $0 den $9,999.99. Nhan 2 so: tien mat roi the. Vi du: 45 30',
  INVALID_DATE: 'Ngay chua dung. Nhan thang/ngay, tien mat, the. Vi du: 12/15 45 30',
  FUTURE_DATE: 'Ngay do chua toi. Nhan lai thang/ngay, tien mat, the. Vi du: 12/15 45 30',
  DATE_TOO_OLD: 'Ngay do qua lau, khong ghi qua tin nhan duoc. Vui long lien he van phong thue.',
}

const VI: TipSmsCopy = {
  saved(day, values, month) {
    const dayText = `${prefix(day.person)}Da ghi ${formatDay(day.date, day.today)}${viPlace(day)}: `
    const amounts = values.isDayOff ? 'nghi.' : `${viValues(values)}, tong ${dayTotal(values)}.`
    const label = isSameMonth(day.date, day.today) ? 'Thang nay' : `Thang ${monthLabel(day.date)}`
    const monthText = ` ${label} ${formatMoney(month.total)}.`
    const hint = ' Sai thi nhan SUA.'
    return firstThatFits(
      dayText + amounts + monthText + hint,
      dayText + amounts + hint,
      dayText + amounts
    )
  },
  kept: (day, values) =>
    `${prefix(day.person)}Da giu nguyen ${formatDay(day.date, day.today)}${viPlace(day)}: ${viValues(values)}.`,
  askKind: (day, amount) =>
    `${prefix(day.person)}${formatMoney(amount)} ngay ${formatDayInWords(day.date, day.today, 'VI')} la tien mat hay the? Nhan 1 = tien mat, 2 = the.`,
  askConfirm: (day, values, hasNote) =>
    `${prefix(day.person)}${capitalize(viValues(values))}${hasNote ? ', kem ghi chu' : ''}, ngay ${formatDayInWords(day.date, day.today, 'VI')}, dung khong? Nhan 1 = dung, 2 = sai.`,
  askExisting: (day, existing, next, canAdd) =>
    `${prefix(day.person)}${formatDay(day.date, day.today)}${viPlace(day)} da ghi ${viValues(existing)}. Nhan 1 = thay bang ${viValues(next)}, 2 = ${canAdd ? 'cong them' : 'giu nguyen'}.`,
  askPerson: (names) => optionsText('Tip cua ai? Nhan so: ', names),
  askWorkplace: (names) => optionsText('Tip cua tiem nao? Nhan so: ', names),
  total(month, year, today) {
    const { cash, card, total } = money(month)
    return `Thang ${monthLabel(today)}: mat ${cash}, the ${card}, tong ${total}. Ca nam: ${money(year).total}.`
  },
  link: (person, url) =>
    firstThatFits(`So tip cua ${person || 'ban'}: ${url}`, `So tip cua ban: ${url}`),
  joined(person, url) {
    const how = 'Nhac moi toi + moi thang. Tra loi mat, the: 45 30. Ngung: STOP'
    return firstThatFits(
      `So tip cua ${person || 'ban'}: ${url}\n${how}`,
      `So tip cua ban: ${url}\n${how}`,
      `So tip: ${url}\n${how}`,
      `So tip: ${url}\nNhac moi toi + moi thang. Ngung: STOP`
    )
  },
  invite: (office, person, url) =>
    invitation(
      office || 'Van phong thue',
      (name) => ` moi ${name} ghi tip: ${url}`,
      [person || 'ban', 'ban'],
      '\nNhan YES: nhac moi toi + moi thang. STOP: ngung'
    ),
  newLink: (person, url) =>
    firstThatFits(
      `Link moi vao so tip cua ${person || 'ban'}: ${url}`,
      `Link moi vao so tip: ${url}`
    ),
  remindDay: (person) =>
    `${prefix(person)}Hom nay duoc bao nhieu tip? Nhan 2 so: tien mat roi the. Vi du 45 30. Nghi thi nhan NGHI.`,
  remindWeek: (person, missing, url) =>
    `${prefix(person)}Tuan qua con thieu ${missing} ngay. Ghi bu tai: ${url}\nNgung nhan tin: STOP`,
  monthSummary(person, month, totals, url) {
    const { cash, card, total } = money(totals)
    const label = `${prefix(person)}Tip thang ${monthOf(month)}:`
    const end = `tong ${total}. Gui bao cao cho tiem: ${url}`
    return firstThatFits(`${label} mat ${cash}, the ${card}, ${end}`, `${label} ${end}`)
  },
  signYear: (person, year, url) =>
    firstThatFits(
      `${prefix(person)}So tip ${year} chua ky. Xem va ky ten: ${url}\nNgung nhan tin: STOP`,
      `${prefix(person)}So tip ${year} chua ky. Xem va ky ten: ${url}\nNgung: STOP`
    ),
  edit: (url) => `Muon sua: nhan ngay va 2 so dung, vi du 12/17 45 30, hoac mo ${url}`,
  help: () =>
    'Moi toi nhan 2 so: tien mat roi the, vi du 45 30. Nghi lam: NGHI. Xem tong: TONG. Sua: SUA. Trang cua ban: LINK. Ngung nhan tin: STOP',
  started: () =>
    'Cam on ban. Moi toi nhan 2 so: tien mat roi the. Vi du: 45 30. Moi thang co 1 tin tong ket. Ngung nhan tin: STOP',
  stopped: () => 'Da ngung nhan tin. Nhan START de nhan lai.',
  sendAgain: (day) =>
    day
      ? `Chua ghi gi ca. Nhan lai ngay, tien mat, the giup em. Vi du: ${formatDay(day.date, day.today)} 45 30`
      : 'Chua ghi gi ca. Nhan lai 2 so giup em: tien mat roi the. Vi du: 45 30',
  photo: () => 'Chua doc duoc hinh. Nhan 2 so giup em, vi du: 45 30',
  unclear: (reason) => VI_UNCLEAR[reason],
  yearLocked: (year) => `So tip nam ${year} da chot. Can sua thi lien he van phong thue.`,
  notSaved: () => 'Chua ghi duoc. Vui long lien he van phong thue de duoc giup.',
  contactOffice: () =>
    'So dien thoai nay chua dung duoc so tip. Vui long lien he van phong thue de duoc giup.',
  tryAgain: () => 'He thong dang ban, chua xu ly duoc tin vua roi. Nhan lai sau vai phut giup em.',
}

const enValues = ({ cashAmount, cardAmount, isDayOff }: TipDayValues) =>
  isDayOff ? 'day off' : `cash ${formatMoney(cashAmount)}, card ${formatMoney(cardAmount)}`
const enPlace = ({ workplace }: TipDayLabel) => (workplace ? ` at ${workplace}` : '')

const EN_UNCLEAR: Record<SmsUnclearReason, string> = {
  NOT_UNDERSTOOD:
    'Sorry, I did not get that. Send 2 numbers: cash then card. Example: 45 30. To stop texts: STOP',
  AMBIGUOUS_NUMBER:
    'Which amount is it? Send 2 numbers with a space between: cash then card. Example: 45 30',
  AMBIGUOUS_DATE:
    'Which day is it? Send one text per day: month/day, cash, card. Example: 12/15 45 30',
  INVALID_AMOUNT:
    'Each amount must be $0 to $9,999.99. Send 2 numbers: cash then card. Example: 45 30',
  INVALID_DATE: 'That date does not exist. Send month/day, cash, card. Example: 12/15 45 30',
  FUTURE_DATE: 'That day has not come yet. Send month/day, cash, card. Example: 12/15 45 30',
  DATE_TOO_OLD: 'That day is too long ago to log by text. Please contact your tax office.',
}

const EN: TipSmsCopy = {
  saved(day, values, month) {
    const dayText = `${prefix(day.person)}Saved ${formatDay(day.date, day.today)}${enPlace(day)}: `
    const amounts = values.isDayOff ? 'day off.' : `${enValues(values)}, total ${dayTotal(values)}.`
    const label = isSameMonth(day.date, day.today) ? 'This month' : monthLabel(day.date)
    const monthText = ` ${label} ${formatMoney(month.total)}.`
    const hint = ' Wrong? Text EDIT.'
    return firstThatFits(
      dayText + amounts + monthText + hint,
      dayText + amounts + hint,
      dayText + amounts
    )
  },
  kept: (day, values) =>
    `${prefix(day.person)}Kept ${formatDay(day.date, day.today)}${enPlace(day)}: ${enValues(values)}.`,
  askKind: (day, amount) =>
    `${prefix(day.person)}Is ${formatMoney(amount)} on ${formatDayInWords(day.date, day.today, 'EN')} cash or card? Reply 1 = cash, 2 = card.`,
  askConfirm: (day, values, hasNote) =>
    `${prefix(day.person)}${capitalize(enValues(values))}${hasNote ? ', with your note' : ''}, on ${formatDayInWords(day.date, day.today, 'EN')}, correct? Reply 1 = yes, 2 = no.`,
  askExisting: (day, existing, next, canAdd) =>
    `${prefix(day.person)}${formatDay(day.date, day.today)}${enPlace(day)} has ${enValues(existing)}. Reply 1 = change to ${enValues(next)}, 2 = ${canAdd ? 'add to it' : 'keep'}.`,
  askPerson: (names) => optionsText('Whose tips? Reply: ', names),
  askWorkplace: (names) => optionsText('Which salon? Reply: ', names),
  total(month, year, today) {
    const { cash, card, total } = money(month)
    return `${monthLabel(today)}: cash ${cash}, card ${card}, total ${total}. Year: ${money(year).total}.`
  },
  link: (person, url) =>
    firstThatFits(
      person ? `Tip log of ${person}: ${url}` : `Your tip log: ${url}`,
      `Your tip log: ${url}`
    ),
  joined(person, url) {
    const how = '1 text a day + 1 a month. Reply cash, card: 45 30. To stop: STOP'
    return firstThatFits(
      `${person ? `Tip log of ${person}` : 'Your tip log'}: ${url}\n${how}`,
      `Your tip log: ${url}\n${how}`,
      `Tip log: ${url}\n${how}`,
      `Tip log: ${url}\n1 text a day + 1 a month. To stop: STOP`
    )
  },
  invite: (office, person, url) =>
    invitation(
      office || 'Your tax office',
      (name) => `: ${name} tip log: ${url}`,
      [person ? `${person}'s` : 'your', 'your'],
      '\nReply YES for 1 text a day + 1 a month. STOP to end'
    ),
  newLink: (person, url) =>
    firstThatFits(
      person ? `New link to the tip log of ${person}: ${url}` : `New link to your tip log: ${url}`,
      `New link to your tip log: ${url}`
    ),
  remindDay: (person) =>
    `${prefix(person)}How much in tips today? Text 2 numbers: cash then card. Example: 45 30. Day off: text OFF.`,
  remindWeek: (person, missing, url) =>
    `${prefix(person)}${missing} ${missing === 1 ? 'day is' : 'days are'} missing in the past week. Fill in: ${url}\nTo stop: STOP`,
  monthSummary(person, month, totals, url) {
    const { cash, card, total } = money(totals)
    const label = `${prefix(person)}${monthInWords(month)} tips:`
    const end = `total ${total}. For your salon: ${url}`
    return firstThatFits(`${label} cash ${cash}, card ${card}, ${end}`, `${label} ${end}`)
  },
  signYear: (person, year, url) =>
    firstThatFits(
      `${prefix(person)}Your ${year} tip log is not signed yet. Check and sign: ${url}\nTo stop: STOP`,
      `${prefix(person)}Your ${year} tip log is not signed. Sign: ${url}\nTo stop: STOP`
    ),
  edit: (url) =>
    `To fix a day, text the date and 2 correct numbers, like 12/17 45 30, or open ${url}`,
  help: () =>
    'Each evening text 2 numbers: cash then card, like 45 30. Day off: OFF. Totals: TOTAL. Fix: EDIT. Your page: LINK. To stop texts: STOP',
  started: () =>
    'Thank you. Each evening text 2 numbers: cash then card. Example: 45 30. Once a month you get your totals. To stop texts: STOP',
  stopped: () => 'You will get no more texts. Reply START to get them again.',
  sendAgain: (day) =>
    day
      ? `Nothing was saved. Please send day, cash, card again. Example: ${formatDay(day.date, day.today)} 45 30`
      : 'Nothing was saved. Please send 2 numbers again: cash then card. Example: 45 30',
  photo: () => 'Photos cannot be read yet. Please send 2 numbers, like 45 30',
  unclear: (reason) => EN_UNCLEAR[reason],
  yearLocked: (year) => `The ${year} tip log is closed. To change it, contact your tax office.`,
  notSaved: () => 'That could not be saved. Please contact your tax office for help.',
  contactOffice: () =>
    'This phone number cannot use the tip log yet. Please contact your tax office for help.',
  tryAgain: () =>
    'The system is busy and your last text was not handled. Please resend it in a few minutes.',
}

const COPY: Record<Language, TipSmsCopy> = { VI, EN }

export type TipSmsTemplate = keyof TipSmsCopy

export interface TipReply {
  template: TipSmsTemplate
  body: string
}

/** `renderTipReply('VI', 'saved', day, values, month)` */
export function renderTipReply<T extends TipSmsTemplate>(
  language: Language,
  template: T,
  ...args: Parameters<TipSmsCopy[T]>
): TipReply {
  const render = COPY[language][template] as (...values: Parameters<TipSmsCopy[T]>) => string
  return { template, body: render(...args) }
}
