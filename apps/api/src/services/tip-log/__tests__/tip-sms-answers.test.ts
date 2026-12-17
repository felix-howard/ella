import { describe, expect, it } from 'vitest'
import { readTipAnswer } from '../tip-sms-answers'
import { takePersonName } from '../tip-sms-names'
import type { TipQuestion } from '../tip-sms-questions'

const log = {
  type: 'LOG',
  cash: '45.00',
  card: '30.00',
  date: '2027-12-17',
  needsConfirmation: true,
} as const
const dayOff = { type: 'DAY_OFF', date: '2027-12-17', needsConfirmation: false } as const
const expected = { cashAmount: '20.00', cardAmount: '0.00', isDayOff: false, note: null }

const questions = {
  KIND: {
    type: 'KIND',
    tipLogId: 'a',
    intent: { type: 'ONE_NUMBER', amount: '75.00', date: '2027-12-17', needsConfirmation: false },
  },
  CONFIRM: { type: 'CONFIRM', tipLogId: 'a', intent: log },
  EXISTING: { type: 'EXISTING', tipLogId: 'a', workplaceId: 'w', intent: log, expected },
  KEEP: { type: 'EXISTING', tipLogId: 'a', workplaceId: 'w', intent: dayOff, expected },
  PERSON: {
    type: 'PERSON',
    tipLogIds: ['a', 'b'],
    request: { type: 'LINK' },
    timezone: 'America/Chicago',
  },
} satisfies Record<string, TipQuestion>

const answer = (question: keyof typeof questions, text: string) =>
  readTipAnswer(questions[question], text, question === 'PERSON' ? ['Lan Tran', 'Minh Tran'] : [])
    ?.option ?? null

describe('answers', () => {
  it.each([
    ['KIND', '1', 1],
    ['KIND', ' 2. ', 2],
    ['KIND', '1 = tiền mặt', 1],
    ['KIND', 'tien mat', 1],
    ['KIND', 'Thẻ', 2],
    ['KIND', 'card', 2],
    ['KIND', 'dạ 1 ạ', 1],
    ['KIND', '1 nha chi oi', 1],
    ['CONFIRM', 'yes', 1],
    ['CONFIRM', 'đúng rồi em', 1],
    ['CONFIRM', 'dung', 1],
    ['CONFIRM', 'Ok', 1],
    ['CONFIRM', '1 dung', 1],
    ['CONFIRM', 'sai', 2],
    ['CONFIRM', 'khong phai', 2],
    ['CONFIRM', 'no', 2],
    ['EXISTING', 'thay', 1],
    ['EXISTING', 'cộng thêm', 2],
    ['EXISTING', '2', 2],
    ['KEEP', 'giu nguyen', 2],
    ['PERSON', '1', 1],
    ['PERSON', 'minh', 2],
    ['PERSON', '1 Lan', 1],
    ['PERSON', 'Lan Trần', 1],
    ['CONFIRM', 'dung roi chi oi', 1],
    ['CONFIRM', 'ko phai', 2],
    ['CONFIRM', 'ok roi', 1],
    ['CONFIRM', 'có', 1],
    ['CONFIRM', 'da co', 1],
    ['CONFIRM', 'dạ', 1],
    ['CONFIRM', 'vâng', 1],
    ['CONFIRM', 'ừ', 1],
    ['CONFIRM', 'yeah', 1],
    ['CONFIRM', 'đúng vậy', 1],
    ['CONFIRM', 'đung', 1],
    ['CONFIRM', 'số 1', 1],
    ['CONFIRM', 'chon 2', 2],
    ['KIND', '1 cô ơi', 1],
    ['KIND', 'dạ thẻ ạ', 2],
    ['KIND', 'mặt', 1],
    ['EXISTING', 'khong', 3],
    ['EXISTING', 'hủy', 3],
    ['KEEP', 'khong', 2],
  ] as const)('%s: "%s" chooses %s', (question, text, option) => {
    expect(answer(question, text)).toBe(option)
  })

  it.each([
    ['KIND', '3'],
    ['KIND', '45 30'],
    ['KIND', '$2'],
    ['KIND', '1$'],
    ['KIND', 'mat 75'],
    ['KIND', '2 tien mat'],
    ['KIND', 'yes'],
    ['KIND', ''],
    ['CONFIRM', '1 sai'],
    ['CONFIRM', 'dừng'],
    ['CONFIRM', 'đừng'],
    ['CONFIRM', '45 30'],
    ['CONFIRM', 'cam on'],
    ['CONFIRM', '12'],
    ['EXISTING', 'yes'],
    ['KEEP', 'cong them'],
    ['PERSON', 'tran'],
    ['PERSON', '2 Lan'],
    ['PERSON', 'Lan 45 30'],
    ['PERSON', '3'],
    ['EXISTING', '3'],
    ['CONFIRM', 'cô ơi'],
    ['CONFIRM', 'Cô'],
    ['CONFIRM', 'co oi'],
    ['CONFIRM', 'cảm ơn cô'],
    ['CONFIRM', 'cam on co'],
    ['CONFIRM', 'dạ cô'],
    ['CONFIRM', 'Dùng'],
    ['CONFIRM', 'đúng không'],
    ['KIND', 'thế ạ'],
    ['KIND', 'Thế à?'],
    ['KIND', 'thế nhé'],
    ['KIND', 'the a'],
    ['KIND', 'mất rồi'],
    ['KIND', 'mat roi'],
    ['EXISTING', 'thấy rồi'],
    ['EXISTING', 'thay roi'],
  ] as const)('%s: "%s" is not an answer', (question, text) => {
    expect(answer(question, text)).toBeNull()
  })

  it('knows which answers make sense without having seen the question', () => {
    const read = (question: TipQuestion, text: string) => readTipAnswer(question, text, [])
    expect(read(questions.KIND, 'tien mat')?.isSelfExplaining).toBe(true)
    expect(read(questions.KIND, '1')?.isSelfExplaining).toBe(false)
    expect(read(questions.KIND, '1 tien mat')?.isSelfExplaining).toBe(false)
    expect(read(questions.CONFIRM, 'dung')?.isSelfExplaining).toBe(false)
  })
})

describe('names on a shared phone', () => {
  const people = [
    { id: 'lan', displayName: 'Lan Trần' },
    { id: 'minh', displayName: 'Minh Trần' },
    { id: 'an', displayName: 'An' },
  ]
  const take = (text: string) => {
    const found = takePersonName(text, people)
    return found && [found.person.id, found.rest]
  }

  it.each([
    ['lan 45 30', 'lan', '45 30'],
    ['Lan: 45 30', 'lan', '45 30'],
    ['lan-45 30', 'lan', '45 30'],
    ['Lan - 45 30', 'lan', '45 30'],
    ['Lan45 30', 'lan', '45 30'],
    ['lan tran 45 30', 'lan', '45 30'],
    ['Trần Lan 45 30', 'lan', '45 30'],
    ['45 30 minh', 'minh', '45 30'],
    ['45 30 - Minh.', 'minh', '45 30'],
    ['an nghi', 'an', 'nghi'],
    ['lan hom qua 45 30', 'lan', 'hom qua 45 30'],
  ])('"%s" is about %s', (text, id, rest) => expect(take(text)).toEqual([id, rest]))

  it('needs the accent when a name is also a polite word', () => {
    const team = [{ displayName: 'Nhã' }, { displayName: 'Minh' }]
    expect(takePersonName('nhã 10 20', team)).toMatchObject({
      person: { displayName: 'Nhã' },
      isCommonWord: false,
      isPlain: true,
    })
    expect(takePersonName('10 20 nha', team)).toMatchObject({ isCommonWord: true })
    expect(readTipAnswer(questions.PERSON, 'nha', ['Nha', 'Minh'])?.option).toBe(1)
  })

  it.each([
    ['mai nghi', 'Mai'],
    ['minh 45 30', 'Minh'],
    ['hong nghi', 'Hồng'],
    ['thu hai 45 30', 'Thu'],
    ['lam duoc 45 30', 'Lam'],
    ['làm được 45 30', 'Hoa Lam'],
    ['mat 45 the 30 dong', 'Dong'],
    ['45 30 đồng', 'Đồng'],
    ['nhận 45 30', 'Nhân'],
    ['nhận 45 30', 'Nhan'],
    ['Lan mai nghi', 'Lan Mai'],
    ['mai Lan nghỉ', 'Mai Lan Trần'],
    ['vợ 45 30', 'Hung Vo'],
    ['vo 45 30', 'Hung Vo'],
    ['vợ nghỉ', 'Hung Vo'],
    ['nghỉ lễ', 'Hung Le'],
    ['nghi le', 'Hung Le'],
    ['cháu 45 30', 'Chau'],
    ['45 30 hả', 'Ha'],
    ['thợ nghỉ', 'Tho'],
  ])('is not sure about a name that is also a word: "%s"', (text, displayName) => {
    const found = takePersonName(text, [{ displayName }])
    // Either no name at all, or one that is confirmed first
    expect(found?.isPlain ?? false).toBe(false)
    expect(found?.isCommonWord ?? true).toBe(true)
  })

  it.each([
    ['lan 45 30', true],
    ['Lan: $45 / $30', true],
    ['lan nghỉ', true],
    ['lan hom qua 45 30', false],
    ['lan 45', false],
  ])('"%s" is a name with nothing but tips: %s', (text, isPlain) => {
    expect(takePersonName(text, people)).toMatchObject({ isCommonWord: false, isPlain })
  })

  it('does not take "tiền" for Tiến, nor "hủy" for Huy', () => {
    expect(takePersonName('tiền 45', [{ displayName: 'Tiến' }])).toBeNull()
    expect(readTipAnswer(questions.PERSON, 'hủy', ['Huy', 'Lan'])).toBeNull()
    expect(readTipAnswer(questions.PERSON, 'huy', ['Huy', 'Lan'])?.option).toBe(1)
  })

  it('confirms a name typed with accents that are not stored', () => {
    const hung = [{ displayName: 'Hung Vo' }]
    expect(takePersonName('hừng 45 30', hung)).toMatchObject({
      isCommonWord: false,
      isPlain: false,
    })
    expect(takePersonName('hung 45 30', hung)?.isPlain).toBe(true)
  })

  it.each(['vợ', 'vo', 'vo a'])('does not take "%s" (wife) for a family name', (text) => {
    expect(readTipAnswer(questions.PERSON, text, ['Hung Vo', 'Lan Tran'])).toBeNull()
    expect(readTipAnswer(questions.PERSON, 'hung vo', ['Hung Vo', 'Lan Tran'])?.option).toBe(1)
  })

  it('does not take "mình" (me) for Minh', () => {
    expect(readTipAnswer(questions.PERSON, 'mình', ['Minh Tran', 'Lan Tran'])).toBeNull()
    expect(readTipAnswer(questions.PERSON, 'minh', ['Minh Tran', 'Lan Tran'])?.option).toBe(1)
    expect(readTipAnswer(questions.PERSON, 'Hồng', ['Hồng Trần', 'Lan Tran'])?.option).toBe(1)
  })

  it('keeps a minus sign, so that a negative amount is still noticed', () => {
    expect(take('lan -45 30')).toEqual(['lan', '-45 30'])
  })

  it.each(['45 30', 'tran 45 30', 'hoa 45 30', 'lan', 'lan minh 45 30', ''])(
    '"%s" names nobody for sure',
    (text) => {
      const found = take(text)
      // "lan minh": the second name stays in the text, so that it is not understood later
      if (text === 'lan minh 45 30') expect(found).toEqual(['lan', 'minh 45 30'])
      else expect(found).toBeNull()
    }
  )
})
