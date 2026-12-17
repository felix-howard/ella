import { describe, expect, it } from 'vitest'
import type { TipTextClock, TipTextIntent, UnclearReason } from '../tip-text-intents'
import { readTipTextByRules } from '../tip-text-rules'

const timezone = 'America/Chicago'
/** Friday Dec 17, 2027, 8:30 PM in Chicago */
const evening: TipTextClock = { now: new Date('2027-12-18T02:30:00Z'), timezone }
/** 1:00 AM on Dec 18 in Chicago: still the shift of Dec 17 */
const afterMidnight: TipTextClock = { now: new Date('2027-12-18T07:00:00Z'), timezone }
const newYear: TipTextClock = { now: new Date('2028-01-02T02:30:00Z'), timezone }

const TODAY = '2027-12-17'
const YESTERDAY = '2027-12-16'

const read = (text: string, clock = evening) => readTipTextByRules(text, clock)
const log = (cash: string, card: string, date = TODAY, needsConfirmation = false) =>
  ({ type: 'LOG', cash, card, date, needsConfirmation }) satisfies TipTextIntent
const one = (amount: string, date = TODAY, needsConfirmation = false) =>
  ({ type: 'ONE_NUMBER', amount, date, needsConfirmation }) satisfies TipTextIntent
const off = (date = TODAY, needsConfirmation = false) =>
  ({ type: 'DAY_OFF', date, needsConfirmation }) satisfies TipTextIntent

describe('two amounts: cash, then card', () => {
  it.each([
    ['45 30', '45.00', '30.00'],
    ['$45 $30', '45.00', '30.00'],
    ['45$ 30$', '45.00', '30.00'],
    ['$ 45 $ 30', '45.00', '30.00'],
    ['45/30', '45.00', '30.00'],
    ['45 / 30', '45.00', '30.00'],
    ['45-30', '45.00', '30.00'],
    ['45 - 30', '45.00', '30.00'],
    ['45.50 30', '45.50', '30.00'],
    ['45.5 30.25', '45.50', '30.25'],
    ['45, 30', '45.00', '30.00'],
    ['45; 30', '45.00', '30.00'],
    ['45 & 30', '45.00', '30.00'],
    ['45 va 30', '45.00', '30.00'],
    ['45\n30', '45.00', '30.00'],
    ['   45     30   ', '45.00', '30.00'],
    ['45. 30', '45.00', '30.00'],
    ['45 30.', '45.00', '30.00'],
    ['45\u00a030', '45.00', '30.00'],
    ['４５ ３０', '45.00', '30.00'],
    ['45 30 👍🏽', '45.00', '30.00'],
    ['45👍30', '45.00', '30.00'],
    ['45 30 :))', '45.00', '30.00'],
    ['“45 30”', '45.00', '30.00'],
    ['dạ 45 30 ạ', '45.00', '30.00'],
    ['45 30 nha em', '45.00', '30.00'],
    ['tip 45 30', '45.00', '30.00'],
    ['45 đô 30 đô', '45.00', '30.00'],
    ['45 đô và 30 đô', '45.00', '30.00'],
    ['45 and 30', '45.00', '30.00'],
    ['$45 30', '45.00', '30.00'],
    ['45 30 đô', '45.00', '30.00'],
    ['$45 and $30', '45.00', '30.00'],
    ['45 30 :D', '45.00', '30.00'],
    ['45 30 :3', '45.00', '30.00'],
    ['3 45', '3.00', '45.00'],
    ['45 30 💯', '45.00', '30.00'],
    ['$12/$15', '12.00', '15.00'],
    ['12 15', '12.00', '15.00'],
    ['12.50/15', '12.50', '15.00'],
    ['0 30', '0.00', '30.00'],
    ['0/30', '0.00', '30.00'],
    ['0 0', '0.00', '0.00'],
    ['1,000 20', '1000.00', '20.00'],
  ])('%j', (text, cash, card) => {
    expect(read(text)).toEqual(log(cash, card))
  })
})

describe('amounts with labels', () => {
  it.each([
    ['mat 45 the 30', '45.00', '30.00'],
    ['the 30 mat 45', '45.00', '30.00'],
    ['Mặt 45, thẻ 30', '45.00', '30.00'],
    ['Tiền mặt: $45 Thẻ: $30', '45.00', '30.00'],
    ['TIEN MAT 45 TIEN THE 30', '45.00', '30.00'],
    ['cash 45 card 30', '45.00', '30.00'],
    ['Cash: 45, credit card: 30', '45.00', '30.00'],
    ['45 cash 30 card', '45.00', '30.00'],
    ['30 card 45 cash', '45.00', '30.00'],
    ['45 cash and 30 credit', '45.00', '30.00'],
    ['mat 45 30 the', '45.00', '30.00'],
    ['45 mat the 30', '45.00', '30.00'],
    ['mat45 the30', '45.00', '30.00'],
    ['mat=45 the=30', '45.00', '30.00'],
    ['cash - 45\ncard - 30', '45.00', '30.00'],
    ['tm 45 the 30', '45.00', '30.00'],
    ['cash 45 thẻ 30', '45.00', '30.00'],
    ['💳30 💵45', '45.00', '30.00'],
    ['mat duoc 45 the duoc 30', '45.00', '30.00'],
    ['cash tien mat 45 the 30', '45.00', '30.00'],
    ['5 cash', '5.00', '0.00'],
    ['mat 0 the 0', '0.00', '0.00'],
    ['mat 45 the tip 30', '45.00', '30.00'],
    ['thẻ tip 75', '0.00', '75.00'],
    ['tien mat hom nay 45', '45.00', '0.00'],
    ['mat 75', '75.00', '0.00'],
    ['tien mat 45', '45.00', '0.00'],
    ['75 cash', '75.00', '0.00'],
    ['the 75', '0.00', '75.00'],
    ['mat 0 the 75', '0.00', '75.00'],
  ])('%j', (text, cash, card) => {
    expect(read(text)).toEqual(log(cash, card))
  })
})

describe('dates', () => {
  it.each([
    ['hom qua 60 20', YESTERDAY],
    ['Hôm qua 60 20', YESTERDAY],
    ['60 20 hqua', YESTERDAY],
    ['yesterday 60 20', YESTERDAY],
    ['hom nay 60 20', TODAY],
    ['tối nay: mặt 60 thẻ 20', TODAY],
    ['12/15 60 20', '2027-12-15'],
    ['60 20 12/15', '2027-12-15'],
    ['12/15: 60 20', '2027-12-15'],
    ['12/15 - 60 20', '2027-12-15'],
    ['ngày 12/15 mặt 60 thẻ 20', '2027-12-15'],
    ['12/15 60/20', '2027-12-15'],
    ['12/15/27 60 20', '2027-12-15'],
    ['12/15/2027 60 20', '2027-12-15'],
    ['12-15-2027 60 20', '2027-12-15'],
    ['12/17 hom nay 60 20', TODAY],
  ])('%j', (text, date) => {
    expect(read(text)).toEqual(log('60.00', '20.00', date))
  })

  it('reaches back to last year around New Year', () => {
    expect(read('12/31 60 20', newYear)).toEqual(log('60.00', '20.00', '2027-12-31'))
    expect(read('1/1 60 20', newYear)).toEqual(log('60.00', '20.00', '2028-01-01'))
  })

  it.each([
    // Day/month, because there is no month 15
    ['15/12 60 20', '2027-12-15', evening],
    // Aug 12 as written, but Dec 8 is much closer
    ['8/12 60 20', '2027-08-12', evening],
    // Jan 12 is still to come, Dec 1 is not
    ['1/12 60 20', '2027-12-01', evening],
  ])('confirms a day that may be written the Vietnamese way: %j', (text, date, clock) => {
    expect(read(text, clock)).toEqual(log('60.00', '20.00', date, true))
  })

  it('confirms a day more than a month ago, such as last year written by habit', () => {
    const january: TipTextClock = { now: new Date('2028-01-07T02:30:00Z'), timezone }
    expect(read('1/5/2027 60 20', january)).toEqual(log('60.00', '20.00', '2027-01-05', true))
    expect(read('12/7 60 20', january)).toEqual(log('60.00', '20.00', '2027-12-07'))
    expect(read('12/5 60 20', january)).toEqual(log('60.00', '20.00', '2027-12-05', true))
    // Feb 1 sent "1/2": Jan 2 as written, or today
    const february: TipTextClock = { now: new Date('2028-02-02T02:30:00Z'), timezone }
    expect(read('1/2 60 20', february)).toEqual(log('60.00', '20.00', '2028-01-02', true))
  })

  it('counts texts after midnight to the evening before', () => {
    expect(read('45 30', afterMidnight)).toEqual(log('45.00', '30.00'))
    expect(read('nghi', afterMidnight)).toEqual(off())
    expect(read('12/18 45 30', afterMidnight)).toEqual(log('45.00', '30.00', '2027-12-18'))
  })

  it('confirms "today" and "yesterday" after midnight', () => {
    expect(read('hom nay 45 30', afterMidnight)).toEqual(log('45.00', '30.00', TODAY, true))
    expect(read('hom qua 45 30', afterMidnight)).toEqual(log('45.00', '30.00', YESTERDAY, true))
  })
})

describe('day off', () => {
  it.each([
    ['nghi', TODAY],
    ['Nghỉ', TODAY],
    ['off', TODAY],
    ['OFF!', TODAY],
    ['day off', TODAY],
    ['hom nay nghi', TODAY],
    ['hôm nay em nghỉ ạ', TODAY],
    ['hom qua nghi', YESTERDAY],
    ['off yesterday', YESTERDAY],
    ['nghi 12/15', '2027-12-15'],
  ])('%j', (text, date) => {
    expect(read(text)).toEqual(off(date))
  })
})

describe('one amount', () => {
  it.each([
    ['75', '75.00', TODAY],
    ['$75', '75.00', TODAY],
    ['75.50', '75.50', TODAY],
    ['75 do', '75.00', TODAY],
    ['$5', '5.00', TODAY],
    ['hom qua 75', '75.00', YESTERDAY],
    ['12/15 75', '75.00', '2027-12-15'],
  ])('%j asks cash or card', (text, amount, date) => {
    expect(read(text)).toEqual(one(amount, date))
  })

  it('reads a lone zero as nothing at all, once confirmed', () => {
    expect(read('0')).toEqual(log('0.00', '0.00', TODAY, true))
  })
})

describe('confirmation first', () => {
  it.each<[string, TipTextIntent]>([
    ['1500 30', log('1500.00', '30.00', TODAY, true)],
    ['30 1000.01', log('30.00', '1000.01', TODAY, true)],
    ['1,200 300', log('1200.00', '300.00', TODAY, true)],
    ['1,200.50 300', log('1200.50', '300.00', TODAY, true)],
    ['mat 1500', log('1500.00', '0.00', TODAY, true)],
    ['4530', one('4530.00', TODAY, true)],
    ['45 30?', log('45.00', '30.00', TODAY, true)],
    ['12 - 15', log('12.00', '15.00', TODAY, true)],
    ['12 / 15', log('12.00', '15.00', TODAY, true)],
    ['45$30', log('45.00', '30.00', TODAY, true)],
    ['45 30❓', log('45.00', '30.00', TODAY, true)],
    ['1. 45', log('1.00', '45.00', TODAY, true)],
    ['2 - 45', log('2.00', '45.00', TODAY, true)],
    ['1 2', log('1.00', '2.00', TODAY, true)],
    ['12-15 - 17 30', log('17.00', '30.00', '2027-12-15', true)],
    ['12/15 va 16 60', log('16.00', '60.00', '2027-12-15', true)],
    ['12/15 & 16 60', log('16.00', '60.00', '2027-12-15', true)],
    ['3 200', log('3.00', '200.00', TODAY, true)],
    ['45 đô 50', log('45.00', '50.00', TODAY, true)],
    ['$12/15', log('12.00', '15.00', TODAY, true)],
    ['12/15$', log('12.00', '15.00', TODAY, true)],
    ['1 200', log('1.00', '200.00', TODAY, true)],
    ['1, 200', log('1.00', '200.00', TODAY, true)],
    ['12.15 45', log('12.15', '45.00', TODAY, true)],
    ['mat 1', log('1.00', '0.00', TODAY, true)],
    ['$1 cash', log('1.00', '0.00', TODAY, true)],
    ['mat 1 the 2', log('1.00', '2.00', TODAY, true)],
    ['the 2', log('0.00', '2.00', TODAY, true)],
    ['mat 0', log('0.00', '0.00', TODAY, true)],
    ['the tips 75', log('0.00', '75.00', TODAY, true)],
    ['12/15 - 17 30', log('17.00', '30.00', '2027-12-15', true)],
  ])('%j', (text, expected) => {
    expect(read(text)).toEqual(expected)
  })

  it('does not bother for exactly $1,000', () => {
    expect(read('1000 1000')).toEqual(log('1000.00', '1000.00'))
  })
})

describe('commands', () => {
  it.each([
    ['tong', 'TOTAL'],
    ['Tổng', 'TOTAL'],
    ['thang nay', 'TOTAL'],
    ['total', 'TOTAL'],
    ['sua', 'EDIT'],
    ['SỬA', 'EDIT'],
    ['link', 'LINK'],
    ['Link nha em', 'LINK'],
    ['?', 'HELP'],
    ['??', 'HELP'],
    ['❓', 'HELP'],
    ['help', 'HELP'],
    ['tip', 'JOIN'],
    ['TIP', 'JOIN'],
    ['Tip.', 'JOIN'],
  ])('%j is %s', (text, type) => {
    expect(read(text)).toEqual({ type })
  })

  it.each([
    'STOP',
    'stop',
    ' Stop. ',
    'STOPALL',
    'stop all',
    'UNSUBSCRIBE',
    'cancel',
    'END',
    'quit',
    'revoke',
    'OPTOUT',
    'opt-out',
    'Stop texting me',
    'please stop',
    `stop ${'x '.repeat(400)}`,
    'dạ stop',
    'please, stop',
    'STOP pls',
    'unsubscribe me',
    'cancel please',
    'quit texting me',
    'end now',
    'opt out please',
    'opt me out',
    'ngung',
    'Đừng nhắn tin nữa',
    'dung gui tin nhan cho em',
    'ok stop',
    'chị ơi stop',
    'can you stop texting me',
    'stop texting me at 2am',
    'stop sending me 3 texts a day',
    "Don't text me",
    'do not text me',
    'no more texts',
    'remove me',
    'không muốn nhắn tin nữa',
    'khong nhan tin nua',
    'đừng nhắn nữa',
    'đừng text em nữa',
    'dung gui nua',
    'Stop, không dùng nữa',
    'stop nhắn tin, tôi không dùng nữa',
    'unsubscribe, không dùng nữa',
    'i want to unsubscribe',
    'I want to opt out',
    "don't text me anymore",
    "Don't text me anymore, thanks",
    "Don't text me anymore, I don't work there",
    'no more text',
    'no more message',
    'đừng nhắn cho em',
    'Đừng nhắn tin nữa, cảm ơn em',
    'đừng nhắn tin cho anh nữa',
    'ngưng nhắn tin cho anh',
    'Đừng nhắn tin cho tôi nữa, tôi nghỉ làm rồi',
    'tôi không muốn nhận tin nhắn',
    'không muốn nhận tin nhắn này',
  ])('%j stops the texts', (text) => {
    expect(read(text)).toEqual({ type: 'STOP' })
  })

  it.each([
    'cancel 45 30',
    'cancel my text',
    'dung',
    'dung roi',
    'khong nhan tin duoc',
    'stop by at 5, 45 30',
    'stop working today',
    'Stop làm ở tiệm cũ rồi',
    "Don't text me today, I'm off",
    "don't text me on sunday",
    'dont text me the link',
    'em dùng nhắn tin được không',
    'số này dùng nhắn tin hả',
    'đúng nhắn tin số này',
    'đúng, nhắn tin',
    'sao ngung nhan tin roi?',
    'đừng ngừng nhắn tin',
    'dung nhan tin luc 9h',
    'khong nhan duoc tin nhan nua',
    'khong nhan tin nua ha',
  ])('%j does not', (text) => {
    expect(read(text)).toEqual({ type: 'UNCLEAR', reason: 'NOT_UNDERSTOOD' })
  })

  it('a reaction to a text of ours that contains STOP does not either', () => {
    expect(read('Liked “Nhan STOP de ngung nhan tin”')).toEqual({
      type: 'UNCLEAR',
      reason: 'REACTION',
    })
  })

  it.each(['START', 'yes', 'YES!', 'unstop', 'dạ yes'])('%j starts them again', (text) => {
    expect(read(text)).toEqual({ type: 'START' })
  })

  it.each([
    ['1', 1],
    ['2', 2],
    ['2.', 2],
    ['1️⃣', 1],
    ['dạ 1', 1],
    ['9', 9],
    ['1 = dung', 1],
    ['2 sai', 2],
    ['1 ok', 1],
    ['2 = cong them', 2],
  ])('%j answers a menu', (text, n) => {
    expect(read(text)).toEqual({ type: 'CHOICE', n })
  })

  it.each([
    ['mat', 'cash'],
    ['Tiền mặt ạ', 'cash'],
    ['cash', 'cash'],
    ['thẻ', 'card'],
    ['1 tien mat', 'cash'],
    ['1 = tiền mặt', 'cash'],
    ['1 mat', 'cash'],
    ['2 the', 'card'],
    ['2 = thẻ', 'card'],
  ])('%j answers "cash or card?", it is not a $1 or $2 tip', (text, kind) => {
    expect(read(text)).toEqual({ type: 'KIND', kind })
  })
})

describe('asks instead of guessing', () => {
  it.each<[string, UnclearReason]>([
    ['45,30', 'AMBIGUOUS_NUMBER'],
    ['45,30 20', 'AMBIGUOUS_NUMBER'],
    ['mat 45,5', 'AMBIGUOUS_NUMBER'],
    ['1.200 30', 'AMBIGUOUS_NUMBER'],
    ['45 .50', 'AMBIGUOUS_NUMBER'],
    ['khach cho 45,30', 'AMBIGUOUS_NUMBER'],
    ['555-0123', 'AMBIGUOUS_NUMBER'],
    ['2 mat', 'AMBIGUOUS_NUMBER'],
    ['1 the', 'AMBIGUOUS_NUMBER'],
    ['1 sai', 'AMBIGUOUS_NUMBER'],
    ['1 cong them', 'AMBIGUOUS_NUMBER'],
    ['2 dung', 'AMBIGUOUS_NUMBER'],
    ['2 thay bang', 'AMBIGUOUS_NUMBER'],
    ['1 = tien mat, 2 = the', 'AMBIGUOUS_NUMBER'],
    ['hom qua 1 mat', 'AMBIGUOUS_NUMBER'],
    ['nghi 12/15-16', 'AMBIGUOUS_DATE'],
    ['12/15-16 30', 'AMBIGUOUS_DATE'],
    ['12-15/27 45 30', 'AMBIGUOUS_DATE'],
    ['12/15', 'AMBIGUOUS_DATE'],
    ['15/12', 'AMBIGUOUS_DATE'],
    ['12-15', 'AMBIGUOUS_DATE'],
    ['hom qua 12/15', 'AMBIGUOUS_DATE'],
    ['12/15 10/20', 'AMBIGUOUS_DATE'],
    ['hom qua 12/15 45 30', 'AMBIGUOUS_DATE'],
    ['2/30 45 30', 'INVALID_DATE'],
    ['12/18 45 30', 'FUTURE_DATE'],
    ['12/15/2028 45 30', 'FUTURE_DATE'],
    ['12/15/2025 45 30', 'DATE_TOO_OLD'],
    ['-45 30', 'INVALID_AMOUNT'],
    ['45 -30', 'INVALID_AMOUNT'],
    ['-$45', 'INVALID_AMOUNT'],
    ['mat -45', 'INVALID_AMOUNT'],
    ['−45 30', 'INVALID_AMOUNT'],
    ['10000 30', 'INVALID_AMOUNT'],
    ['45,300', 'INVALID_AMOUNT'],
    ['7135551234', 'INVALID_AMOUNT'],
    ['45 7135551234', 'INVALID_AMOUNT'],
    ['Liked “Da ghi 12/17: mat $45, the $30, tong $75.”', 'REACTION'],
    ['👍 to “Da ghi 12/17: mat $45, the $30”', 'REACTION'],
    ['Đã thích “Da ghi 12/17: mat $45, the $30”', 'REACTION'],
  ])('%j: %s', (text, reason) => {
    expect(read(text)).toEqual({ type: 'UNCLEAR', reason })
  })

  it.each([
    '',
    '👍',
    'cam on em',
    '45 30 20',
    '45/30/20',
    'mat 45 mat 30',
    'mat 45 30',
    'mat the 45 30',
    '45 the 30',
    'the 45 cash',
    'mat 45 20 the 30',
    'mat 45 the khong',
    'nghi 2 ngay',
    'khong nghi',
    'mai nghi',
    'nghi 45 30',
    'tong 75',
    'sua 45 30',
    'ngay 15 45 30',
    'thang 12 45 30',
    '8:30 45 30',
    '45:30',
    '45k 30k',
    '45+30',
    '1 = 45',
    '60 tip 15',
    'tien 60 tip 15',
    'a 45 em 30',
    '45 hom qua 30',
    'mat 45 hom qua the 30',
    '45 30 ❌',
    '👎🏽 45 30',
    '🔟 30',
    'Dạ hôm nay "45 30" ạ chi',
    'hom qua',
    '45 x 30',
    '45² 30',
    '45½ 30',
    '713-555-1234',
    '2027-12-15 45 30',
    '1099 la gi',
    'mat 45, khach Lisa cho 20',
    'bon muoi lam mat',
    'stopped at the shop',
    'constructor',
    '45 30 '.repeat(60),
  ])('%j is not understood', (text) => {
    expect(read(text)).toEqual({ type: 'UNCLEAR', reason: 'NOT_UNDERSTOOD' })
  })
})

it('stays fast on hostile input', () => {
  const started = performance.now()
  for (const piece of ['1', '1/', '1 -', '$1', '1,', ' ', '-', 'a1', ':)', '“']) {
    read(piece.repeat(50_000))
    read(piece.repeat(300 / piece.length))
  }
  expect(performance.now() - started).toBeLessThan(2_000)
})
