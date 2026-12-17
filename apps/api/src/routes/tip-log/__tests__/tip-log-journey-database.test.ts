/**
 * The whole way of a tech, through the same web addresses the real ones use: staff
 * screens, signed Twilio requests and the personal page. Only Twilio, Inngest and
 * the AI are replaced. Runs only with TIP_LOG_TEST_DATABASE_URL; how to set that up
 * is explained in services/tip-log/__tests__/tip-log-database.test.ts.
 */
import { createHmac, randomInt, randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import sharp from 'sharp'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as XLSX from 'xlsx'

const databaseUrl = process.env.TIP_LOG_TEST_DATABASE_URL

const mocks = vi.hoisted(() => ({
  sendSms: vi.fn(),
  sendEvent: vi.fn(),
  askAi: vi.fn(),
  files: new Map<string, Buffer>(),
}))

vi.mock('../../../lib/config', async (importOriginal) => {
  const { config } = await importOriginal<typeof configModule>()
  return {
    config: {
      ...config,
      portalUrl: 'https://portal.example.test',
      twilio: {
        ...config.twilio,
        accountSid: '',
        authToken: 'auth-token',
        phoneNumber: '+15550000000',
        webhookBaseUrl: '',
      },
    },
  }
})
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
vi.mock('../../../services/ai/gemini-client', () => ({ generateJsonContent: mocks.askAi }))
vi.mock('../../../services/storage', () => ({
  uploadFile: async (key: string, body: Buffer) => {
    mocks.files.set(key, body)
    return { key, url: `https://storage.example.test/${key}` }
  },
  deleteFile: async (key: string) => mocks.files.delete(key),
  fetchImageBuffer: async (key: string) => ({
    buffer: mocks.files.get(key),
    mimeType: 'image/png',
  }),
}))
vi.mock('../../../services/sms/twilio-client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sendSms: mocks.sendSms,
}))

import type * as configModule from '../../../lib/config'
import { prisma } from '../../../lib/db'
import { __resetRateLimitMapForTests } from '../../../middleware/rate-limiter'
import type { AuthUser } from '../../../services/auth'
import {
  addDays,
  localDateTime,
  textToday,
  workDateToDb,
} from '../../../services/tip-log/tip-dates'
import { sendReminders } from '../../../services/tip-log/tip-reminder-sending'
import { sendSignatureReminders } from '../../../services/tip-log/tip-signature-reminder'
import { readPdf } from '../../../services/tip-log/__tests__/pdf-text'
import { processOldestTipSms } from '../../../services/tip-log/tip-sms-processing'
import { twilioTipWebhookRoute } from '../../webhooks/twilio-tip'
import { tipLogPublicRoute } from '../public'
import { tipLogStaffRoute } from '../staff'

const ZONE = 'America/Chicago'
const PHONE = '+17135550147'
const HOUR_MS = 60 * 60 * 1000

let user: AuthUser
const app = new Hono<{ Variables: { user: AuthUser } }>()
app.use('/tip-logs/*', async (c, next) => {
  c.set('user', user)
  await next()
})
app.route('/tip-logs', tipLogStaffRoute)
app.route('/public/tips', tipLogPublicRoute)
app.route('/webhooks/twilio', twilioTipWebhookRoute)

const call = async (path: string, method = 'GET', body?: object) => {
  const answer = await app.request(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  return { status: answer.status, body: await answer.json() }
}

/** 8:30 PM of that day for the tech, summer or winter */
const eveningOf = (date: string) =>
  [1, 2]
    .map((hour) => new Date(Date.parse(`${addDays(date, 1)}T0${hour}:30:00Z`)))
    .find((instant) => localDateTime(instant, ZONE).hour === 20)!

describe.skipIf(!databaseUrl)('the way of a tech through the tip log', { timeout: 60_000 }, () => {
  let organizationId: string
  let tipPhoneNumber: string
  let today: string

  const createClient = (name: string, phone = PHONE) =>
    prisma.client.create({ data: { name, phone, organizationId, clientType: 'INDIVIDUAL' } })
  const sentTexts = () => mocks.sendSms.mock.calls.map(([options]) => options.body as string)

  /** Arrives as a request signed by Twilio, is handled by the job; returns the replies */
  const text = async (body: string, from = PHONE) => {
    const open = await prisma.tipSmsSession.findFirst({ where: { organizationId, phone: from } })
    if (open) {
      // Nobody answers a question in the same second
      const pending = open.pending as { askedAt: string }
      const askedAt = new Date(Date.parse(pending.askedAt) - 30_000).toISOString()
      await prisma.tipSmsSession.update({
        where: { id: open.id },
        data: { pending: { ...pending, askedAt } },
      })
    }
    const before = sentTexts().length
    const form: Record<string, string> = {
      MessageSid: `SM${randomUUID()}`,
      From: from,
      To: tipPhoneNumber,
      Body: body,
      NumMedia: '0',
    }
    const fields = Object.keys(form).sort()
    const path = '/webhooks/twilio/tip-sms'
    const signature = createHmac('sha1', 'auth-token')
      .update(`https://api.example.test${path}${fields.map((key) => key + form[key]).join('')}`)
      .digest('base64')
    const answer = await app.request(path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'x-forwarded-proto': 'https',
        'x-forwarded-host': 'api.example.test',
        'X-Twilio-Signature': signature,
      },
      body: new URLSearchParams(form).toString(),
    })
    expect(answer.status).toBe(200)
    const { messageId } = mocks.sendEvent.mock.lastCall![0].data as { messageId: string }
    // The database has its own clock, which does not follow the one of a test
    await prisma.tipSmsMessage.update({ where: { id: messageId }, data: { createdAt: new Date() } })
    while (await processOldestTipSms({ messageId, isLastAttempt: false })) {
      // Until nothing is waiting
    }
    return sentTexts().slice(before)
  }
  const linkIn = (body: string) => {
    const token = /https:\/\/portal\.example\.test\/tips\/(\S+)/.exec(body)?.[1]
    if (!token) throw new Error('No personal link in the text')
    return `/public/tips/${token}`
  }
  const amountsOn = async (date: string) => {
    const entry = await prisma.tipEntry.findFirst({
      where: { organizationId, workDate: workDateToDb(date) },
    })
    return entry && `${entry.cashAmount.toFixed(2)} ${entry.cardAmount.toFixed(2)}`
  }
  const list = async () => (await call('/tip-logs')).body

  beforeEach(async () => {
    vi.clearAllMocks()
    __resetRateLimitMapForTests()
    mocks.sendEvent.mockResolvedValue({ ids: [] })
    mocks.askAi.mockResolvedValue({ success: true, data: { intent: 'UNCLEAR' } })
    mocks.sendSms.mockImplementation(async () => ({
      success: true,
      sid: `SM${randomUUID()}`,
      status: 'queued',
    }))
    tipPhoneNumber = `+1${randomInt(2_000_000_000, 9_999_999_999)}`
    const organization = await prisma.organization.create({
      data: { clerkOrgId: randomUUID(), name: 'Ella Tax', state: 'TX', tipPhoneNumber },
    })
    organizationId = organization.id
    const staff = await prisma.staff.create({
      data: {
        clerkId: randomUUID(),
        email: `${randomUUID()}@example.test`,
        name: 'Hoa Le',
        role: 'ADMIN',
        organizationId,
      },
    })
    user = {
      id: staff.clerkId,
      staffId: staff.id,
      email: staff.email,
      name: staff.name,
      role: 'ADMIN',
      organizationId,
      clerkOrgId: organization.clerkOrgId,
      orgRole: 'org:admin',
    } as AuthUser
    today = textToday(new Date(), ZONE)
  })

  afterAll(() => prisma.$disconnect())

  it('set up by staff: agrees, logs, fixes, fills a missed day, is reminded, shares', async () => {
    const client = await createClient('Nguyễn Thị Lan')
    // With a tax case the office inbox would store a text of this phone
    const engagement = await prisma.taxEngagement.create({
      data: { clientId: client.id, taxYear: 2026 },
    })
    await prisma.taxCase.create({
      data: { clientId: client.id, engagementId: engagement.id, taxYear: 2026 },
    })
    const setUp = await call('/tip-logs', 'POST', {
      clientId: client.id,
      timezone: ZONE,
      workplaceName: 'Queen Nails',
      sendInvitation: true,
    })
    expect(setUp).toMatchObject({ status: 201, body: { data: { invitation: { status: 'SENT' } } } })
    const tipLogId = setUp.body.data.tipLog.id as string
    const [invitation] = sentTexts()
    expect(invitation).toContain('Ella Tax')
    const page = linkIn(invitation)
    expect((await list()).data[0]).toMatchObject({ status: 'INVITED', recentUse: null })

    // Agrees, as if set up three days ago
    expect(await text('YES')).toEqual([expect.stringContaining('Cam on ban')])
    await prisma.tipLog.update({
      where: { id: tipLogId },
      data: { createdAt: new Date(Date.now() - 72 * HOUR_MS) },
    })

    expect(await text('45 30')).toEqual([expect.stringContaining('tong $75.')])
    expect(await text('cam on chi nhieu lam nha')).toEqual([expect.stringContaining('Chua hieu')])
    expect(await text('20')).toEqual([expect.stringContaining('1 = tien mat, 2 = the')])
    expect(await text('1')).toEqual([expect.stringContaining('2 = cong them')])
    expect(await text('2')).toEqual([expect.stringContaining('tong $95.')])
    expect(await amountsOn(today)).toBe('65.00 30.00')

    // A mistake, corrected on the page that SUA leads to
    const [fixHint] = await text('SUA')
    expect(linkIn(fixHint)).toBe(page)
    const shown = { cashAmount: '65.00', cardAmount: '30.00', isDayOff: false, note: null }
    const fixed = await call(`${page}/entries/${today}`, 'PUT', {
      ...shown,
      cashAmount: '55.50',
      expected: shown,
    })
    expect(fixed.status).toBe(200)
    expect(await amountsOn(today)).toBe('55.50 30.00')

    // Yesterday was missed
    const yesterday = addDays(today, -1)
    const missed = `${page}?month=${yesterday.slice(0, 7)}`
    expect((await call(missed)).body.data.month.missingDays).toContain(yesterday)
    const filled = await call(`${page}/entries/${yesterday}`, 'PUT', {
      isDayOff: false,
      cashAmount: '40',
      cardAmount: '12.25',
      note: null,
      expected: null,
    })
    expect(filled.status).toBe(200)
    expect((await call(missed)).body.data.month.missingDays).not.toContain(yesterday)

    // No reminder on a day that is logged, exactly one on the next
    const remindOn = (date: string) => sendReminders([tipLogId], () => eveningOf(date))
    const before = sentTexts().length
    expect(await remindOn(today)).toMatchObject({ sent: 0 })
    expect(await remindOn(addDays(today, 1))).toMatchObject({ sent: 1 })
    expect(await remindOn(addDays(today, 1))).toMatchObject({ sent: 0 })
    expect(sentTexts().slice(before)).toEqual([expect.stringContaining('Hom nay duoc bao nhieu')])

    // The report for the salon
    const month = today.slice(0, 7)
    const reportNow = async () =>
      (await call(page)).body.data.reports.find((x: { period: string }) => x.period === month)
    const report = await reportNow()
    const { workplaceId, version } = report
    expect(report.status).toBe('NOT_SHARED')
    const pdf = await app.request(
      `${page}/reports/${month}/pdf?workplaceId=${workplaceId}&version=${version}`
    )
    expect([pdf.status, pdf.headers.get('content-type')]).toEqual([200, 'application/pdf'])
    const share = await call(`${page}/reports/${month}/shares`, 'POST', { workplaceId, version })
    expect(share.status).toBe(200)
    expect(await reportNow()).toMatchObject({ status: 'SHARED', total: report.total })

    // The office sees the same numbers, and how well it works
    const { data, recentUse } = await list()
    const own = (await call(page)).body.data
    expect(data[0]).toMatchObject({
      status: 'ACTIVE',
      lastEntryDate: today,
      month: { total: own.month.total },
      year: { total: own.year.total },
    })
    expect(recentUse).toEqual(data[0].recentUse)
    // YES, 45 30, 20, 1, 2 and SUA were understood
    expect(recentUse).toMatchObject({ loggedDays: 1, texts: 7, understoodTexts: 6 })
    const view = (await call(`/tip-logs/clients/${client.id}?month=${month}`)).body.data.tipLog
    expect(view.reports.find((x: { period: string }) => x.period === month).status).toBe('SHARED')

    // Nothing of this is in the inbox or in the action list of the office
    const ofClient = { taxCase: { clientId: client.id } }
    expect(await prisma.conversation.count({ where: ofClient })).toBe(0)
    expect(await prisma.action.count({ where: ofClient })).toBe(0)
  })

  it('by the QR code: a text TIP is enough, and STOP ends every text', async () => {
    const client = await createClient('Minh Tran')
    const [welcome] = await text('TIP')
    expect(welcome).toContain('45 30')
    const page = linkIn(welcome)
    expect((await call(page)).body.data.reminders.state).toBe('ON')
    const { tipLog } = (await call(`/tip-logs/clients/${client.id}`)).body.data
    expect(tipLog).toMatchObject({ displayName: 'Minh Tran', status: 'ACTIVE' })

    // A phone nobody knows gets no log and makes no client; staff are told
    const stranger = '+17135550188'
    const [refusal] = await text('TIP', stranger)
    expect(refusal).toContain('lien he van phong thue')
    expect(await prisma.client.count({ where: { organizationId } })).toBe(1)
    const signUps = (await call('/tip-logs/sign-ups')).body.data
    expect(signUps).toMatchObject([{ phone: stranger, clients: [] }])

    const tomorrow = addDays(today, 1)
    const remind = () => sendReminders([tipLog.id], () => eveningOf(tomorrow))
    // Twilio itself answers the plain word
    expect(await text('STOP')).toEqual([])
    expect(await remind()).toMatchObject({ sent: 0 })
    expect((await list()).data[0].status).toBe('STOPPED')
    expect((await call(page)).status).toBe(200)
    expect(await text('START')).toEqual([expect.stringContaining('Cam on ban')])
    expect(await remind()).toMatchObject({ sent: 1 })
  })

  it('at the end of the year: a text, a signature, files, and signing again after a change', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-12-30T18:00:00Z') })
    try {
      const client = await createClient('Nguyễn Thị Lan')
      const page = linkIn((await text('TIP'))[0])
      expect(await text('45 30')).toEqual([expect.stringContaining('tong $75.')])
      const { tipLog } = (await call(`/tip-logs/clients/${client.id}`)).body.data

      // 10:00 on January 5 for the tech
      const fifth = new Date('2028-01-05T16:00:00Z')
      vi.setSystemTime(fifth)
      const remindToSign = () => sendSignatureReminders([tipLog.id], () => fifth)
      const before = sentTexts().length
      expect(await remindToSign()).toMatchObject({ sent: 1 })
      expect(await remindToSign()).toMatchObject({ sent: 0 })
      const [reminder] = sentTexts().slice(before)
      expect(reminder).toContain('2027 chua ky')
      // In place of the question of that evening
      expect(
        await sendReminders([tipLog.id], () => new Date('2028-01-06T02:30:00Z'))
      ).toMatchObject({ sent: 0 })
      expect(linkIn(reminder)).toBe(`${page}#y`)

      const line = '<path d="M10 90 L300 20 L500 100" stroke="black" stroke-width="5"/>'
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200">${line}</svg>`
      const png = (await sharp(Buffer.from(svg)).png().toBuffer()).toString('base64')
      const sign = async () => {
        const { version } = (await call(`${page}/years/2027`)).body.data
        const answer = await call(`${page}/years/2027/signature`, 'POST', {
          version,
          signedName: 'Nguyễn Thị Lan',
          signaturePngDataUrl: `data:image/png;base64,${png}`,
          isConfirmed: true,
          hasStoppedWorking: false,
        })
        return answer.status === 200 && answer.body.data.signatures[0]
      }
      expect(await sign()).toMatchObject({ year: 2027, signedOn: '2028-01-05' })

      const ofStaff = async (format: string) => {
        const answer = await app.request(`/tip-logs/${tipLog.id}/years/2027/${format}`)
        return Buffer.from(await answer.arrayBuffer())
      }
      const summary = async () => XLSX.read(await ofStaff('xlsx')).Sheets['Tổng kết']
      expect([(await summary()).D18.v, (await summary()).B23.v]).toEqual([75, 'Nguyễn Thị Lan'])
      expect((await readPdf(await ofStaff('pdf'))).text).toContain('Signed on Jan 5, 2028')

      // A forgotten day by text: the totals change, so the signature no longer counts
      expect(await text('12/31 20 5')).toEqual([expect.stringContaining('tong $25.')])
      const { signatures } = (await call(page)).body.data
      expect(signatures[0]).toMatchObject({ year: 2027, signedName: null, isOutdated: true })
      expect((await summary()).B23).toBeUndefined()
      expect((await summary()).D18.v).toBe(100)
      const view = (await call(`/tip-logs/clients/${client.id}?month=2027-12`)).body.data.tipLog
      expect(view.yearRecord).toMatchObject({
        current: null,
        former: [{ signedName: 'Nguyễn Thị Lan', clearedSource: 'SMS' }],
      })
      expect(await sign()).toMatchObject({ signedOn: '2028-01-05', isOutdated: false })
      expect((await summary()).B23.v).toBe('Nguyễn Thị Lan')
    } finally {
      vi.useRealTimers()
    }
  })
})
