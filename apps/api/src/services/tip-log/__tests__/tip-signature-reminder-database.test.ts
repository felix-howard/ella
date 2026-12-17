/**
 * The January text about signing last year, on a real Postgres with Twilio and Inngest
 * replaced. Needs TIP_LOG_TEST_DATABASE_URL, see tip-log-database.test.ts. Each test
 * creates its own organization; the database may hold thousands of other tip logs.
 */
import { randomInt, randomUUID } from 'node:crypto'
import type { TipLog } from '@ella/db'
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
  // West of UTC, where a date that goes in as a moment becomes the day before
  const datasourceUrl = `${url}?options=${encodeURIComponent('-c TimeZone=America/Los_Angeles')}`
  return { prisma: new PrismaClient({ datasourceUrl, transactionOptions: { maxWait: 15_000 } }) }
})
vi.mock('../../../lib/inngest', () => ({ inngest: { send: mocks.sendEvent } }))
vi.mock('../../sms/twilio-client', async (importOriginal) => ({
  ...(await importOriginal<typeof twilioClient>()),
  sendSms: mocks.sendSms,
}))

import { prisma } from '../../../lib/db'
import type * as twilioClient from '../../sms/twilio-client'
import { workDateToDb } from '../tip-dates'
import { enrollTipLog, pauseTipLog, updateTipLogSettings } from '../tip-log-service'
import { recordTipOptOut } from '../tip-opt-out'
import { findDueReminders } from '../tip-reminder-selection'
import { sendReminders } from '../tip-reminder-sending'
import {
  findDueSignatureReminders,
  sendSignatureReminders,
  signatureReminderDate,
} from '../tip-signature-reminder'

const ZONE = 'America/Chicago'
const sid = () => `SM${randomUUID().replaceAll('-', '')}`
const randomPhone = () => `+1713${randomInt(2_000_000, 9_999_999)}`
/** Winter time in Chicago is 6 hours behind */
const january = (day: number, time = '10:00', year = 2028) => {
  const [hour, minute] = time.split(':').map(Number)
  return new Date(Date.UTC(year, 0, day, hour + 6, minute))
}

describe('time of the text about signing', () => {
  const at = (now: Date, reminderTime = '20:30') =>
    signatureReminderDate({ timezone: ZONE, reminderTime }, now)

  it('is the morning from January 5 to 31', () => {
    expect(at(january(4))).toBeNull()
    expect(at(january(5, '09:59'))).toBeNull()
    expect(at(january(5))).toBe('2028-01-05')
    expect(at(january(5, '11:00'))).toBeNull()
    expect(at(january(31))).toBe('2028-01-31')
    expect(at(january(32))).toBeNull()
  })

  it('is not later than the reminder of the day', () => {
    expect(at(january(5, '08:30'), '08:30')).toBe('2028-01-05')
    expect(at(january(5, '10:00'), '08:30')).toBeNull()
  })

  it('never comes about a year before 2027', () => {
    expect(at(january(5, '10:00', 2027))).toBeNull()
  })
})

// Looking for due logs reads the whole database, which is slow on a busy computer
describe.skipIf(!databaseUrl)('the text about signing', { timeout: 120_000 }, () => {
  let organizationId: string

  const enroll = async (extra: object = {}) => {
    const client = await prisma.client.create({
      data: { name: 'Lan Tran', phone: randomPhone(), organizationId },
    })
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
  const tips = async (log: TipLog, date: string, cashAmount = '10') => {
    const { id: workplaceId } = await prisma.tipWorkplace.findFirstOrThrow({
      where: { tipLogId: log.id },
    })
    await prisma.tipEntry.create({
      data: {
        organizationId,
        tipLogId: log.id,
        workplaceId,
        workDate: workDateToDb(date),
        cashAmount,
        cardAmount: 0,
        isDayOff: cashAmount === '0',
        source: 'PORTAL',
      },
    })
  }
  const withTips = async (extra?: object) => {
    const log = await enroll(extra)
    await tips(log, '2027-12-31')
    return log
  }
  const send = (log: TipLog, now = january(5)) => sendSignatureReminders([log.id], () => now)
  const isFound = async (log: TipLog, now = january(5)) =>
    (await findDueSignatureReminders(now)).includes(log.id)

  beforeEach(async () => {
    vi.clearAllMocks()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.sendEvent.mockResolvedValue({ ids: [] })
    mocks.sendSms.mockImplementation(async () => ({ success: true, sid: sid(), status: 'queued' }))
    const tipPhoneNumber = `+1${randomInt(2_000_000_000, 9_999_999_999)}`
    organizationId = (
      await prisma.organization.create({
        data: { clerkOrgId: randomUUID(), name: 'Test firm', state: 'TX', tipPhoneNumber },
      })
    ).id
  })

  // Keeps the logs of this test out of every later search for due ones
  afterEach(async () => {
    await prisma.organization.update({ where: { id: organizationId }, data: { isActive: false } })
  })

  afterAll(() => prisma.$disconnect())

  it('goes out once, opens the page at the signature and replaces the reminder of that day', async () => {
    const log = await withTips()
    expect(await isFound(log)).toBe(true)
    expect(await Promise.all([send(log), send(log)])).toContainEqual({
      sent: 1,
      skipped: 0,
      failed: 0,
    })
    expect(mocks.sendSms).toHaveBeenCalledTimes(1)
    const { body } = mocks.sendSms.mock.lastCall![0]
    expect(body).toContain('So tip 2027 chua ky')
    expect(body).toContain(`/tips/${log.accessToken}#y`)

    const evening = (day: number) => january(day, '20:30')
    expect(await findDueReminders(evening(5))).not.toContain(log.id)
    expect(await findDueReminders(evening(6))).toContain(log.id)
    for (const day of [5, 6, 31]) expect(await isFound(log, january(day))).toBe(false)
    expect(await send(log, january(20))).toMatchObject({ sent: 0, skipped: 1 })
    // Next year it is about the next year
    await tips(log, '2028-06-01')
    expect(await isFound(log, january(5, '10:00', 2029))).toBe(true)
  })

  it('is not tried again after a failure', async () => {
    const log = await withTips()
    mocks.sendSms.mockResolvedValue({ success: false, error: 'TIMEOUT' })
    expect(await send(log)).toMatchObject({ failed: 1 })
    expect(await isFound(log, january(6))).toBe(false)
  })

  it('waits for the next day when the reminder of this day is out already', async () => {
    const log = await withTips()
    await prisma.tipLog.update({ where: { id: log.id }, data: { reminderTime: '08:00' } })
    expect(await sendReminders([log.id], () => january(5, '08:00'))).toMatchObject({ sent: 1 })
    expect(await send(log, january(5, '08:15'))).toMatchObject({ sent: 0 })
    expect(await isFound(log, january(6, '08:00'))).toBe(true)
  })

  it('goes to nobody who signed, has nothing to sign, or whose year is closed', async () => {
    const [signed, closed, cleared] = [await withTips(), await withTips(), await withTips()]
    const year = (log: TipLog, data: object) =>
      prisma.tipYear.create({ data: { tipLogId: log.id, year: 2027, ...data } })
    await year(signed, { signedAt: new Date() })
    await year(closed, { lockedAt: new Date() })
    await year(cleared, {})
    const onlyDaysOff = await enroll()
    await tips(onlyDaysOff, '2027-12-31', '0')
    const onlyOtherYears = await enroll()
    await tips(onlyOtherYears, '2026-12-31')
    await tips(onlyOtherYears, '2028-01-01')

    const found = await findDueSignatureReminders(january(5))
    expect(found).toContain(cleared.id)
    for (const log of [signed, closed, onlyDaysOff, onlyOtherYears]) {
      expect(found).not.toContain(log.id)
      expect(await send(log)).toMatchObject({ sent: 0, skipped: 1 })
    }
  })

  it('does not go to a phone that answered none of the reminders', async () => {
    const log = await withTips()
    const remind = (kind: 'DAILY' | 'WEEKLY', dates: string[]) =>
      prisma.tipReminder.createMany({
        data: dates.map((date) => ({
          tipLogId: log.id,
          kind,
          localDate: workDateToDb(date),
          sentAt: new Date(),
          createdAt: new Date(Date.now() + 1000),
        })),
      })
    await remind('DAILY', ['2027-11-01', '2027-11-02', '2027-11-03'])
    await remind('WEEKLY', ['2027-11-07', '2027-11-14', '2027-11-21'])
    expect(await isFound(log)).toBe(true)
    await remind('WEEKLY', ['2027-11-28'])
    expect(await isFound(log)).toBe(false)
    expect(await send(log)).toMatchObject({ sent: 0, skipped: 1 })
  })

  it('goes only to phones that get reminders', async () => {
    const invited = await withTips({ consentSource: undefined })
    const off = await withTips()
    const paused = await withTips()
    const stopped = await withTips()
    const waiting = await withTips()
    const target = (log: TipLog) => ({
      organizationId,
      tipLogId: log.id,
      actor: { type: 'TECH' as const },
    })
    await updateTipLogSettings({ ...target(off), settings: { reminderEnabled: false } })
    await pauseTipLog(target(paused))
    await recordTipOptOut({ organizationId, phone: stopped.phone })
    await prisma.tipSmsMessage.create({
      data: { organizationId, phone: waiting.phone, direction: 'INBOUND', body: 'STOP' },
    })
    const found = await findDueSignatureReminders(january(5))
    for (const log of [invited, off, paused, stopped, waiting]) {
      expect(found).not.toContain(log.id)
      expect(await send(log)).toMatchObject({ sent: 0, skipped: 1 })
    }
    expect(mocks.sendSms).not.toHaveBeenCalled()
  })
})
