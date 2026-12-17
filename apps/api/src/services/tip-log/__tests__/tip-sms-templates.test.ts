import { Prisma, type Language } from '@ella/db'
import { describe, expect, it } from 'vitest'
import { formatDay, formatDayInWords, formatMoney, toPlainName } from '../tip-sms-format'
import { renderTipReply, type TipReply } from '../tip-sms-templates'
import type { UnclearReason } from '../tip-text-intents'

const totals = (cash: string, card: string) => ({
  cash: new Prisma.Decimal(cash),
  card: new Prisma.Decimal(card),
  total: new Prisma.Decimal(cash).plus(card),
})
const day = { date: '2027-12-17', today: '2027-12-17' }
const values = { cashAmount: '45.00', cardAmount: '30.00', isDayOff: false }

/** Longest values that can occur: two people and two salons on one phone, last year, top amounts */
const longName = 'N'.repeat(18)
const longDay = {
  person: longName,
  workplace: longName,
  date: '2026-12-27',
  today: '2027-12-27',
}
const longValues = { cashAmount: '9999.99', cardAmount: '9999.99', isDayOff: false }
const longMonth = totals('619999.38', '619999.38')
const longYear = totals('7299992.70', '7299992.70')
const longUrl = `https://portal.ellatax.com/tips/${'x'.repeat(43)}`
const reasons: Exclude<UnclearReason, 'REACTION'>[] = [
  'NOT_UNDERSTOOD',
  'AMBIGUOUS_NUMBER',
  'AMBIGUOUS_DATE',
  'INVALID_AMOUNT',
  'INVALID_DATE',
  'FUTURE_DATE',
  'DATE_TOO_OLD',
]

const longest = (language: Language): TipReply[] => [
  renderTipReply(language, 'saved', longDay, longValues, longMonth),
  renderTipReply(language, 'kept', longDay, longValues),
  renderTipReply(language, 'askKind', longDay, '9999.99'),
  renderTipReply(language, 'askConfirm', longDay, longValues, true),
  renderTipReply(language, 'askExisting', longDay, longValues, longValues, true),
  renderTipReply(language, 'askExisting', longDay, longValues, longValues, false),
  ...[2, 5, 9].flatMap((count) => [
    renderTipReply(language, 'askPerson', Array<string>(count).fill('N'.repeat(60))),
    renderTipReply(language, 'askWorkplace', Array<string>(count).fill('N'.repeat(60))),
  ]),
  renderTipReply(language, 'total', longMonth, longYear, '2027-12-31'),
  renderTipReply(language, 'link', longName, longUrl),
  renderTipReply(language, 'joined', longName, longUrl),
  renderTipReply(language, 'invite', 'O'.repeat(40), longName, longUrl),
  renderTipReply(language, 'invite', '', '', longUrl),
  renderTipReply(language, 'newLink', longName, longUrl),
  renderTipReply(language, 'newLink', '', longUrl),
  renderTipReply(language, 'remindDay', longName),
  renderTipReply(language, 'remindWeek', longName, 7, longUrl),
  renderTipReply(language, 'monthSummary', longName, '2027-12-01', longMonth, `${longUrl}#r`),
  renderTipReply(language, 'monthSummary', undefined, '2027-12-01', longMonth, `${longUrl}#r`),
  renderTipReply(language, 'signYear', longName, 2027, `${longUrl}#y`),
  renderTipReply(language, 'signYear', undefined, 2027, `${longUrl}#y`),
  renderTipReply(language, 'edit', longUrl),
  renderTipReply(language, 'help'),
  renderTipReply(language, 'started'),
  renderTipReply(language, 'stopped'),
  renderTipReply(language, 'sendAgain'),
  renderTipReply(language, 'sendAgain', longDay),
  renderTipReply(language, 'photo'),
  ...reasons.map((reason) => renderTipReply(language, 'unclear', reason)),
  renderTipReply(language, 'yearLocked', 2027),
  renderTipReply(language, 'notSaved'),
  renderTipReply(language, 'contactOffice'),
  renderTipReply(language, 'tryAgain'),
]

describe.each(['VI', 'EN'] as const)('%s texts', (language) => {
  it.each(longest(language).map((reply) => [reply.template, reply.body]))(
    '%s fits one segment: %s',
    (_template, body) => {
      expect(body.length).toBeLessThanOrEqual(160)
      // Characters that count once in the basic SMS alphabet
      expect(body).toMatch(/^[A-Za-z0-9 \n$@!"#%&'()*+,\-./:;<=>?_]+$/)
    }
  )

  it('keeps every amount, person and salon even at full length', () => {
    const saved = renderTipReply(language, 'saved', longDay, longValues, longMonth).body
    const asked = renderTipReply(language, 'askExisting', longDay, longValues, longValues, true)
    expect(saved.match(/\$9,999\.99/g)).toHaveLength(2)
    expect(saved).toContain('$19,999.98')
    expect(saved.split(longName)).toHaveLength(3)
    expect(asked.body.match(/\$9,999\.99/g)).toHaveLength(4)
  })

  it('says how to stop in the texts that start or restart a conversation', () => {
    expect(renderTipReply(language, 'joined', longName, longUrl).body).toContain('STOP')
    expect(renderTipReply(language, 'invite', 'Ella', 'Lan', longUrl).body).toContain('STOP')
    expect(renderTipReply(language, 'started').body).toContain('STOP')
    expect(renderTipReply(language, 'unclear', 'NOT_UNDERSTOOD').body).toContain('STOP')
  })
})

describe('wording', () => {
  it('tells who signs up how to reply and how often we text, with a link of usual length', () => {
    const url = `https://portal.ellatax.com/tips/${'a'.repeat(43)}`
    expect(renderTipReply('VI', 'joined', '', url).body).toBe(
      `So tip cua ban: ${url}\nNhac moi toi + moi thang. Tra loi mat, the: 45 30. Ngung: STOP`
    )
    expect(renderTipReply('EN', 'joined', '', url).body).toBe(
      `Your tip log: ${url}\n1 text a day + 1 a month. Reply cash, card: 45 30. To stop: STOP`
    )
    expect(renderTipReply('VI', 'started').body).toContain('Moi thang')
    expect(renderTipReply('EN', 'started').body).toContain('Once a month')
  })

  it('invites in the name of the office, and shortens names before the link', () => {
    expect(renderTipReply('VI', 'invite', 'Ella Tax', 'Lan', 'https://x.co/tips/a').body).toBe(
      'Ella Tax moi Lan ghi tip: https://x.co/tips/a\nNhan YES: nhac moi toi + moi thang. STOP: ngung'
    )
    expect(renderTipReply('EN', 'invite', 'Ella Tax', 'Lan', 'https://x.co/tips/a').body).toBe(
      "Ella Tax: Lan's tip log: https://x.co/tips/a\nReply YES for 1 text a day + 1 a month. STOP to end"
    )
    for (const language of ['VI', 'EN'] as const) {
      const { body } = renderTipReply(language, 'invite', 'Office '.repeat(6), longName, longUrl)
      expect(body.startsWith('Office')).toBe(true)
      expect(body).toContain(longUrl)
      expect(body).toContain('YES')
    }
  })

  it('reminds, and names the person only on a shared phone', () => {
    const url = 'https://x.co/tips/a'
    expect(renderTipReply('VI', 'remindDay').body).toBe(
      'Hom nay duoc bao nhieu tip? Nhan 2 so: tien mat roi the. Vi du 45 30. Nghi thi nhan NGHI.'
    )
    expect(renderTipReply('VI', 'remindDay', 'Lan').body).toMatch(/^Lan: Hom nay/)
    expect(renderTipReply('VI', 'remindWeek', undefined, 4, url).body).toBe(
      'Tuan qua con thieu 4 ngay. Ghi bu tai: https://x.co/tips/a\nNgung nhan tin: STOP'
    )
    expect(renderTipReply('EN', 'remindWeek', undefined, 1, url).body).toMatch(/^1 day is missing/)
    expect(renderTipReply('EN', 'remindWeek', 'Lan', 4, url).body).toMatch(/^Lan: 4 days are/)
  })

  it('sums up a month, with cash and card as long as there is room', () => {
    const url = 'https://x.co/tips/a#r'
    const january = totals('820', '610')
    expect(renderTipReply('VI', 'monthSummary', undefined, '2027-01-01', january, url).body).toBe(
      `Tip thang 1: mat $820, the $610, tong $1,430. Gui bao cao cho tiem: ${url}`
    )
    expect(renderTipReply('EN', 'monthSummary', 'Lan', '2027-01-01', january, url).body).toBe(
      `Lan: Jan tips: cash $820, card $610, total $1,430. For your salon: ${url}`
    )
    for (const language of ['VI', 'EN'] as const) {
      const month = totals('3820.55', '2610.25')
      const normal = renderTipReply(
        language,
        'monthSummary',
        undefined,
        '2027-12-01',
        month,
        `${longUrl}#r`
      )
      expect(normal.body).toContain('$3,820.55')
      const shared = renderTipReply(
        language,
        'monthSummary',
        longName,
        '2027-12-01',
        longMonth,
        longUrl
      )
      expect(shared.body).toMatch(new RegExp(`^${longName}: `))
      expect(shared.body).toContain('$1,239,998.76')
      expect(shared.body).toContain(longUrl)
    }
  })

  it('confirms a saved day with the total of the month', () => {
    expect(renderTipReply('VI', 'saved', day, values, totals('900', '340')).body).toBe(
      'Da ghi 12/17: mat $45, the $30, tong $75. Thang nay $1,240. Sai thi nhan SUA.'
    )
    expect(renderTipReply('EN', 'saved', day, values, totals('900', '340')).body).toBe(
      'Saved 12/17: cash $45, card $30, total $75. This month $1,240. Wrong? Text EDIT.'
    )
  })

  it('names the month when the day is in another one', () => {
    const lastMonth = { ...day, date: '2027-11-30' }
    expect(renderTipReply('VI', 'saved', lastMonth, values, totals('1', '0')).body).toContain(
      'Thang 11/2027 $1.'
    )
  })

  it('offers to add only where adding makes sense', () => {
    const next = { ...values, cashAmount: '50.00', cardAmount: '0' }
    expect(renderTipReply('VI', 'askExisting', day, values, next, true).body).toBe(
      '12/17 da ghi mat $45, the $30. Nhan 1 = thay bang mat $50, the $0, 2 = cong them.'
    )
    const off = { cashAmount: '0', cardAmount: '0', isDayOff: true }
    expect(renderTipReply('VI', 'askExisting', day, values, off, false).body).toBe(
      '12/17 da ghi mat $45, the $30. Nhan 1 = thay bang nghi, 2 = giu nguyen.'
    )
  })

  it('writes the date in words when it has to be confirmed', () => {
    const doubtful = { date: '2027-01-12', today: '2027-01-15' }
    expect(renderTipReply('VI', 'askConfirm', doubtful, values, true).body).toBe(
      'Mat $45, the $30, kem ghi chu, ngay 12 thang 1, dung khong? Nhan 1 = dung, 2 = sai.'
    )
  })
})

describe('formatting', () => {
  it.each([
    ['0', '$0'],
    ['45.00', '$45'],
    ['45.5', '$45.50'],
    ['0.05', '$0.05'],
    ['1240', '$1,240'],
    ['619999.38', '$619,999.38'],
    ['1234567', '$1,234,567'],
  ])('money %s is %s', (amount, text) => expect(formatMoney(amount)).toBe(text))

  it('adds the year only when it differs', () => {
    expect(formatDay('2027-01-05', '2027-12-17')).toBe('1/5')
    expect(formatDay('2026-12-31', '2027-01-02')).toBe('12/31/2026')
    expect(formatDayInWords('2026-12-31', '2027-01-02', 'VI')).toBe('31 thang 12 nam 2026')
    expect(formatDayInWords('2026-12-31', '2027-01-02', 'EN')).toBe('Dec 31, 2026')
  })

  it.each([
    ['Đặng Thị Lan', 'Dang Thi Lan'],
    ['Lan 💅 [VIP]', 'Lan VIP'],
    ["Kim's Nails & Spa", "Kim's Nails & Spa"],
    ['李', ''],
    [null, ''],
  ])('name %s is sent as "%s"', (name, text) => expect(toPlainName(name, 30)).toBe(text))
})
