/**
 * The monthly text against a real Postgres, with Twilio and Inngest replaced. Needs
 * TIP_LOG_TEST_DATABASE_URL, see tip-log-database.test.ts. Each test creates its own
 * organization; the database may hold thousands of other tip logs.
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
import { findDueSummaries, sendSummaries, summaryDate } from '../tip-monthly-summary'
import { recordTipOptOut } from '../tip-opt-out'
import { findDueReminders } from '../tip-reminder-selection'

const ZONE = 'America/Chicago'
const sid = () => `SM${randomUUID().replaceAll('-', '')}`
const randomPhone = () => `+1713${randomInt(2_000_000, 9_999_999)}`
/** Winter time in Chicago is 6 hours behind */
const february = (day: number, time = '10:00') => {
  const [hour, minute] = time.split(':').map(Number)
  return new Date(Date.UTC(2027, 1, day, hour + 6, minute))
}

describe('time of the monthly text', () => {
  const at = (timezone: string, time: string) => summaryDate({ timezone }, new Date(time))

  it('is 10:00 local time on the first three days', () => {
    const chicago = (time: Date) => summaryDate({ timezone: ZONE }, time)
    expect(chicago(february(1, '09:59'))).toBeNull()
    expect(chicago(february(1))).toBe('2027-02-01')
    expect(chicago(february(1, '21:00'))).toBeNull()
    expect(chicago(february(3))).toBe('2027-02-03')
    expect(chicago(february(4))).toBeNull()
  })

  it('follows the time zone and summer time of the tech', () => {
    expect(at(ZONE, '2027-07-01T15:00:00Z')).toBe('2027-07-01')
    expect(at(ZONE, '2027-07-01T14:59:00Z')).toBeNull()
    expect(at('America/Los_Angeles', '2027-07-01T17:00:00Z')).toBe('2027-07-01')
    expect(at('America/New_York', '2027-07-01T14:00:00Z')).toBe('2027-07-01')
    // Already the 1st in London, still the 31st for the tech
    expect(at('Pacific/Honolulu', '2027-02-01T05:00:00Z')).toBeNull()
  })
})

// Looking for due logs reads the whole database, which is slow on a busy computer
describe.skipIf(!databaseUrl)('the monthly text', { timeout: 120_000 }, () => {
  let organizationId: string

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
  const tips = async (log: TipLog, date: string, cashAmount: string, cardAmount = '0') => {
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
        cardAmount,
        isDayOff: cashAmount === '0' && cardAmount === '0',
        source: 'PORTAL',
      },
    })
  }
  const send = (logs: TipLog[], now = february(1)) =>
    sendSummaries(
      logs.map(({ id }) => id),
      () => now
    )
  const isFound = async (log: TipLog, now = february(1)) =>
    (await findDueSummaries(now)).includes(log.id)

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

  it('has the totals of last month of all salons and opens the page at the reports', async () => {
    const log = await enroll()
    await tips(log, '2026-12-31', '100')
    await tips(log, '2027-01-01', '800.50', '600')
    await tips(log, '2027-01-31', '19.50', '10')
    await tips(log, '2027-02-01', '7')
    expect(await isFound(log)).toBe(true)
    expect(await send([log])).toEqual({ sent: 1, skipped: 0, failed: 0 })
    const { to, body } = mocks.sendSms.mock.calls[0][0]
    expect(to).toBe(log.phone)
    expect(body).toContain('Tip thang 1: mat $820, the $610, tong $1,430.')
    expect(body).toMatch(new RegExp(`/tips/${log.accessToken}#r$`))
    expect(await prisma.tipReminder.findMany({ where: { tipLogId: log.id } })).toMatchObject([
      { kind: 'MONTHLY', localDate: workDateToDb('2027-02-01'), sentAt: february(1) },
    ])
  })

  it('goes out once a month, also when runs overlap or the first one failed', async () => {
    const logs = [await enroll(), await enroll('Minh')]
    for (const log of logs) {
      await tips(log, '2027-01-05', '45')
      await tips(log, '2027-02-05', '45')
    }
    const runs = await Promise.all([send(logs), send(logs), send(logs)])
    expect(runs.reduce((sum, { sent }) => sum + sent, 0)).toBe(2)
    for (const now of [february(1, '10:15'), february(2), february(3)]) {
      expect(await isFound(logs[0], now)).toBe(false)
      expect(await send(logs, now)).toEqual({ sent: 0, skipped: 2, failed: 0 })
    }
    expect(mocks.sendSms).toHaveBeenCalledTimes(2)

    const march = (day: number) => new Date(Date.UTC(2027, 2, day, 16))
    mocks.sendSms.mockResolvedValueOnce({ success: false, error: 'TIMEOUT' })
    expect(await send([logs[0]], march(1))).toMatchObject({ failed: 1 })
    expect(await send([logs[0]], march(2))).toMatchObject({ skipped: 1 })
    expect(mocks.sendSms).toHaveBeenCalledTimes(3)
  })

  it('catches up on the 2nd when nothing ran on the 1st', async () => {
    const log = await enroll()
    await tips(log, '2027-01-05', '45')
    expect(await send([log], february(2))).toMatchObject({ sent: 1 })
    expect(await send([log], february(3))).toMatchObject({ skipped: 1 })
  })

  it('reaches nobody who stopped, paused, switched off or never agreed', async () => {
    const logs = {
      stopped: await enroll('A'),
      paused: await enroll('B'),
      off: await enroll('C'),
      invited: await enroll('D', undefined, { consentSource: undefined }),
      noTips: await enroll('E'),
      onlyDaysOff: await enroll('F'),
      waiting: await enroll('G'),
    }
    const target = (log: TipLog) => ({
      organizationId,
      tipLogId: log.id,
      actor: { type: 'TECH' as const },
    })
    for (const [name, log] of Object.entries(logs)) {
      if (name === 'noTips') await tips(log, '2026-12-05', '45')
      else await tips(log, '2027-01-05', name === 'onlyDaysOff' ? '0' : '45')
    }
    await recordTipOptOut({ organizationId, phone: logs.stopped.phone })
    await pauseTipLog(target(logs.paused))
    await updateTipLogSettings({ ...target(logs.off), settings: { reminderEnabled: false } })
    const waiting = await prisma.tipSmsMessage.create({
      data: {
        organizationId,
        direction: 'INBOUND',
        phone: logs.waiting.phone,
        body: 'stop',
        twilioSid: sid(),
      },
    })
    const all = Object.values(logs)
    const due = await findDueSummaries(february(1))
    expect(all.filter(({ id }) => due.includes(id))).toEqual([])
    expect(await send(all)).toEqual({ sent: 0, skipped: all.length, failed: 0 })
    expect(mocks.sendSms).not.toHaveBeenCalled()
    expect(
      await prisma.tipReminder.count({ where: { tipLogId: { in: all.map(({ id }) => id) } } })
    ).toBe(0)

    // Once the waiting text is handled, the next day makes up for it
    await prisma.tipSmsMessage.update({
      where: { id: waiting.id },
      data: { processedAt: new Date() },
    })
    expect(await send([logs.waiting], february(2))).toMatchObject({ sent: 1 })
  })

  it('leaves an open question and the evening reminder alone', async () => {
    const log = await enroll()
    await tips(log, '2027-01-05', '45')
    const session = await prisma.tipSmsSession.create({
      data: {
        organizationId,
        phone: log.phone,
        pending: {},
        expiresAt: new Date(Date.now() + 60_000),
      },
    })
    expect(await send([log])).toMatchObject({ sent: 1 })
    expect(await prisma.tipSmsSession.findUnique({ where: { id: session.id } })).not.toBeNull()
    expect(await findDueReminders(february(1, '20:30'))).toContain(log.id)
  })

  it('names the techs of a shared phone', async () => {
    const phone = randomPhone()
    const logs = [await enroll('Nguyễn Thị Lan', phone), await enroll('Minh', phone)]
    for (const log of logs) await tips(log, '2027-01-05', '45')
    await send(logs)
    const texts = mocks.sendSms.mock.calls.map(([{ body }]) => body.split(':')[0]).sort()
    expect(texts).toEqual(['Minh', 'Nguyen Thi Lan'])
  })
})
