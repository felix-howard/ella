/**
 * Reminders against a real Postgres, with Twilio and Inngest replaced. Needs
 * TIP_LOG_TEST_DATABASE_URL, see tip-log-database.test.ts. Each test creates its
 * own organization; the database may hold thousands of other tip logs.
 */
import { randomInt, randomUUID } from 'node:crypto'
import { Prisma, type TipLog } from '@ella/db'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const databaseUrl = process.env.TIP_LOG_TEST_DATABASE_URL

const mocks = vi.hoisted(() => ({ sendSms: vi.fn(), sendEvent: vi.fn() }))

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
vi.mock('../../sms/twilio-client', async (importOriginal) => ({
  ...(await importOriginal<typeof twilioClient>()),
  sendSms: mocks.sendSms,
}))

import { prisma } from '../../../lib/db'
import type * as twilioClient from '../../sms/twilio-client'
import {
  addDays,
  localDateTime,
  localToday,
  textToday,
  workDateFromDb,
  yearOf,
  type WorkDate,
} from '../tip-dates'
import { markDayOff, saveEntry } from '../tip-entry-service'
import { enrollTipLog, pauseTipLog, resumeTipLog, updateTipLogSettings } from '../tip-log-service'
import { clearTipOptOut, recordTipOptOut } from '../tip-opt-out'
import { findDueReminders } from '../tip-reminder-selection'
import { sendReminders } from '../tip-reminder-sending'
import { requestWaitingTipTexts } from '../tip-sms-inbox'
import { processOldestTipSms } from '../tip-sms-processing'
import { updateTipSmsStatus } from '../tip-sms-sender'

const ZONE = 'America/Chicago'
const HOUR_MS = 60 * 60 * 1000
const sid = () => `SM${randomUUID().replaceAll('-', '')}`
const randomPhone = () => `+1713${randomInt(2_000_000, 9_999_999)}`

/** The instant of a local time in Central time, summer or winter */
function at(date: WorkDate, time = '20:30'): Date {
  const [hour, minute] = time.split(':').map(Number)
  const match = [5, 6]
    .map((offset) => new Date(Date.parse(`${date}T${time}:00Z`) + offset * HOUR_MS))
    .find((instant) => {
      const local = localDateTime(instant, ZONE)
      return local.date === date && local.hour === hour && local.minute === minute
    })
  if (!match) throw new Error('No such local time')
  return match
}

// Looking for due logs reads the whole database, which is slow on a busy computer
describe.skipIf(!databaseUrl)('tip reminders', { timeout: 120_000 }, () => {
  let organizationId: string
  let tipPhoneNumber: string
  /** Real calendar day; reminders are tried on the days after it */
  let today: WorkDate

  const enroll = async (name = 'Lan Tran', phone = randomPhone(), extra: object = {}) => {
    const client = await prisma.client.create({ data: { name, phone, organizationId } })
    const result = await enrollTipLog({
      organizationId,
      clientId: client.id,
      timezone: ZONE,
      actor: { type: 'SYSTEM' },
      consentSource: 'SMS',
      ...extra,
    })
    if (result.status !== 'ENROLLED') throw new Error(result.status)
    return result.tipLog
  }
  const tech = (log: TipLog) => ({
    organizationId,
    tipLogId: log.id,
    actor: { type: 'TECH' as const },
  })
  const day = (log: TipLog, workDate: WorkDate) => ({
    organizationId,
    tipLogId: log.id,
    workDate,
    actor: { source: 'PORTAL' as const },
    mode: 'create' as const,
  })
  const remind = (logs: TipLog[], now: Date) =>
    sendReminders(
      logs.map(({ id }) => id),
      () => now
    )
  const reminders = async (log: TipLog) =>
    (
      await prisma.tipReminder.findMany({
        where: { tipLogId: log.id },
        orderBy: { localDate: 'asc' },
      })
    ).map((reminder) => ({ ...reminder, date: workDateFromDb(reminder.localDate) }))
  const sentTexts = () => mocks.sendSms.mock.calls.map(([options]) => options.body as string)

  beforeEach(async () => {
    vi.clearAllMocks()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.sendEvent.mockResolvedValue({ ids: [] })
    mocks.sendSms.mockImplementation(async () => ({ success: true, sid: sid(), status: 'queued' }))
    tipPhoneNumber = `+1${randomInt(2_000_000_000, 9_999_999_999)}`
    organizationId = (
      await prisma.organization.create({
        data: { clerkOrgId: randomUUID(), name: 'Test firm', state: 'TX', tipPhoneNumber },
      })
    ).id
    today = localToday(new Date(), ZONE)
  })

  // Keeps the logs of this test out of every later search for due ones
  afterEach(async () => {
    await prisma.organization.update({ where: { id: organizationId }, data: { isActive: false } })
  })

  afterAll(() => prisma.$disconnect())

  it('sends one text from the tip number and remembers it', async () => {
    const log = await enroll()
    const now = at(addDays(today, 1))
    expect(await remind([log], now)).toEqual({ sent: 1, skipped: 0, failed: 0 })
    expect(mocks.sendSms).toHaveBeenCalledTimes(1)
    expect(mocks.sendSms.mock.calls[0][0]).toMatchObject({
      to: log.phone,
      from: tipPhoneNumber,
      maxRetries: 0,
      validForSeconds: 30 * 60,
      body: 'Hom nay duoc bao nhieu tip? Nhan 2 so: tien mat roi the. Vi du 45 30. Nghi thi nhan NGHI.',
    })
    const [reminder] = await reminders(log)
    expect(reminder).toMatchObject({ date: addDays(today, 1), kind: 'DAILY', sentAt: now })
    expect(reminder.twilioSid).toMatch(/^SM/)

    expect(await remind([log], at(addDays(today, 1), '20:45'))).toMatchObject({ skipped: 1 })
    expect(mocks.sendSms).toHaveBeenCalledTimes(1)
    expect(await remind([log], at(addDays(today, 2)))).toMatchObject({ sent: 1 })
  })

  it('finds due logs only, among all tip logs of the database', async () => {
    const ownOrganizationId = organizationId
    const due = await enroll()
    const later = await enroll('Minh', undefined, { reminderTime: '20:45' })
    const invited = await enroll('Hoa', undefined, { consentSource: undefined })
    const found = async (time: string) => {
      const ids = await findDueReminders(at(addDays(today, 1), time))
      return [due, later, invited].filter(({ id }) => ids.includes(id)).map(({ id }) => id)
    }
    expect(await found('20:15')).toEqual([])
    expect(await found('20:30')).toEqual([due.id])
    expect((await found('20:45')).sort()).toEqual([due.id, later.id].sort())
    expect(await found('21:00')).toEqual([])
    await prisma.organization.update({
      where: { id: ownOrganizationId },
      data: { tipPhoneNumber: null },
    })
    expect(await found('20:45')).toEqual([])
    // Also when the number disappears between finding and sending
    expect(await remind([due], at(addDays(today, 1)))).toMatchObject({ skipped: 1 })
    expect(await reminders(due)).toEqual([])
  })

  it('never sends two when runs overlap', async () => {
    const logs = await Promise.all([enroll(), enroll('Minh'), enroll('Hoa')])
    const now = at(addDays(today, 1))
    const runs = await Promise.all([remind(logs, now), remind(logs, now), remind(logs, now)])
    expect(runs.reduce((sum, { sent }) => sum + sent, 0)).toBe(3)
    expect(mocks.sendSms).toHaveBeenCalledTimes(3)
    expect(new Set(mocks.sendSms.mock.calls.map(([{ to }]) => to)).size).toBe(3)
  })

  describe('sends nothing', () => {
    const now = () => at(addDays(today, 1))
    const expectSilence = async (log: TipLog, when = now()) => {
      expect(await remind([log], when)).toEqual({ sent: 0, skipped: 1, failed: 0 })
      expect(await findDueReminders(when)).not.toContain(log.id)
      expect(mocks.sendSms).not.toHaveBeenCalled()
      expect(await reminders(log)).toEqual([])
    }

    it('after tips or a day off', async () => {
      const logged = await enroll()
      const off = await enroll('Minh')
      await saveEntry({ ...day(logged, today), cash: '45', card: '30' })
      await markDayOff(day(off, today))
      await expectSilence(logged, at(today))
      await expectSilence(off, at(today))
    })

    it('after STOP, until START', async () => {
      const log = await enroll()
      await recordTipOptOut({ organizationId, phone: log.phone })
      await expectSilence(log)
      await clearTipOptOut({ organizationId, phone: log.phone })
      expect(await remind([log], now())).toMatchObject({ sent: 1 })
    })

    it('while paused or switched off', async () => {
      const paused = await enroll()
      const off = await enroll('Minh')
      await pauseTipLog(tech(paused))
      await updateTipLogSettings({ ...tech(off), settings: { reminderEnabled: false } })
      await expectSilence(paused)
      await expectSilence(off)
      await resumeTipLog(tech(paused))
      expect(await remind([paused], now())).toMatchObject({ sent: 1 })
    })

    it('in a year the office has closed', async () => {
      const log = await enroll()
      const when = now()
      await prisma.tipYear.create({
        data: { tipLogId: log.id, year: yearOf(localToday(when, ZONE)), lockedAt: new Date() },
      })
      await expectSilence(log, when)
    })

    it('while a text of that phone waits, which may be a STOP', async () => {
      const log = await enroll()
      const waiting = await prisma.tipSmsMessage.create({
        data: {
          organizationId,
          direction: 'INBOUND',
          phone: log.phone,
          body: 'stop',
          twilioSid: sid(),
        },
      })
      await expectSilence(log)
      await prisma.tipSmsMessage.update({
        where: { id: waiting.id },
        data: { processedAt: new Date() },
      })
      expect(await remind([log], now())).toMatchObject({ sent: 1 })
    })

    it('from 21:00 on, also when the run started in time', async () => {
      const log = await enroll()
      await expectSilence(log, at(addDays(today, 1), '21:00'))

      const logs = await Promise.all(Array.from({ length: 12 }, (_, n) => enroll(`Tech ${n}`)))
      const end = at(addDays(today, 1), '21:00').getTime()
      let reads = 0
      // Every look at the clock is one second later; 21:00 passes halfway
      const run = await sendReminders(
        logs.map(({ id }) => id),
        () => new Date(end - 12_000 + 1_000 * reads++)
      )
      expect(run.sent).toBeGreaterThan(0)
      expect(run.skipped).toBeGreaterThan(0)
      const validFor = mocks.sendSms.mock.calls.map(([options]) => options.validForSeconds)
      expect(validFor).toHaveLength(run.sent)
      expect(Math.min(...validFor)).toBeGreaterThanOrEqual(1)
    })

    it('when 21:00 passes between storing and sending', async () => {
      const log = await enroll()
      const times = ['20:59', '21:00'].map((time) => at(addDays(today, 1), time))
      const run = await sendReminders([log.id], () => times.shift()!)
      expect(run).toEqual({ sent: 0, skipped: 0, failed: 1 })
      expect(mocks.sendSms).not.toHaveBeenCalled()
      expect(await prisma.tipSmsMessage.findFirst({ where: { tipLogId: log.id } })).toMatchObject({
        twilioStatus: 'failed',
      })
    })
  })

  it('names the techs of a shared phone, one text each', async () => {
    const phone = randomPhone()
    const logs = [await enroll('Nguyễn Thị Lan', phone), await enroll('Minh', phone)]
    await remind(logs, at(addDays(today, 1)))
    expect(
      sentTexts()
        .map((body) => body.split(':')[0])
        .sort()
    ).toEqual(['Minh', 'Nguyen Thi Lan'])
  })

  describe('an open question', () => {
    const yesterday = () => addDays(today, -1)
    const openQuestion = (log: TipLog) =>
      prisma.tipSmsSession.create({
        data: {
          organizationId,
          phone: log.phone,
          pending: {
            askedAt: new Date().toISOString(),
            isRepeated: false,
            question: {
              type: 'CONFIRM',
              tipLogId: log.id,
              intent: { type: 'LOG', cash: '45', card: '30', date: yesterday() },
            },
          },
          expiresAt: new Date(Date.now() + 12 * HOUR_MS),
        },
      })

    it('about another day is closed, so that the answer is about today', async () => {
      const log = await enroll()
      await openQuestion(log)
      expect(await remind([log], at(addDays(today, 1)))).toMatchObject({ sent: 1 })
      const { id: messageId } = await prisma.tipSmsMessage.create({
        data: {
          organizationId,
          direction: 'INBOUND',
          phone: log.phone,
          body: '50 20',
          twilioSid: sid(),
        },
      })
      await processOldestTipSms({ messageId, isLastAttempt: false })
      const entries = await prisma.tipEntry.findMany({ where: { tipLogId: log.id } })
      expect(entries.map(({ workDate }) => workDateFromDb(workDate))).toEqual([
        textToday(new Date(), ZONE),
      ])
      expect(entries[0].cashAmount.toFixed(2)).toBe('50.00')
    })

    it('from a moment ago is answered first', async () => {
      const log = await enroll()
      const now = at(addDays(today, 1))
      const { id } = await openQuestion(log)
      const askedAt = (minutesAgo: number) =>
        prisma.tipSmsSession.update({
          where: { id },
          data: { updatedAt: new Date(now.getTime() - minutesAgo * 60_000) },
        })
      await askedAt(1)
      expect(await remind([log], now)).toMatchObject({ skipped: 1 })
      expect(await prisma.tipSmsSession.count({ where: { id } })).toBe(1)
      expect(await reminders(log)).toEqual([])
      await askedAt(11)
      expect(await remind([log], now)).toMatchObject({ sent: 1 })
      expect(await prisma.tipSmsSession.count({ where: { id } })).toBe(0)
    })
  })

  describe('failures', () => {
    it('one failing text does not stop the others and is not tried again', async () => {
      const logs = await Promise.all([enroll(), enroll('Minh'), enroll('Hoa')])
      mocks.sendSms.mockImplementation(async ({ to }) => {
        if (to === logs[0].phone) throw new Error('connection lost')
        if (to === logs[1].phone) return { success: false, error: 'TWILIO_SEND_FAILED' }
        return { success: true, sid: sid(), status: 'queued' }
      })
      const now = at(addDays(today, 1))
      expect(await remind(logs, now)).toEqual({ sent: 1, skipped: 0, failed: 2 })
      expect((await reminders(logs[1]))[0]).toMatchObject({ sentAt: null, twilioSid: null })
      expect(await remind(logs, now)).toEqual({ sent: 0, skipped: 3, failed: 0 })
      expect(mocks.sendSms).toHaveBeenCalledTimes(3)
      const logged = JSON.stringify(vi.mocked(console.error).mock.calls)
      expect(logged).not.toContain(logs[0].phone.slice(-7))
    })

    it('an outage does not count as silence of the tech', async () => {
      const log = await enroll()
      mocks.sendSms.mockResolvedValue({ success: false, error: 'TWILIO_SEND_FAILED' })
      for (const days of [1, 2, 3, 4]) await remind([log], at(addDays(today, days)))
      expect(mocks.sendSms).toHaveBeenCalledTimes(4)
      expect((await reminders(log)).map(({ kind }) => kind)).toEqual(Array(4).fill('DAILY'))
    })

    it.each([
      // The number of the office is not registered (yet): nobody gets a text
      ['30034', ['DAILY', 'DAILY', 'DAILY', 'DAILY']],
      // The campaign is suspended
      ['30033', ['DAILY', 'DAILY', 'DAILY', 'DAILY']],
      // The phone does not exist any more, or is never on
      ['30005', ['DAILY', 'DAILY', 'DAILY']],
      ['30003', ['DAILY', 'DAILY', 'DAILY']],
    ])('delivery error %s reported later', async (ErrorCode, expected) => {
      const log = await enroll()
      let date = addDays(today, 1)
      // Four evenings that are no Sunday
      while (new Date(date).getUTCDay() !== 1) date = addDays(date, 1)
      for (const days of [0, 1, 2, 3]) {
        await remind([log], at(addDays(date, days)))
        const sent = await prisma.tipSmsMessage.findMany({
          where: { tipLogId: log.id, twilioStatus: 'queued' },
        })
        for (const { id, twilioSid } of sent) {
          await updateTipSmsStatus(id, {
            MessageSid: twilioSid,
            MessageStatus: 'undelivered',
            ErrorCode,
          })
        }
      }
      expect((await reminders(log)).map(({ kind }) => kind)).toEqual(expected)
    })

    it('records a STOP that only Twilio knew about', async () => {
      const log = await enroll()
      mocks.sendSms.mockResolvedValue({ success: false, error: 'TWILIO_ERROR_21610:stopped' })
      expect(await remind([log], at(addDays(today, 1)))).toMatchObject({ failed: 1 })
      const after = await prisma.tipLog.findUniqueOrThrow({ where: { id: log.id } })
      expect(after.optedOutAt).not.toBeNull()
      expect(await remind([log], at(addDays(today, 2)))).toMatchObject({ skipped: 1 })
    })
  })

  describe('without an answer', () => {
    /** A Monday far enough back that the whole story is over by now */
    let monday: WorkDate
    let log: TipLog

    /** Every run between 20:30 and 21:00 on each of these days */
    const passDays = async (from: WorkDate, count: number) => {
      for (let index = 0; index < count; index++) {
        for (const time of ['20:30', '20:45']) await remind([log], at(addDays(from, index), time))
      }
    }
    const inbound = (outcome: string, createdAt: Date, tipLogId: string | null = log.id) =>
      prisma.tipSmsMessage.create({
        data: {
          organizationId,
          tipLogId,
          direction: 'INBOUND',
          phone: log.phone,
          body: '?',
          twilioSid: sid(),
          processedAt: createdAt,
          createdAt,
          result: { outcome },
        },
      })
    const kinds = async () =>
      (await reminders(log)).map(({ date, kind }) => `${kind} ${daysAfterMonday(date)}`)
    const daysAfterMonday = (date: WorkDate) =>
      Math.round((Date.parse(date) - Date.parse(monday)) / (24 * HOUR_MS))

    beforeEach(async () => {
      monday = addDays(today, -70)
      while (new Date(monday).getUTCDay() !== 1) monday = addDays(monday, 1)
      log = await enroll()
      const joinedAt = at(monday, '12:00')
      log = await prisma.tipLog.update({
        where: { id: log.id },
        data: { createdAt: joinedAt, consentAt: joinedAt, updatedAt: joinedAt },
      })
    })

    const QUIET = [
      'DAILY 0',
      'DAILY 1',
      'DAILY 2',
      'WEEKLY 6',
      'WEEKLY 13',
      'WEEKLY 20',
      'WEEKLY 27',
    ]

    it('3 daily texts, 4 weekly ones with the missing days, then silence', async () => {
      await passDays(monday, 45)
      expect(await kinds()).toEqual(QUIET)
      const url = expect.stringContaining(`/tips/${log.accessToken}\nNgung nhan tin: STOP`)
      const weekly = sentTexts().slice(3)
      expect(weekly).toEqual([url, url, url, url])
      // Monday to Saturday, then whole weeks
      expect(weekly.map((body) => /thieu (\d) ngay/.exec(body)?.[1])).toEqual(['6', '7', '7', '7'])

      // A new entry starts again with daily texts
      await saveEntry({ ...day(log, addDays(today, -1)), cash: '45', card: '30' })
      mocks.sendSms.mockClear()
      await passDays(addDays(today, 1), 1)
      expect(sentTexts()).toEqual([expect.stringMatching(/^Hom nay/)])
    })

    it('the third daily text on a Sunday is not followed by a weekly one', async () => {
      monday = addDays(monday, 4)
      const joinedAt = at(monday, '12:00')
      await prisma.tipLog.update({
        where: { id: log.id },
        data: { createdAt: joinedAt, updatedAt: joinedAt },
      })
      await passDays(monday, 10)
      expect(await kinds()).toEqual(['DAILY 0', 'DAILY 1', 'DAILY 2', 'WEEKLY 9'])
    })

    it('an answer in between keeps daily texts going', async () => {
      await passDays(monday, 2)
      await inbound('TOTAL', at(addDays(monday, 2), '09:00'))
      await passDays(addDays(monday, 2), 4)
      expect(await kinds()).toEqual(['DAILY 0', 'DAILY 1', 'DAILY 2', 'DAILY 3', 'DAILY 4'])
    })

    it('a text that nobody on a shared phone can be matched to counts as an answer', async () => {
      await passDays(monday, 2)
      await inbound('HELP', at(addDays(monday, 2), '09:00'), null)
      await passDays(addDays(monday, 2), 3)
      expect(await kinds()).toEqual(['DAILY 0', 'DAILY 1', 'DAILY 2', 'DAILY 3', 'DAILY 4'])
    })

    it.each(['UNCLEAR_NOT_UNDERSTOOD', 'PHOTO', 'REACTION', 'ASKED_AGAIN', 'FAILED'])(
      'an automatic answer (%s) is no answer',
      async (outcome) => {
        await passDays(monday, 2)
        await inbound(outcome, at(addDays(monday, 2), '09:00'))
        await passDays(addDays(monday, 2), 4)
        expect(await kinds()).toEqual(['DAILY 0', 'DAILY 1', 'DAILY 2'])
      }
    )

    it('starts again when the tech switches reminders off and on', async () => {
      await passDays(monday, 45)
      for (const reminderEnabled of [false, true]) {
        await updateTipLogSettings({ ...tech(log), settings: { reminderEnabled } })
      }
      expect(await remind([log], at(addDays(today, 1)))).toMatchObject({ sent: 1 })
      expect((await kinds()).slice(0, 7)).toEqual(QUIET)
      expect((await reminders(log)).at(-1)?.kind).toBe('DAILY')
    })
  })

  describe('texts nobody handled', () => {
    const receive = (phone: string, ageSeconds: number, extra: object = {}) =>
      prisma.tipSmsMessage.create({
        data: {
          organizationId,
          direction: 'INBOUND',
          phone,
          body: '45 30',
          twilioSid: sid(),
          createdAt: new Date(Date.now() - ageSeconds * 1000),
          ...extra,
        },
      })

    it('are requested again after 2 minutes, once per phone', async () => {
      const [a, b, c, d] = Array.from({ length: 4 }, randomPhone)
      const own = [
        await receive(a, 300),
        await receive(a, 200),
        await receive(b, 150),
        await receive(c, 60),
        await receive(d, 300, { processedAt: new Date() }),
      ].map(({ id }) => id)
      const requested = await requestWaitingTipTexts()
      const ids = mocks.sendEvent.mock.calls.map(([event]) => event.data.messageId as string)
      expect(requested).toBe(ids.length)
      // One of the two texts of the first phone, and the one of the second
      const requestedOwn = own.filter((id) => ids.includes(id))
      expect(requestedOwn).toHaveLength(2)
      expect(own.slice(0, 2).some((id) => ids.includes(id))).toBe(true)
      expect(ids).toContain(own[2])
    })

    it('do not stop when an event cannot be sent', async () => {
      await receive(randomPhone(), 300)
      mocks.sendEvent.mockRejectedValue(new Error('down'))
      expect(await requestWaitingTipTexts()).toBe(0)
    })
  })

  it('handles 500 due logs long before the next run starts', { timeout: 300_000 }, async () => {
    const people = Array.from({ length: 500 }, (_, index) => ({
      clientId: `c-${randomUUID()}`,
      name: `Tech ${index}`,
      phone: `+1832${String(2_000_000 + index)}`,
    }))
    await prisma.client.createMany({
      data: people.map(({ clientId, name, phone }) => ({
        id: clientId,
        name,
        phone,
        organizationId,
      })),
    })
    await prisma.tipLog.createMany({
      data: people.map(({ clientId, name, phone }) => ({
        clientId,
        organizationId,
        phone,
        displayName: name,
        timezone: ZONE,
        status: 'ACTIVE' as const,
        consentAt: new Date(),
        accessToken: randomUUID(),
      })),
    })
    const logs = await prisma.tipLog.findMany({ where: { organizationId } })
    // Two months of tips each
    await prisma.$executeRaw`
      INSERT INTO "TipEntryRevision" ("id", "tipLogId", "entryId", "workplaceId", "workDate", "source", "createdAt")
      SELECT gen_random_uuid()::text, l."id", 'e', 'w', CURRENT_DATE - n, 'SMS', now() - n * interval '1 day'
      FROM "TipLog" l, generate_series(1, 60) n WHERE l."id" IN (${Prisma.join(logs.map(({ id }) => id))})
    `
    // About what a request to Twilio takes
    mocks.sendSms.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100))
      return { success: true, sid: sid(), status: 'queued' }
    })
    const now = at(addDays(today, 1))
    const startedAt = Date.now()
    const due = new Set(await findDueReminders(now))
    const own = logs.filter(({ id }) => due.has(id))
    expect(own).toHaveLength(500)
    expect(await remind(own, now)).toEqual({ sent: 500, skipped: 0, failed: 0 })
    // Some 15 seconds on a free computer; runs are 15 minutes apart
    expect(Date.now() - startedAt).toBeLessThan(5 * 60 * 1000)
  })
})
