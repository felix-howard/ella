/**
 * Texts to the tip number from webhook to reply, against a real Postgres. Only
 * Twilio, Inngest and the AI are replaced. Needs TIP_LOG_TEST_DATABASE_URL, see
 * tip-log-database.test.ts. Each test creates its own organization.
 */
import { randomInt, randomUUID } from 'node:crypto'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const databaseUrl = process.env.TIP_LOG_TEST_DATABASE_URL

const mocks = vi.hoisted(() => ({
  sendSms: vi.fn(),
  sendEvent: vi.fn(),
  askAi: vi.fn(),
  /** Runs inside the transaction that stores the reply: a rejection is a crash after saving */
  beforeQueue: vi.fn(),
}))

vi.mock('../../../lib/db', async () => {
  const url = process.env.TIP_LOG_TEST_DATABASE_URL
  if (!url) return { prisma: {} }
  if (!['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
    throw new Error('TIP_LOG_TEST_DATABASE_URL must point at this computer')
  }
  const { PrismaClient } = await import('@ella/db')
  return {
    prisma: new PrismaClient({ datasourceUrl: url, transactionOptions: { maxWait: 15_000 } }),
  }
})
vi.mock('../../../lib/inngest', () => ({ inngest: { send: mocks.sendEvent } }))
vi.mock('../../ai/gemini-client', () => ({ generateJsonContent: mocks.askAi }))
vi.mock('../../sms/twilio-client', async (importOriginal) => ({
  ...(await importOriginal<typeof twilioClient>()),
  sendSms: mocks.sendSms,
}))
vi.mock('../tip-sms-sender', async (importOriginal) => {
  const original = await importOriginal<typeof tipSmsSender>()
  const queueTipSms: typeof original.queueTipSms = async (...args) => {
    await mocks.beforeQueue()
    return original.queueTipSms(...args)
  }
  return { ...original, queueTipSms }
})

import { prisma } from '../../../lib/db'
import type * as twilioClient from '../../sms/twilio-client'
import type * as tipSmsSender from '../tip-sms-sender'
import { addDays, textToday, workDateToDb } from '../tip-dates'
import { saveEntry } from '../tip-entry-service'
import { sendTipInvitation } from '../tip-invitation'
import { enrollTipLog, pauseTipLog } from '../tip-log-service'
import { findTipOrganization, receiveTipSms } from '../tip-sms-inbox'
import { processOldestTipSms } from '../tip-sms-processing'
import { updateTipSmsStatus } from '../tip-sms-sender'

const PHONE = '+17135550147'
const ZONE = 'America/Chicago'
const sid = () => `SM${randomUUID().replaceAll('-', '')}`

describe.skipIf(!databaseUrl)('texts to the tip number', () => {
  let organizationId: string
  let tipPhoneNumber: string
  let today: string
  let shortToday: string

  const createClient = (name = 'Lan Tran', extra: object = {}) =>
    prisma.client.create({ data: { name, phone: PHONE, organizationId, ...extra } })
  const enroll = async (name = 'Lan Tran', extra: object = {}) => {
    const client = await createClient(name)
    const result = await enrollTipLog({
      organizationId,
      clientId: client.id,
      timezone: ZONE,
      actor: { type: 'SYSTEM' },
      consentSource: 'STAFF',
      ...extra,
    })
    if (result.status !== 'ENROLLED') throw new Error(result.status)
    return result.tipLog
  }

  const receive = async (body: string, extra: object = {}) => {
    const organization = await findTipOrganization(tipPhoneNumber)
    return receiveTipSms(organization!, {
      MessageSid: sid(),
      From: PHONE,
      To: tipPhoneNumber,
      Body: body,
      NumMedia: '0',
      ...extra,
    })
  }
  /** What the background job does with the latest event */
  const runJob = async (isLastAttempt = false) => {
    const { messageId } = mocks.sendEvent.mock.lastCall![0].data as { messageId: string }
    while (await processOldestTipSms({ messageId, isLastAttempt })) {
      // Until nothing is waiting
    }
  }
  const sentTexts = () => mocks.sendSms.mock.calls.map(([options]) => options.body as string)
  /** Lets an open question become older */
  const waitSeconds = async (seconds: number) => {
    const open = await session()
    if (!open) return
    const pending = open.pending as { askedAt: string }
    const askedAt = new Date(Date.parse(pending.askedAt) - seconds * 1000).toISOString()
    await prisma.tipSmsSession.update({
      where: { id: open.id },
      data: { pending: { ...pending, askedAt } },
    })
  }
  /** Sends a text, some time after the one before, and returns the new replies */
  const text = async (body: string, extra: object = {}) => {
    await waitSeconds(30)
    const before = sentTexts().length
    await receive(body, extra)
    await runJob()
    return sentTexts().slice(before)
  }
  const entries = (tipLogId?: string) =>
    prisma.tipEntry.findMany({
      where: { organizationId, tipLogId },
      orderBy: { workDate: 'asc' },
    })
  const amounts = async (tipLogId?: string) =>
    (await entries(tipLogId)).map(
      ({ cashAmount, cardAmount }) => `${cashAmount.toFixed(2)} ${cardAmount.toFixed(2)}`
    )
  const session = () => prisma.tipSmsSession.findFirst({ where: { organizationId } })
  const lastInbound = () =>
    prisma.tipSmsMessage.findFirstOrThrow({
      where: { organizationId, direction: 'INBOUND' },
      orderBy: { createdAt: 'desc' },
    })

  beforeEach(async () => {
    vi.clearAllMocks()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.sendEvent.mockResolvedValue({ ids: [] })
    mocks.sendSms.mockImplementation(async () => ({ success: true, sid: sid(), status: 'queued' }))
    mocks.askAi.mockResolvedValue({ success: true, data: { intent: 'UNCLEAR' } })
    tipPhoneNumber = `+1${randomInt(2_000_000_000, 9_999_999_999)}`
    organizationId = (
      await prisma.organization.create({
        data: { clerkOrgId: randomUUID(), name: 'Test firm', state: 'TX', tipPhoneNumber },
      })
    ).id
    today = textToday(new Date(), ZONE)
    shortToday = `${Number(today.slice(5, 7))}/${Number(today.slice(8))}`
  })

  afterAll(() => prisma.$disconnect())

  describe('receiving', () => {
    it('stores a text once and sends an event without private data', async () => {
      const MessageSid = sid()
      expect(await receive('45 30', { MessageSid })).toBe('RECEIVED')
      expect(await receive('45 30', { MessageSid })).toBe('DUPLICATE')
      expect(await prisma.tipSmsMessage.count({ where: { organizationId } })).toBe(1)
      expect(mocks.sendEvent).toHaveBeenCalledTimes(1)
      const event = JSON.stringify(mocks.sendEvent.mock.calls)
      expect(event).not.toContain(PHONE.slice(-7))
      expect(event).not.toContain('45 30')
    })

    it('keeps the text for later when the event cannot be sent', async () => {
      mocks.sendEvent.mockRejectedValue(new Error('down'))
      expect(await receive('45 30')).toBe('RECEIVED')
      expect((await lastInbound()).processedAt).toBeNull()
    })

    it('ignores short codes and inactive organizations', async () => {
      expect(await receive('45 30', { From: '72855' })).toBe('IGNORED')
      await prisma.organization.update({ where: { id: organizationId }, data: { isActive: false } })
      expect(await receive('45 30')).toBe('IGNORED')
      expect(await prisma.tipSmsMessage.count({ where: { organizationId } })).toBe(0)
    })
  })

  it('takes a YES to the invitation of the office as consent', async () => {
    const log = await enroll('Lan Tran', { consentSource: undefined })
    expect(log.consentAt).toBeNull()
    const { id: staffId } = await prisma.staff.create({
      data: { email: `${randomUUID()}@example.test`, name: 'Mai', organizationId },
    })
    const invite = { organizationId, tipLogId: log.id, staffId }
    expect(await sendTipInvitation(invite)).toEqual({ status: 'SENT' })
    expect(await text('Yes')).toHaveLength(1)
    const after = await prisma.tipLog.findUniqueOrThrow({ where: { id: log.id } })
    expect(after).toMatchObject({ status: 'ACTIVE', consentSource: 'SMS' })
    expect(after.consentAt).not.toBeNull()
    expect(await entries()).toEqual([])
  })

  describe('saving', () => {
    it('saves two numbers for today and confirms from the tip number', async () => {
      const log = await enroll()
      expect(await text('45 30')).toEqual([
        `Da ghi ${shortToday}: mat $45, the $30, tong $75. Thang nay $75. Sai thi nhan SUA.`,
      ])
      expect(await entries()).toMatchObject([{ tipLogId: log.id, source: 'SMS' }])
      expect(await amounts()).toEqual(['45.00 30.00'])
      expect(mocks.sendSms).toHaveBeenCalledWith(
        expect.objectContaining({ to: PHONE, from: tipPhoneNumber, maxRetries: 0 })
      )
      expect(await lastInbound()).toMatchObject({
        tipLogId: log.id,
        processedAt: expect.any(Date),
        result: { outcome: 'SAVED' },
      })
    })

    it('asks whether one number was cash or card', async () => {
      await enroll()
      const [question] = await text('75')
      expect(question).toMatch(/^\$75 ngay .* la tien mat hay the\?/)
      expect(await entries()).toHaveLength(0)
      expect((await text('2'))[0]).toContain('mat $0, the $75')
      expect(await amounts()).toEqual(['0.00 75.00'])
      expect(await session()).toBeNull()
    })

    it('asks before replacing or adding', async () => {
      await enroll()
      await text('45 30')
      expect(await text('50 0')).toEqual([
        `${shortToday} da ghi mat $45, the $30. Nhan 1 = thay bang mat $50, the $0, 2 = cong them.`,
      ])
      expect(await amounts()).toEqual(['45.00 30.00'])
      await text('2')
      expect(await amounts()).toEqual(['95.00 30.00'])
      await text('50 0')
      await text('1')
      expect(await amounts()).toEqual(['50.00 0.00'])
    })

    it('asks again when the day changed between question and answer', async () => {
      const log = await enroll()
      await text('45 30')
      await text('50 0')
      const onPage = { organizationId, tipLogId: log.id, workDate: today } as const
      await saveEntry({
        ...onPage,
        mode: 'replace',
        cash: '60',
        card: '0',
        actor: { source: 'PORTAL' },
      })
      expect((await text('1'))[0]).toContain('da ghi mat $60, the $0')
      expect(await amounts()).toEqual(['60.00 0.00'])
      await text('1')
      expect(await amounts()).toEqual(['50.00 0.00'])
    })

    it('saves what the AI read only after a yes', async () => {
      await enroll()
      mocks.askAi.mockResolvedValue({
        success: true,
        data: { intent: 'LOG', cash: '45', card: '30', date: null, note: null },
      })
      const message = 'bua nay duoc bon lam tien mat con the thi ba chuc'
      expect((await text(message))[0]).toMatch(/^Mat \$45, the \$30, ngay .* dung khong\?/)
      expect(await entries()).toHaveLength(0)
      await text('1')
      expect(await amounts()).toEqual(['45.00 30.00'])

      await text(message)
      await text('sai')
      expect(sentTexts().at(-1)).toContain('Chua ghi gi ca')
      expect(await session()).toBeNull()
    })

    it('lets a new complete text replace an open question', async () => {
      await enroll()
      await text('75')
      await text('45 30')
      expect(await amounts()).toEqual(['45.00 30.00'])
      expect((await text('1'))[0]).toContain('Chua hieu')
      expect(await amounts()).toEqual(['45.00 30.00'])
    })

    it('does not read a day off as zero tips to add', async () => {
      await enroll()
      await text('45 30')
      expect((await text('nghi'))[0]).toContain('1 = thay bang nghi, 2 = giu nguyen')
      expect((await text('2'))[0]).toContain('Da giu nguyen')
      expect(await amounts()).toEqual(['45.00 30.00'])
      await text('nghi')
      await text('1')
      expect(await entries()).toMatchObject([{ isDayOff: true }])
    })

    it('asks which salon, and keeps the salons apart', async () => {
      const log = await enroll()
      await prisma.tipWorkplace.create({ data: { tipLogId: log.id, name: 'Tiệm Hoa' } })
      expect(await text('45 30')).toEqual(['Tip cua tiem nao? Nhan so: 1 = Tiem 1, 2 = Tiem Hoa'])
      expect((await text('2'))[0]).toContain('tai Tiem Hoa')
      await text('10 0')
      await text('1')
      expect((await amounts()).sort()).toEqual(['10.00 0.00', '45.00 30.00'])
    })

    it('activates an invited tech with the first saved tips, but not before', async () => {
      const log = await enroll('Lan Tran', { consentSource: undefined })
      const status = async () =>
        (await prisma.tipLog.findUniqueOrThrow({ where: { id: log.id } })).status
      await text('tong')
      expect(await status()).toBe('INVITED')
      await text('45 30')
      expect(await status()).toBe('ACTIVE')
    })

    it('still saves for a paused log, which stays paused', async () => {
      const log = await enroll()
      await pauseTipLog({ organizationId, tipLogId: log.id, actor: { type: 'SYSTEM' } })
      expect(await text('45 30')).toHaveLength(1)
      expect(await prisma.tipLog.findUnique({ where: { id: log.id } })).toMatchObject({
        status: 'PAUSED',
      })
    })
  })

  describe('open questions', () => {
    it('expire after 12 hours', async () => {
      await enroll()
      await text('75')
      await prisma.tipSmsSession.updateMany({
        where: { organizationId },
        data: { expiresAt: new Date(Date.now() - 1000) },
      })
      expect((await text('1'))[0]).toContain('Chua hieu')
      expect(await entries()).toHaveLength(0)
    })

    it('are repeated once, then dropped', async () => {
      await enroll()
      const [question] = await text('75')
      expect(await text('da chi')).toEqual([question])
      expect((await text('da chi'))[0]).toContain('Chua hieu')
      expect((await text('1'))[0]).toContain('Chua hieu')
      expect(await entries()).toHaveLength(0)
    })

    it('are not answered by a number written before the question went out', async () => {
      await enroll()
      await receive('75')
      await receive('1')
      await runJob()
      expect(await entries()).toHaveLength(0)
      expect(sentTexts()[1]).toBe(sentTexts()[0])
      await text('1')
      expect(await amounts()).toEqual(['75.00 0.00'])
    })

    it('accept words that explain themselves even when sent too early', async () => {
      await enroll()
      await receive('75')
      await receive('tien mat')
      await runJob()
      expect(await amounts()).toEqual(['75.00 0.00'])
    })

    it.each([
      ['hôm nay em được bảy chục', 'tien mat', 'Mat $70, the $0'],
      ['hôm nay em được bảy chục', '70 tien mat', 'Mat $70, the $0'],
      ['7500', 'tien mat', 'Mat $7,500, the $0'],
      ['7500', 'the', 'Mat $0, the $7,500'],
    ])('confirm "%s" when "%s" was sent before the question', async (first, second, shown) => {
      await enroll()
      mocks.askAi.mockResolvedValue({
        success: true,
        data: { intent: 'ONE_NUMBER', amount: '70', date: { daysAgo: 0 } },
      })
      await receive(first)
      await receive(second)
      await runJob()
      const reply = sentTexts().at(-1)!
      expect(reply).toContain(shown)
      expect(reply).toContain('dung khong?')
      expect(await entries()).toHaveLength(0)
    })

    it.each([
      ['7500', 'tien mat', 1],
      ['7500', '7500 tien mat', 1],
      ['2000 30', 'ok chi', 1],
      ['2000 30', 'dạ', 1],
      ['7500', 'tien mat', 10],
      ['2000 30', 'ok chi', 10],
    ])('"%s", then "%s" %i seconds after the question', async (first, second, seconds) => {
      await enroll()
      await text(first)
      await waitSeconds(seconds)
      const before = sentTexts().length
      await receive(second)
      await runJob()
      const [reply] = sentTexts().slice(before)
      if (seconds < 8) {
        // The question may not have reached the phone yet
        expect(reply).toContain('dung khong?')
        expect(await entries()).toHaveLength(0)
        await text('ok')
      }
      expect(await entries()).toHaveLength(1)
    })

    it('still take an answer that was on its way while the question was repeated', async () => {
      await enroll()
      await text('75')
      await receive('da chi')
      await receive('1')
      await runJob()
      expect(await amounts()).toEqual(['75.00 0.00'])
    })

    it('become one confirmation when cash and card come in two texts', async () => {
      await enroll()
      await text('45')
      await text('30')
      expect(sentTexts()[1]).toMatch(/^Mat \$45, the \$30, ngay .* dung khong\?/)
      await text('1')
      expect(await amounts()).toEqual(['45.00 30.00'])
    })

    it.each([
      ['45', 'the 30', '45.00 30.00'],
      ['45', 'tien mat 30', '30.00 45.00'],
      ['hom qua 45', 'card 30', '45.00 30.00'],
      ['45', 'mat 20 the 25', '20.00 25.00'],
    ])('keep the first amount when "%s" is followed by "%s"', async (first, second, saved) => {
      await enroll()
      await text(first)
      const [reply] = await text(second)
      if (reply.includes('dung khong?')) await text('1')
      expect(await amounts()).toEqual([saved])
    })

    it('are not silently replaced by one half', async () => {
      await enroll()
      await text('1500 30')
      expect((await text('the 40'))[0]).toMatch(/^Mat \$0, the \$40, .* dung khong\?/)
      expect(await entries()).toHaveLength(0)
    })

    it('do not take a greeting or thanks for a yes', async () => {
      await enroll()
      const [question] = await text('2000 30')
      expect(await text('cô ơi')).toEqual([question])
      await text('cam on co')
      expect(await entries()).toHaveLength(0)
    })

    it('keep their day when the answer repeats the amount', async () => {
      await enroll()
      await text('hom qua 45')
      await text('45 tien mat')
      expect(await entries()).toMatchObject([{ workDate: workDateToDb(addDays(today, -1)) }])
      expect(await amounts()).toEqual(['45.00 0.00'])
    })

    it.each([
      ['hom qua 45', ['mat 20 the 25']],
      ['hom qua 1500 30', ['150 30']],
      ['hom qua 45', ['tôi được 20 25']],
    ])('keep their day when "%s" is corrected with %j', async (first, corrections) => {
      await enroll()
      mocks.askAi.mockResolvedValue({
        success: true,
        data: { intent: 'LOG', cash: '20', card: '25' },
      })
      await text(first)
      for (const correction of corrections) {
        const [, , day] = addDays(today, -1).split('-').map(Number)
        expect((await text(correction))[0]).toMatch(new RegExp(`ngay ${day} thang .* dung khong`))
      }
      expect(await entries()).toHaveLength(0)
      await text('1')
      expect(await entries()).toMatchObject([{ workDate: workDateToDb(addDays(today, -1)) }])
    })

    it('name the refused day in the example of how to send it again', async () => {
      await enroll()
      await text('hom qua 1500 30')
      const [reply] = await text('2')
      const example = /Vi du: (\S+ 45 30)$/.exec(reply)?.[1]
      expect(example).toBeDefined()
      await text(example!)
      expect(await entries()).toMatchObject([{ workDate: workDateToDb(addDays(today, -1)) }])
      await text('2000 30')
      expect((await text('2'))[0]).toContain('Vi du: 45 30')
    })

    it('do not move tips that name their own day', async () => {
      await enroll()
      await text('hom qua 45')
      await text(`${shortToday} 45 tien mat`)
      expect(await entries()).toMatchObject([{ workDate: workDateToDb(today) }])
      await text('hom qua 2000 10')
      await text(`${shortToday} 60 10`)
      expect((await session())?.pending).toMatchObject({
        question: { type: 'EXISTING', intent: { date: today } },
      })
    })

    it('take "$2" for an amount, not for the second option', async () => {
      await enroll()
      await text('75')
      expect((await text('$2'))[0]).toMatch(/^Mat \$75, the \$2, /)
      expect(await entries()).toHaveLength(0)
    })

    it('do not turn "off tomorrow" into a day off today', async () => {
      await enroll('Mai Tran')
      expect((await text('mai nghi'))[0]).toContain('dung khong?')
      expect(await entries()).toHaveLength(0)
    })

    it('do not thank for a yes with a name either', async () => {
      await enroll()
      const [question] = await text('2000 30')
      expect(await text('yes Lan')).toEqual([question])
      expect(await session()).not.toBeNull()
    })

    it('do not thank for a yes that comes too late', async () => {
      await enroll()
      await text('2000 30')
      await prisma.tipSmsSession.deleteMany({ where: { organizationId } })
      expect((await text('yes'))[0]).toContain('Chua hieu')
      expect(await entries()).toHaveLength(0)
    })

    it('can be left without changing the day', async () => {
      await enroll()
      await text('45 30')
      await text('50 0')
      expect((await text('khong'))[0]).toContain('Da giu nguyen')
      expect(await amounts()).toEqual(['45.00 30.00'])
      expect(await session()).toBeNull()
    })

    it('never turn a wrong menu number into a tip', async () => {
      await enroll()
      await text('75')
      await text('3')
      expect(mocks.askAi).not.toHaveBeenCalled()
      expect(await entries()).toHaveLength(0)
    })

    it('survive a question about the total', async () => {
      await enroll()
      await text('75')
      expect((await text('tong'))[0]).toContain('Ca nam: $0.')
      await text('1')
      expect(await amounts()).toEqual(['75.00 0.00'])
    })
  })

  describe('shared phone', () => {
    it('asks whose tips they are, also by name', async () => {
      const lan = await enroll('Lan Tran')
      const minh = await enroll('Minh Tran')
      expect(await text('45 30')).toEqual(['Tip cua ai? Nhan so: 1 = Lan Tran, 2 = Minh Tran'])
      expect((await text('2'))[0]).toMatch(/^Minh Tran: Da ghi/)
      await text('lan 10 20')
      expect(await amounts(minh.id)).toEqual(['45.00 30.00'])
      expect(await amounts(lan.id)).toEqual(['10.00 20.00'])
    })

    it('never guesses between two techs with the same first name', async () => {
      const lan = await enroll('Lan Tran')
      const other = await enroll('Lan Nguyen')
      const replies = await text('lan 45 30')
      expect(replies).toHaveLength(1)
      expect(replies[0]).not.toContain('Da ghi')
      expect(await amounts()).toEqual([])
      expect(await entries(lan.id)).toEqual([])
      expect(await entries(other.id)).toEqual([])
    })

    it('keeps the first amount while asking whose tips they are', async () => {
      const lan = await enroll('Lan Tran')
      await enroll('Minh Tran')
      await text('45')
      expect((await text('30'))[0]).toContain('Tip cua ai?')
      expect((await text('1'))[0]).toMatch(/^Lan Tran: Mat \$45, the \$30, .* dung khong\?/)
      await text('1')
      expect(await amounts(lan.id)).toEqual(['45.00 30.00'])
    })

    it.each([['70 tien mat', '1'], ['lan 70 0']])(
      'confirms what the AI read before "%s" saves it',
      async (...answers) => {
        await enroll('Lan Tran')
        await enroll('Minh Tran')
        mocks.askAi.mockResolvedValueOnce({
          success: true,
          data: { intent: 'ONE_NUMBER', amount: '70', date: { daysAgo: 2 } },
        })
        expect((await text('hom kia khach cho bay chuc'))[0]).toContain('Tip cua ai?')
        for (const answer of answers) await text(answer)
        expect(sentTexts().at(-1)).toMatch(/^Lan Tran: Mat \$70, the \$0, .* dung khong\?/)
        expect(await entries()).toHaveLength(0)
      }
    )

    it('joins two amounts only for the same person', async () => {
      await enroll('Lan Tran')
      await enroll('Minh Tran')
      await text('lan 45')
      expect((await text('lan 30'))[0]).toMatch(/^Lan Tran: Mat \$45, the \$30, /)
      await text('lan 45')
      expect((await text('minh 30'))[0]).toMatch(/^Minh Tran: \$30 /)
    })

    it('closes the question about the person after a total or a link', async () => {
      await enroll('Lan Tran')
      await enroll('Minh Tran')
      for (const command of ['tong', 'link']) {
        expect((await text(command))[0]).toContain('Tip cua ai?')
        await text('1')
        expect(await session()).toBeNull()
      }
    })

    it('does not let a name change what the text says', async () => {
      await enroll('Mật Tran')
      await enroll('Nhã Tran')
      expect((await text('mat 45'))[0]).toContain('Tip cua ai?')
      await text('2')
      expect(await amounts()).toEqual(['45.00 0.00'])
      expect((await text('10 20 nha'))[0]).toContain('Tip cua ai?')
    })

    it.each(['tien mat 45 the 30', 'tiền mặt 45 thẻ 30', 'tien mat 45'])(
      'does not take the money in "%s" for a tech called Tien',
      async (message) => {
        await enroll('Tien Nguyen')
        await enroll('Lan Tran')
        expect((await text(message))[0]).toContain('Tip cua ai?')
        expect(await entries()).toHaveLength(0)
      }
    )

    it.each(['lam duoc 45 30', 'làm được 45 30', 'lan hom qua 45 30'])(
      'confirms "%s", where the name may be another word or more is said than tips',
      async (message) => {
        await enroll('Lam Nguyen')
        await enroll('Lan Tran')
        expect((await text(message))[0]).toContain('dung khong?')
        expect(await entries()).toHaveLength(0)
      }
    )

    it('confirms when a name could be another word', async () => {
      await enroll('Minh Tran')
      await enroll('Lan Tran')
      expect((await text('minh 45 30'))[0]).toMatch(/^Minh Tran: Mat \$45, .* dung khong\?/)
      expect(await entries()).toHaveLength(0)
    })

    it('treats STOP with a name as STOP for the phone', async () => {
      await enroll('Lan Tran')
      await enroll('Minh Tran')
      await text('lan stop')
      expect(await prisma.tipLog.count({ where: { organizationId, optedOutAt: null } })).toBe(0)
    })
  })

  describe('STOP and START', () => {
    it('stays silent after Twilio’s own word and after every later text', async () => {
      await enroll()
      expect(await text('STOP')).toEqual([])
      expect(await prisma.tipLog.findFirst({ where: { organizationId } })).toMatchObject({
        optedOutAt: expect.any(Date),
      })
      expect(await text('45 30')).toEqual([])
      expect(await amounts()).toEqual(['45.00 30.00'])
      expect(await text('75')).toEqual([])
      expect(await session()).toBeNull()
      expect((await text('START'))[0]).toContain('Cam on ban')
      expect(await text('tong')).toHaveLength(1)
    })

    it('confirms a STOP in other words once, because Twilio does not', async () => {
      await enroll()
      expect(await text('stop texting me')).toEqual(['Da ngung nhan tin. Nhan START de nhan lai.'])
      expect(await text('stop texting me')).toEqual([])
    })

    it('beats an open question', async () => {
      await enroll()
      await text('75')
      await text('dung nhan tin nua')
      expect(await prisma.tipPhoneOptOut.count({ where: { organizationId } })).toBe(1)
      expect(await session()).toBeNull()
    })

    it('records the STOP that Twilio reports when sending', async () => {
      await enroll()
      mocks.sendSms.mockResolvedValue({ success: false, error: 'TWILIO_ERROR_21610:blocked' })
      await text('45 30')
      expect(await prisma.tipPhoneOptOut.count({ where: { organizationId } })).toBe(1)
      expect(
        await prisma.tipSmsMessage.findFirst({ where: { organizationId, direction: 'OUTBOUND' } })
      ).toMatchObject({ twilioStatus: 'failed:21610' })
    })

    it('takes "yes" as consent of an invited tech', async () => {
      await enroll('Lan Tran', { consentSource: undefined })
      await text('Yes')
      expect(await prisma.tipLog.findFirst({ where: { organizationId } })).toMatchObject({
        status: 'ACTIVE',
        consentSource: 'SMS',
      })
    })
  })

  describe('signing up with TIP', () => {
    const logs = () => prisma.tipLog.findMany({ where: { organizationId } })

    it('enrolls the one matching client once, and sends the link again when repeated', async () => {
      const client = await createClient()
      const [first] = await text('TIP')
      const [second] = await text('tip')
      const [log, ...others] = await logs()
      expect(others).toEqual([])
      expect(log).toMatchObject({
        clientId: client.id,
        status: 'ACTIVE',
        consentSource: 'SMS',
        timezone: ZONE,
        phone: PHONE,
      })
      expect(first).toContain(`/tips/${log.accessToken}`)
      expect(second).toBe(first)
    })

    it('answers alike for no client, several clients and a business', async () => {
      const replies: string[] = []
      const tryWith = async (names: string[], extra: object = {}) => {
        await prisma.client.deleteMany({ where: { organizationId } })
        await prisma.tipSmsMessage.deleteMany({ where: { organizationId } })
        for (const name of names) await createClient(name, extra)
        replies.push(...(await text('TIP')))
        expect(await lastInbound()).toMatchObject({
          tipLogId: null,
          result: { outcome: 'JOIN_NEEDS_REVIEW' },
        })
      }
      await tryWith([])
      await tryWith(['Lan', 'Minh'])
      await tryWith(['Nails LLC'], { clientType: 'BUSINESS' })
      await tryWith(['New Caller'], { source: 'INCOMING_CALL' })
      expect(replies).toHaveLength(4)
      expect(new Set(replies).size).toBe(1)
      expect(await logs()).toEqual([])
    })

    it('prefers the person over a business on the same phone', async () => {
      await createClient('Nails LLC', { clientType: 'BUSINESS' })
      const person = await createClient()
      await text('TIP')
      expect(await logs()).toMatchObject([{ clientId: person.id }])
    })

    it('does not send the link to a phone the log has moved away from', async () => {
      const log = await enroll()
      await prisma.tipLog.update({ where: { id: log.id }, data: { phone: '+17135550199' } })
      const [reply] = await text('TIP')
      expect(reply).not.toContain('/tips/')
    })
  })

  describe('strangers', () => {
    it('get one reply a day, nothing is saved and the AI is not asked', async () => {
      expect(await text('hom nay duoc 45 do')).toHaveLength(1)
      expect(await text('45 30')).toEqual([])
      expect(await text('TIP')).toEqual([])
      expect(mocks.askAi).not.toHaveBeenCalled()
      expect(await entries()).toEqual([])
    })
  })

  it('never creates clients, or anything in the office inbox', async () => {
    const taxCase = { client: { organizationId } }
    await text('TIP')
    await text('xin chao')
    expect(await prisma.client.count({ where: { organizationId } })).toBe(0)

    await enroll()
    await text('45 30')
    await text('xin chao')
    await text('', { NumMedia: '1' })
    expect(await prisma.client.count({ where: { organizationId } })).toBe(1)
    expect(await prisma.taxCase.count({ where: taxCase })).toBe(0)
    expect(await prisma.conversation.count({ where: { taxCase } })).toBe(0)
    expect(await prisma.message.count({ where: { conversation: { taxCase } } })).toBe(0)
    expect(await prisma.action.count({ where: { taxCase } })).toBe(0)
  })

  describe('other texts', () => {
    it('answers a photo, but uses the amounts written with it', async () => {
      await enroll()
      expect((await text('', { NumMedia: '1' }))[0]).toContain('Chua doc duoc hinh')
      expect((await text('45 30', { NumMedia: '1' }))[0]).toContain('Da ghi')
    })

    it('does not answer a reaction', async () => {
      await enroll()
      expect(await text('Liked “Da ghi 12/17: mat $45”')).toEqual([])
      expect((await lastInbound()).processedAt).not.toBeNull()
    })

    it('sends the link, help and how to fix a day', async () => {
      const log = await enroll()
      expect((await text('link'))[0]).toContain(`/tips/${log.accessToken}`)
      expect((await text('sua'))[0]).toContain(`/tips/${log.accessToken}`)
      expect((await text('?'))[0]).toContain('TONG')
    })

    it('stops answering a machine that never says anything useful', async () => {
      await enroll()
      for (let index = 0; index < 12; index++) await text('auto reply')
      expect(mocks.sendSms).toHaveBeenCalledTimes(10)
      expect(await text('45 30')).toHaveLength(1)
    })
  })

  describe('failures', () => {
    it('does not add an amount twice after a crash between saving and replying', async () => {
      await enroll()
      await text('45 30')
      await text('10 0')
      mocks.sendSms.mockClear()
      mocks.beforeQueue.mockRejectedValueOnce(new Error('crash'))
      await receive('2')
      await expect(runJob()).rejects.toThrow()
      expect(await amounts()).toEqual(['55.00 30.00'])
      expect(mocks.sendSms).not.toHaveBeenCalled()

      await runJob()
      expect(await amounts()).toEqual(['55.00 30.00'])
      expect(sentTexts()).toEqual([expect.stringContaining('mat $55, the $30')])
      expect(await session()).toBeNull()

      // Handled completely, only the last mark is missing
      const { id } = await lastInbound()
      await prisma.tipSmsMessage.update({ where: { id }, data: { processedAt: null } })
      await runJob()
      expect(mocks.sendSms).toHaveBeenCalledTimes(1)
    })

    it('logs the day the text was sent, even when the job runs after midnight', async () => {
      await enroll()
      const yesterday = new Date(Date.parse(`${today}T12:00:00Z`) - 24 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10)
      await receive('45 30')
      await prisma.tipSmsMessage.updateMany({
        where: { organizationId, direction: 'INBOUND' },
        data: { createdAt: new Date(`${yesterday}T23:30:00-06:00`) },
      })
      await runJob()
      expect(sentTexts()).toEqual([
        expect.stringContaining(
          `Da ghi ${Number(yesterday.slice(5, 7))}/${Number(yesterday.slice(8))}:`
        ),
      ])
      expect((await entries()).map(({ workDate }) => workDate.toISOString().slice(0, 10))).toEqual([
        yesterday,
      ])
    })

    it('replies once when two runs handle one text at the same time', async () => {
      await enroll()
      await receive('45 30')
      await Promise.all([runJob(), runJob(), runJob()])
      expect(await amounts()).toEqual(['45.00 30.00'])
      expect(mocks.sendSms).toHaveBeenCalledTimes(1)
    })

    it('handles two quick texts in order, whichever event comes first', async () => {
      await enroll()
      await receive('45 30')
      await receive('10 0')
      await runJob()
      expect(sentTexts()[0]).toContain('Da ghi')
      expect(sentTexts()[1]).toContain('da ghi mat $45, the $30')
    })

    it('asks the AI once, also when the rest is repeated', async () => {
      await enroll()
      mocks.askAi.mockResolvedValue({
        success: true,
        data: { intent: 'ONE_NUMBER', amount: '45', date: null },
      })
      mocks.beforeQueue.mockRejectedValueOnce(new Error('crash'))
      await receive('bua nay kiem duoc 45 do')
      await expect(runJob()).rejects.toThrow()
      await runJob()
      expect(sentTexts()).toEqual([expect.stringContaining('la tien mat hay the?')])
      expect(mocks.askAi).toHaveBeenCalledTimes(1)
    })

    it('tries again, then tells the tech and moves on to the next text', async () => {
      const log = await enroll()
      await receive('tong')
      const broken = await lastInbound()
      await receive('45 30')
      mocks.beforeQueue
        .mockRejectedValueOnce(new Error(PHONE))
        .mockRejectedValueOnce(new Error(PHONE))
      const run = (isLastAttempt: boolean) =>
        processOldestTipSms({ messageId: broken.id, isLastAttempt })
      await expect(run(false)).rejects.toThrow(`Tip text ${broken.id} failed`)
      expect(mocks.sendSms).not.toHaveBeenCalled()
      expect(await run(true)).toBe(true)
      expect(sentTexts()).toEqual([expect.stringContaining('He thong dang ban')])
      await runJob()
      expect(await amounts(log.id)).toEqual(['45.00 30.00'])
      expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(PHONE.slice(-7))
    })

    it('confirms a saved tip instead of asking for it again when the reply kept failing', async () => {
      await enroll()
      await text('45 30')
      await text('10 0')
      await receive('2')
      mocks.sendSms.mockClear()
      mocks.beforeQueue.mockRejectedValueOnce(new Error('crash'))
      await runJob(true)
      expect(await amounts()).toEqual(['55.00 30.00'])
      expect(sentTexts()).toEqual([expect.stringContaining('mat $55, the $30')])
      expect(await session()).toBeNull()
    })

    it('never lets one text block the next ones, even when nothing can be replied', async () => {
      await enroll()
      await text('75')
      await receive('tong')
      mocks.sendSms.mockClear()
      mocks.beforeQueue
        .mockRejectedValueOnce(new Error(PHONE))
        .mockRejectedValueOnce(new Error(PHONE))
      await runJob(true)
      expect(mocks.sendSms).not.toHaveBeenCalled()
      expect(await lastInbound()).toMatchObject({
        processedAt: expect.any(Date),
        result: { outcome: 'FAILED' },
      })
      expect(await text('45 30')).toHaveLength(1)
    })

    it('records a STOP with a name even when handling it fails', async () => {
      await enroll('Lan Tran')
      await enroll('Minh Tran')
      await receive('lan stop')
      mocks.beforeQueue.mockRejectedValueOnce(new Error('crash'))
      await runJob(true)
      expect(mocks.sendSms).not.toHaveBeenCalled()
      expect(await prisma.tipPhoneOptOut.count({ where: { organizationId } })).toBe(1)
    })

    it('loses a reply rather than sending it twice', async () => {
      await enroll()
      mocks.sendSms.mockRejectedValueOnce(new Error('socket closed'))
      await receive('45 30')
      await expect(runJob()).rejects.toThrow()
      await runJob()
      expect(mocks.sendSms).toHaveBeenCalledTimes(1)
      expect(await amounts()).toEqual(['45.00 30.00'])
      expect((await lastInbound()).processedAt).not.toBeNull()
    })

    it('never logs the phone or the text', async () => {
      const log = vi.spyOn(console, 'log').mockImplementation(() => {})
      await enroll()
      mocks.sendSms.mockResolvedValue({ success: false, error: `Bad number ${PHONE}` })
      await text('bi mat 45 do cua toi')
      const output = JSON.stringify([
        log.mock.calls,
        vi.mocked(console.warn).mock.calls,
        vi.mocked(console.error).mock.calls,
      ])
      expect(output).toContain('not sent')
      expect(output).not.toContain(PHONE.slice(-7))
      expect(output).not.toContain('bi mat')
    })
  })

  describe('delivery reports', () => {
    const reply = () =>
      prisma.tipSmsMessage.findFirstOrThrow({ where: { organizationId, direction: 'OUTBOUND' } })

    it('follow the text and do not go back after the final one', async () => {
      await enroll()
      await text('45 30')
      const { id, twilioSid } = await reply()
      const report = (MessageStatus: string, extra: object = {}) =>
        updateTipSmsStatus(id, { MessageSid: twilioSid, MessageStatus, ...extra })
      expect(await report('undelivered', { ErrorCode: '30003' })).toBe(true)
      expect(await report('sent')).toBe(false)
      expect((await reply()).twilioStatus).toBe('undelivered:30003')
    })

    it('correct a text that seemed to fail', async () => {
      await enroll()
      mocks.sendSms.mockResolvedValue({ success: false, error: 'timeout' })
      await text('45 30')
      const { id, twilioStatus } = await reply()
      expect(twilioStatus).toBe('failed')
      const form = { MessageSid: sid(), MessageStatus: 'delivered' }
      expect(await updateTipSmsStatus(id, form)).toBe(true)
      expect((await reply()).twilioStatus).toBe('delivered')
    })

    it('do not touch received texts or the report of another message', async () => {
      await enroll()
      await text('45 30')
      const inbound = await lastInbound()
      const form = { MessageSid: sid(), MessageStatus: 'delivered' }
      expect(await updateTipSmsStatus(inbound.id, form)).toBe(false)
      expect(await updateTipSmsStatus((await reply()).id, form)).toBe(false)
    })

    it('may arrive before Twilio’s answer is stored', async () => {
      await enroll()
      mocks.sendSms.mockImplementation(async ({ statusCallback }) => {
        expect(statusCallback === undefined || statusCallback.includes('tip-status')).toBe(true)
        const { id } = await reply()
        await updateTipSmsStatus(id, { MessageSid: 'SM-early', MessageStatus: 'delivered' })
        return { success: true, sid: 'SM-early', status: 'queued' }
      })
      await prisma.tipSmsMessage.deleteMany({ where: { twilioSid: 'SM-early' } })
      await text('45 30')
      expect(await reply()).toMatchObject({ twilioSid: 'SM-early', twilioStatus: 'delivered' })
    })
  })

  it('keeps organizations apart, even for the same phone', async () => {
    await enroll()
    const first = { organizationId, tipPhoneNumber }
    tipPhoneNumber = `+1${randomInt(2_000_000_000, 9_999_999_999)}`
    organizationId = (
      await prisma.organization.create({
        data: { clerkOrgId: randomUUID(), name: 'Other firm', tipPhoneNumber },
      })
    ).id
    expect((await text('45 30'))[0]).toContain('lien he van phong')
    await text('STOP')
    expect(
      await prisma.tipLog.count({
        where: { organizationId: first.organizationId, optedOutAt: null },
      })
    ).toBe(1)
    expect(await prisma.tipEntry.count({ where: { organizationId: first.organizationId } })).toBe(0)
  })
})
