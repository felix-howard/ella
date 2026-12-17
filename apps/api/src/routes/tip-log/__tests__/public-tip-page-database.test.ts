/**
 * The personal tip page on a real Postgres: what one link can see and change.
 * Runs only with TIP_LOG_TEST_DATABASE_URL; how to set that up is explained in
 * services/tip-log/__tests__/tip-log-database.test.ts.
 */
import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const databaseUrl = process.env.TIP_LOG_TEST_DATABASE_URL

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

import type { TipLog } from '@ella/db'
import { prisma } from '../../../lib/db'
import { __resetRateLimitMapForTests } from '../../../middleware/rate-limiter'
import { addDays, localToday, textToday, workDateToDb } from '../../../services/tip-log/tip-dates'
import { saveEntry } from '../../../services/tip-log/tip-entry-service'
import {
  enrollTipLog,
  pauseTipLog,
  rotateTipLogToken,
} from '../../../services/tip-log/tip-log-service'
import { recordTipOptOut } from '../../../services/tip-log/tip-opt-out'
import { loadTipPage, type TipPageView } from '../../../services/tip-log/tip-page-view'
import { tipLogPublicRoute } from '../public'

const TIMEZONE = 'America/Chicago'
const app = new Hono().route('/public/tips', tipLogPublicRoute)

const AMOUNTS = { isDayOff: false, cashAmount: '45', cardAmount: '30.50', note: 'Rain' }

describe.skipIf(!databaseUrl)('personal tip page on Postgres', () => {
  let log: TipLog
  let other: TipLog
  let today: string

  const enroll = async (organizationId: string, name: string, phone: string) => {
    const client = await prisma.client.create({
      data: { name, phone, organizationId, clientType: 'INDIVIDUAL', email: 'lan@example.test' },
    })
    const result = await enrollTipLog({
      organizationId,
      clientId: client.id,
      timezone: TIMEZONE,
      workplaceName: `Salon of ${name}`,
      actor: { type: 'SYSTEM' },
    })
    if (result.status !== 'ENROLLED') throw new Error(result.status)
    return result.tipLog
  }
  const call = async (tipLog: TipLog, path = '', method = 'GET', body?: object) => {
    const answer = await app.request(`/public/tips/${tipLog.accessToken}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    return { status: answer.status, body: await answer.json() }
  }
  const workplaceOf = ({ id }: TipLog) =>
    prisma.tipWorkplace.findFirstOrThrow({ where: { tipLogId: id } })
  const view = async (now: Date, month?: string): Promise<TipPageView> => {
    const page = await loadTipPage(log, month, now)
    if (page.status !== 'OK') throw new Error(page.status)
    return page.view
  }

  beforeEach(async () => {
    __resetRateLimitMapForTests()
    const organization = await prisma.organization.create({
      data: { clerkOrgId: randomUUID(), name: 'Test firm' },
    })
    log = await enroll(organization.id, 'Lan Tran', '+17135550147')
    other = await enroll(organization.id, 'Minh Le', '+17135550148')
    today = textToday(new Date(), TIMEZONE)
  })

  afterAll(() => prisma.$disconnect())

  it('saves a day, shows it in all totals, and a repeated request changes nothing', async () => {
    const save = () => call(log, `/entries/${today}`, 'PUT', { ...AMOUNTS, expected: null })
    const { status, body } = await save()
    expect(status).toBe(200)
    const totals = { cash: '45.00', card: '30.50', total: '75.50' }
    expect(body.data).toMatchObject({
      entries: [{ date: today, cashAmount: '45.00', cardAmount: '30.50', total: '75.50' }],
      month: totals,
      year: totals,
    })
    expect((await save()).status).toBe(200)
    expect(await prisma.tipEntryRevision.count({ where: { tipLogId: log.id } })).toBe(1)
    expect(await prisma.tipEntry.findFirst({ where: { tipLogId: log.id } })).toMatchObject({
      source: 'PORTAL',
    })
  })

  it('does not overwrite what a text saved meanwhile', async () => {
    const { id: smsMessageId } = await prisma.tipSmsMessage.create({
      data: {
        organizationId: log.organizationId,
        tipLogId: log.id,
        direction: 'INBOUND',
        phone: log.phone,
        body: '45 30.50',
      },
    })
    await saveEntry({
      organizationId: log.organizationId,
      tipLogId: log.id,
      workDate: today,
      actor: { source: 'SMS', smsMessageId },
      mode: 'create',
      cash: '45',
      card: '30.50',
      note: 'Rain',
    })
    const stale = { ...AMOUNTS, cashAmount: '50', expected: null }
    const conflict = await call(log, `/entries/${today}`, 'PUT', stale)
    expect(conflict.status).toBe(409)
    const { current } = conflict.body.details
    expect(current).toEqual({
      cashAmount: '45.00',
      cardAmount: '30.50',
      isDayOff: false,
      note: 'Rain',
    })
    const agreed = await call(log, `/entries/${today}`, 'PUT', { ...stale, expected: current })
    expect(agreed.body.data.month.cash).toBe('50.00')
    expect((await call(log, `/entries/${today}`, 'DELETE', { expected: current })).status).toBe(409)
  })

  it('deletes a day, also when the request is repeated', async () => {
    const saved = await call(log, `/entries/${today}`, 'PUT', {
      isDayOff: true,
      note: 'Sick',
      expected: null,
    })
    expect(saved.body.data.entries).toMatchObject([{ isDayOff: true, note: 'Sick' }])
    const { cashAmount, cardAmount, isDayOff, note } = saved.body.data.entries[0]
    const expected = { cashAmount, cardAmount, isDayOff, note }
    for (let i = 0; i < 2; i++) {
      const { status, body } = await call(log, `/entries/${today}`, 'DELETE', { expected })
      expect(status).toBe(200)
      expect(body.data.entries).toEqual([])
    }
  })

  it('shows only tips and settings of its own log, no contact or client data', async () => {
    await call(other, `/entries/${today}`, 'PUT', { ...AMOUNTS, note: 'Secret', expected: null })
    const { body } = await call(log)
    expect(body.data.entries).toEqual([])
    const text = JSON.stringify(body)
    for (const hidden of [
      'Minh',
      'Secret',
      '7135550',
      'example.test',
      log.id,
      log.clientId,
      log.organizationId,
      log.accessToken,
    ]) {
      expect(text).not.toContain(hidden)
    }
  })

  it('cannot write to a salon of somebody else', async () => {
    const workplaceId = (await workplaceOf(other)).id
    const input = { ...AMOUNTS, workplaceId, expected: null }
    const { status, body } = await call(log, `/entries/${today}`, 'PUT', input)
    expect([status, body.error]).toEqual([400, 'WORKPLACE_NOT_FOUND'])
    expect(await prisma.tipEntry.count({ where: { tipLogId: { in: [log.id, other.id] } } })).toBe(0)
  })

  it('refuses replaced links and links of a closed office', async () => {
    const { organizationId } = log
    const target = { organizationId, tipLogId: log.id, actor: { type: 'SYSTEM' } as const }
    await rotateTipLogToken(target)
    expect((await call(log)).status).toBe(404)
    await prisma.organization.update({ where: { id: organizationId }, data: { isActive: false } })
    expect((await call(other)).status).toBe(404)
  })

  it('keeps working while the office has paused the texts', async () => {
    const { organizationId, id: tipLogId } = log
    await call(log, '/accept', 'POST')
    await pauseTipLog({ organizationId, tipLogId, actor: { type: 'SYSTEM' } })
    const { status, body } = await call(log, `/entries/${today}`, 'PUT', {
      ...AMOUNTS,
      expected: null,
    })
    expect(status).toBe(200)
    expect(body.data.reminders.state).toBe('PAUSED_BY_OFFICE')
  })

  it('follows consent, the reminder switch and STOP', async () => {
    const state = async () => (await call(log)).body.data.reminders.state
    expect(await state()).toBe('NOT_ACCEPTED')
    expect((await call(log, '/accept', 'POST')).body.data.reminders.state).toBe('ON')
    const off = await call(log, '/settings', 'PATCH', { reminderEnabled: false })
    expect(off.body.data.reminders.state).toBe('OFF')
    await recordTipOptOut(log)
    // Agreeing on the page does not undo a STOP
    expect((await call(log, '/accept', 'POST')).body.data.reminders.state).toBe('STOPPED')
    const late = await call(log, '/settings', 'PATCH', { reminderTime: '21:30' })
    expect([late.status, late.body.error]).toEqual([400, 'INVALID_REMINDER_TIME'])
  })

  it('shows a closed year but refuses changes', async () => {
    const year = Number(today.slice(0, 4))
    await prisma.tipYear.create({ data: { tipLogId: log.id, year, lockedAt: new Date() } })
    expect((await call(log)).body.data.lockedYears).toEqual([year])
    const input = { ...AMOUNTS, expected: null }
    expect((await call(log, `/entries/${today}`, 'PUT', input)).status).toBe(423)
  })

  describe('days and months', () => {
    const NOON = new Date('2027-06-15T17:00:00Z')
    const save = (workDate: string, extra: object = {}) =>
      saveEntry({
        organizationId: log.organizationId,
        tipLogId: log.id,
        workDate,
        actor: { source: 'PORTAL' },
        mode: 'create',
        cash: '10',
        card: '5',
        now: NOON,
        ...extra,
      })

    beforeEach(async () => {
      const createdAt = new Date('2027-06-10T15:00:00Z')
      log = await prisma.tipLog.update({ where: { id: log.id }, data: { createdAt } })
    })

    it('uses the date of the tech; until 4 AM the evening before is still today', async () => {
      const at = async (time: string) => {
        const { today: date, logDate, month } = await view(new Date(time))
        return [date, logDate, month.month]
      }
      // 1 AM and 5 AM on July 1 in Chicago
      expect(await at('2027-07-01T06:00:00Z')).toEqual(['2027-07-01', '2027-06-30', '2027-06'])
      expect(await at('2027-07-01T10:00:00Z')).toEqual(['2027-07-01', '2027-07-01', '2027-07'])
    })

    it('counts days as missing from enrollment up to yesterday', async () => {
      await save('2027-06-12')
      expect((await view(NOON)).month.missingDays).toEqual([
        '2027-06-10',
        '2027-06-11',
        '2027-06-13',
        '2027-06-14',
      ])
      await save('2027-06-08')
      expect((await view(NOON)).month.missingDays).toEqual([
        '2027-06-09',
        '2027-06-10',
        '2027-06-11',
        '2027-06-13',
        '2027-06-14',
      ])
      expect((await view(NOON, '2027-05')).month.missingDays).toEqual([])
    })

    it('shows another month together with the day to log now', async () => {
      await save('2027-05-31')
      await save('2027-06-15')
      await save('2026-12-31')
      const may = await view(NOON, '2027-05')
      expect(may.entries.map((entry) => entry.date)).toEqual(['2027-05-31', '2027-06-15'])
      expect(may.month.total).toBe('15.00')
      expect(may.year.total).toBe('30.00')
      expect(may.year.months.map((month) => month.total).filter((sum) => sum !== '0.00')).toEqual([
        '15.00',
        '15.00',
      ])
      const december = await view(NOON, '2026-12')
      expect([december.year.year, december.year.total]).toEqual([2026, '15.00'])
      expect(december.entries.map((entry) => entry.date)).toEqual(['2026-12-31', '2027-06-15'])
    })

    it.each(['2025-12', '2027-07'])('does not open %s', async (month) => {
      expect(await loadTipPage(log, month, NOON)).toEqual({ status: 'INVALID_MONTH' })
    })

    it('adds up salons and lists a former one last', async () => {
      const first = await workplaceOf(log)
      const second = await prisma.tipWorkplace.create({ data: { tipLogId: log.id } })
      await save('2027-06-14', { workplaceId: first.id })
      await save('2027-06-14', { workplaceId: second.id })
      await prisma.tipWorkplace.update({ where: { id: first.id }, data: { isActive: false } })
      const june = await view(NOON)
      expect(june.month.total).toBe('30.00')
      expect(june.workplaces.map(({ id, isActive }) => [id, isActive])).toEqual([
        [second.id, true],
        [first.id, false],
      ])
    })

    it('works with a full year of entries', async () => {
      const { id: workplaceId } = await workplaceOf(log)
      const dates = Array.from({ length: 166 }, (_, index) => addDays('2027-01-01', index))
      await prisma.tipEntry.createMany({
        data: dates.map((date) => ({
          organizationId: log.organizationId,
          tipLogId: log.id,
          workplaceId,
          workDate: workDateToDb(date),
          cashAmount: '0.10',
          cardAmount: '0.20',
          source: 'PORTAL' as const,
        })),
      })
      const page = await view(NOON)
      expect(page.year).toMatchObject({ cash: '16.60', card: '33.20', total: '49.80' })
      expect(page.month.missingDays).toEqual([])
      expect(localToday(NOON, TIMEZONE)).toBe(dates.at(-1))
    })
  })
})
