/**
 * Reports for salons on a real Postgres: their numbers, who can get them, and what is
 * remembered about sharing. Runs only with TIP_LOG_TEST_DATABASE_URL; how to set that
 * up is explained in services/tip-log/__tests__/tip-log-database.test.ts.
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
  // West of UTC, where a date that goes in as a moment becomes the day before
  const datasourceUrl = `${url}?options=${encodeURIComponent('-c TimeZone=America/Los_Angeles')}`
  return { prisma: new PrismaClient({ datasourceUrl, transactionOptions: { maxWait: 15_000 } }) }
})

import { formatMoney } from '@ella/shared/tip-log'
import type { TipLog } from '@ella/db'
import { prisma } from '../../../lib/db'
import { __resetRateLimitMapForTests } from '../../../middleware/rate-limiter'
import { textToday, workDateToDb } from '../../../services/tip-log/tip-dates'
import { enrollTipLog } from '../../../services/tip-log/tip-log-service'
import { loadTipPage, type TipPageReport } from '../../../services/tip-log/tip-page-view'
import {
  makeTipReportFile,
  recordTipReportShare,
} from '../../../services/tip-log/tip-salon-report-service'
import { readPdf } from '../../../services/tip-log/__tests__/pdf-text'
import { tipLogPublicRoute } from '../public'

const TIMEZONE = 'America/Chicago'
/** Noon on February 10, 2027 in Chicago */
const NOW = new Date('2027-02-10T18:00:00Z')
const app = new Hono().route('/public/tips', tipLogPublicRoute)

describe.skipIf(!databaseUrl)('salon reports on Postgres', () => {
  let log: TipLog
  let queen: string
  let other: TipLog

  const enroll = async (organizationId: string, name: string, workplaceName?: string) => {
    const client = await prisma.client.create({
      data: { name, phone: '+17135550147', organizationId },
    })
    const result = await enrollTipLog({
      organizationId,
      clientId: client.id,
      timezone: TIMEZONE,
      workplaceName,
      actor: { type: 'SYSTEM' },
    })
    if (result.status !== 'ENROLLED') throw new Error(result.status)
    return result.tipLog
  }
  const salonOf = async ({ id }: TipLog) =>
    (await prisma.tipWorkplace.findFirstOrThrow({ where: { tipLogId: id } })).id
  const tips = (
    tipLog: TipLog,
    workplaceId: string,
    date: string,
    cashAmount: string,
    cardAmount = '0',
    extra: object = {}
  ) => {
    const workDate = workDateToDb(date)
    const values = { cashAmount, cardAmount, ...extra }
    return prisma.tipEntry.upsert({
      where: { workplaceId_workDate: { workplaceId, workDate } },
      create: {
        ...values,
        organizationId: tipLog.organizationId,
        tipLogId: tipLog.id,
        workplaceId,
        workDate,
        source: 'PORTAL',
      },
      update: values,
    })
  }
  const reportsOf = async (tipLog: TipLog, now = NOW): Promise<TipPageReport[]> => {
    const page = await loadTipPage(tipLog, undefined, now)
    if (page.status !== 'OK') throw new Error(page.status)
    return page.view.reports
  }
  const reportOf = async (workplaceId: string, period: string) => {
    const reports = await reportsOf(log)
    return reports.find((x) => x.workplaceId === workplaceId && x.period === period)!
  }
  const share = ({ workplaceId, period, version }: TipPageReport, now = NOW) =>
    recordTipReportShare(log, { workplaceId, period, version }, now)
  const call = (tipLog: TipLog, path: string, method = 'GET', body?: object) =>
    app.request(`/public/tips/${tipLog.accessToken}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })

  beforeEach(async () => {
    __resetRateLimitMapForTests()
    const { id } = await prisma.organization.create({
      data: { clerkOrgId: randomUUID(), name: 'Test firm' },
    })
    log = await enroll(id, 'Nguyễn Thị Lan', 'Queen Nails')
    queen = await salonOf(log)
    other = await enroll(id, 'Minh Le', 'Other Nails')
  })

  afterAll(() => prisma.$disconnect())

  it('say the same to the cent in the PDF and on the page, for one salon only', async () => {
    const { id: star } = await prisma.tipWorkplace.create({
      data: { tipLogId: log.id, name: 'Star Nails' },
    })
    await tips(log, queen, '2025-12-31', '3')
    await tips(log, queen, '2026-12-31', '999.99')
    await tips(log, queen, '2027-01-01', '0.10', '0.20', { note: 'Secret' })
    await tips(log, queen, '2027-01-31', '1234.57', '0.05')
    await tips(log, queen, '2027-02-01', '7.77')
    await tips(log, star, '2027-01-15', '500', '40')
    await tips(other, await salonOf(other), '2027-01-15', '61')

    expect((await reportsOf(log)).map((x) => [x.workplaceId, x.period, x.total])).toEqual([
      [queen, '2027-02', '7.77'],
      [queen, '2027-01', '1234.92'],
      [star, '2027-01', '540.00'],
      [queen, '2026-12', '999.99'],
      [queen, '2026', '999.99'],
    ])
    const january = await reportOf(queen, '2027-01')
    expect(january).toMatchObject({
      cash: '1234.67',
      card: '0.25',
      yearToDate: { total: '1234.92' },
    })
    const file = await makeTipReportFile(log, january, NOW)
    if (file.status !== 'OK') throw new Error(file.status)
    expect(file.fileName).toBe('tip-report-2027-01-nguyen-thi-lan.pdf')
    const { text, pages } = await readPdf(file.pdf)
    expect(pages).toBe(1)
    for (const shown of [january.cash, january.card, january.total, january.yearToDate.total]) {
      expect(text).toContain(formatMoney(shown))
    }
    expect(text).toContain('Nguyễn Thị Lan')
    expect(text).toContain('Queen Nails')
    const hidden = ['Star', '540', 'Other', 'Minh', 'Secret', '7135550147', '713', log.id]
    for (const word of hidden) expect(text).not.toContain(word)
  })

  it('are only for the tech of the link and only for their own salons', async () => {
    const today = textToday(new Date(), TIMEZONE)
    const period = today.slice(0, 7)
    await tips(log, queen, today, '45', '30')
    const pdf = (tipLog: TipLog, workplaceId: string) =>
      call(tipLog, `/reports/${period}/pdf?workplaceId=${workplaceId}`)

    const own = await pdf(log, queen)
    expect(own.status).toBe(200)
    expect(own.headers.get('content-type')).toBe('application/pdf')
    expect(own.headers.get('content-disposition')).toBe(
      `attachment; filename="tip-report-${period}-nguyen-thi-lan.pdf"`
    )
    expect(own.headers.get('cache-control')).toBe('no-store')
    expect((await readPdf(new Uint8Array(await own.arrayBuffer()))).text).toContain('$75.00')

    const [{ version }] = await reportsOf(log, new Date())
    const refused = [
      await pdf(other, queen),
      await pdf(log, await salonOf(other)),
      await call(log, `/reports/2001-01/pdf?workplaceId=${queen}`),
      await call(log, `/reports/x/pdf?workplaceId=${queen}`),
      await call(other, `/reports/${period}/shares`, 'POST', { workplaceId: queen, version }),
    ]
    for (const answer of refused) {
      expect(answer.status).toBe(400)
      expect(await answer.json()).toMatchObject({ error: 'TIP_REPORT_NOT_FOUND' })
    }
    expect(await prisma.tipSalonReport.count({ where: { workplaceId: queen } })).toBe(0)

    const shared = await call(log, `/reports/${period}/shares`, 'POST', {
      workplaceId: queen,
      version,
    })
    expect((await shared.json()).data.reports[0]).toMatchObject({ period, status: 'SHARED' })
  })

  it('remember each time a report was opened to share, and when it needs another', async () => {
    await tips(log, queen, '2027-01-05', '45', '30')
    const status = async () => {
      const { status, sharedOn } = await reportOf(queen, '2027-01')
      return [status, sharedOn]
    }
    expect(await status()).toEqual(['NOT_SHARED', null])
    const before = await reportOf(queen, '2027-01')
    expect(await share(before)).toEqual({ status: 'RECORDED' })
    expect(await status()).toEqual(['SHARED', '2027-02-10'])

    // A day off and a note change nothing that the salon was told
    await tips(log, queen, '2027-01-06', '0', '0', { isDayOff: true })
    await tips(log, queen, '2027-01-05', '45', '30', { note: 'Rain' })
    expect((await status())[0]).toBe('SHARED')

    // The total stays the same, but another day
    await tips(log, queen, '2027-01-05', '40', '30')
    await tips(log, queen, '2027-01-07', '5')
    expect(await status()).toEqual(['CHANGED', '2027-02-10'])
    expect(await share(before)).toEqual({ status: 'CHANGED' })
    expect(await makeTipReportFile(log, before, NOW)).toEqual({ status: 'CHANGED' })
    expect(await share(await reportOf(queen, '2027-01'))).toEqual({ status: 'RECORDED' })
    expect((await status())[0]).toBe('SHARED')

    const rows = await prisma.tipSalonReport.findMany({ where: { tipLogId: log.id } })
    expect(rows).toHaveLength(2)
    expect(new Set(rows.map(({ entriesHash }) => entriesHash)).size).toBe(2)
    for (const row of rows) {
      expect(row).toMatchObject({ period: 'MONTH', year: 2027, month: 1, workplaceId: queen })
      expect([row.cashAmount.toFixed(2), row.cardAmount.toFixed(2)]).toEqual(['45.00', '30.00'])
    }
    await prisma.tipEntry.deleteMany({ where: { tipLogId: log.id } })
    expect((await status())[0]).toBe('CHANGED')
  })

  it('refuse a version whose name or year to date changed', async () => {
    await tips(log, queen, '2027-01-05', '45')
    await tips(log, queen, '2027-02-05', '5')
    const february = await reportOf(queen, '2027-02')
    await tips(log, queen, '2027-01-05', '50')
    expect(await share(february)).toEqual({ status: 'CHANGED' })
    const now = await reportOf(queen, '2027-02')
    await prisma.tipWorkplace.update({ where: { id: queen }, data: { name: 'King Nails' } })
    expect(await share(now)).toEqual({ status: 'CHANGED' })
    expect(await share(await reportOf(queen, '2027-02'))).toEqual({ status: 'RECORDED' })
  })

  it('of a whole year cover its months', async () => {
    await tips(log, queen, '2026-03-05', '45')
    await tips(log, queen, '2026-12-05', '5')
    expect(await share(await reportOf(queen, '2026'))).toEqual({ status: 'RECORDED' })
    const reports = await reportsOf(log)
    expect(reports.map(({ period, status }) => [period, status])).toEqual([
      ['2026-12', 'SHARED'],
      ['2026', 'SHARED'],
      ['2026-03', 'SHARED'],
    ])
    expect(await prisma.tipSalonReport.findFirst({ where: { tipLogId: log.id } })).toMatchObject({
      period: 'YEAR',
      year: 2026,
      month: null,
    })
  })

  it('need a salon name, which the tech can give once but not change', async () => {
    const unnamed = await enroll(log.organizationId, 'Hoa')
    const salon = await salonOf(unnamed)
    const today = textToday(new Date(), TIMEZONE)
    await tips(unnamed, salon, today, '45')
    const pdf = () => call(unnamed, `/reports/${today.slice(0, 7)}/pdf?workplaceId=${salon}`)
    const name = (value: string, tipLog = unnamed) =>
      call(tipLog, `/workplaces/${salon}/name`, 'PUT', { name: value })

    const missing = await pdf()
    expect([missing.status, (await missing.json()).error]).toEqual([400, 'SALON_NAME_MISSING'])
    expect((await name('Stolen', other)).status).toBe(400)
    expect((await name('   ')).status).toBe(400)
    expect((await (await name('  Lucky Nails ')).json()).data.workplaces).toMatchObject([
      { id: salon, name: 'Lucky Nails' },
    ])
    expect((await pdf()).status).toBe(200)
    expect((await name('Another')).status).toBe(200)
    expect(await prisma.tipWorkplace.findUnique({ where: { id: salon } })).toMatchObject({
      name: 'Lucky Nails',
    })
  })
})
