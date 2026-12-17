/**
 * Tip logs for staff on a real Postgres: who sees what, enrollment, corrections,
 * salons, closed years, the list and its totals. Runs only with
 * TIP_LOG_TEST_DATABASE_URL; how to set that up is explained in
 * services/tip-log/__tests__/tip-log-database.test.ts.
 */
import { randomInt, randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const databaseUrl = process.env.TIP_LOG_TEST_DATABASE_URL
const { sendSms, queries } = vi.hoisted(() => ({ sendSms: vi.fn(), queries: { count: 0 } }))

vi.mock('../../../lib/db', async () => {
  const url = process.env.TIP_LOG_TEST_DATABASE_URL
  if (!url) return { prisma: {} }
  if (!['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
    throw new Error('TIP_LOG_TEST_DATABASE_URL must point at this computer')
  }
  const { PrismaClient } = await import('@ella/db')
  const prisma = new PrismaClient({
    datasourceUrl: url,
    transactionOptions: { maxWait: 15_000 },
    log: [{ emit: 'event', level: 'query' }],
  })
  prisma.$on('query', ({ query }) => {
    if (/^\s*SELECT/.test(query)) queries.count += 1
  })
  return { prisma }
})
vi.mock('../../../services/sms/twilio-client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sendSms,
}))

import type { TipLog } from '@ella/db'
import { prisma } from '../../../lib/db'
import type { AuthUser } from '../../../services/auth'
import { addDays, textToday, workDateToDb } from '../../../services/tip-log/tip-dates'
import { saveEntry } from '../../../services/tip-log/tip-entry-service'
import { acceptTipLog, enrollTipLog } from '../../../services/tip-log/tip-log-service'
import { recordTipOptOut } from '../../../services/tip-log/tip-opt-out'
import { loadTipPage } from '../../../services/tip-log/tip-page-view'
import { loadTipList } from '../../../services/tip-log/tip-staff-list'
import { tipLogStaffRoute } from '../staff'

const TIMEZONE = 'America/Chicago'

let user: AuthUser
const app = new Hono<{ Variables: { user: AuthUser } }>()
app.use('*', async (c, next) => {
  c.set('user', user)
  await next()
})
app.route('/tip-logs', tipLogStaffRoute)

const call = async (path: string, method = 'GET', body?: object) => {
  const answer = await app.request(`/tip-logs${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  // Refused roles get plain text here; the real app turns that into JSON
  const isJson = answer.headers.get('content-type')?.includes('json')
  return { status: answer.status, body: isJson ? await answer.json() : await answer.text() }
}

describe.skipIf(!databaseUrl)('tip logs for staff on Postgres', () => {
  let organizationId: string
  let admin: AuthUser
  let manager: AuthUser
  let staff: AuthUser
  let clientId: string
  let log: TipLog
  let workplaceId: string
  let today: string

  const createOrganization = (name = 'Ella Tax') =>
    prisma.organization.create({
      data: {
        clerkOrgId: randomUUID(),
        name,
        state: 'CA',
        tipPhoneNumber: `+1${randomInt(2_000_000_000, 9_999_999_999)}`,
      },
    })
  const createStaff = async (orgId: string, role: 'ADMIN' | 'MANAGER' | 'STAFF') => {
    const row = await prisma.staff.create({
      data: {
        clerkId: randomUUID(),
        email: `${randomUUID()}@example.test`,
        name: `${role} Nguyen`,
        role,
        organizationId: orgId,
      },
    })
    return {
      id: row.clerkId,
      staffId: row.id,
      email: row.email,
      name: row.name,
      role,
      organizationId: orgId,
      clerkOrgId: 'clerk',
      orgRole: role === 'ADMIN' ? 'org:admin' : 'org:member',
    } as AuthUser
  }
  const createClient = async (orgId: string, name: string, phone: string, managedBy?: AuthUser) => {
    const client = await prisma.client.create({
      data: { name, phone, organizationId: orgId, clientType: 'INDIVIDUAL' },
    })
    if (managedBy) {
      await prisma.clientManager.create({
        data: { clientId: client.id, staffId: managedBy.staffId!, organizationId: orgId },
      })
    }
    return client
  }
  const enroll = async (orgId: string, client: string) => {
    const result = await enrollTipLog({
      organizationId: orgId,
      clientId: client,
      timezone: TIMEZONE,
      workplaceName: 'Queen Nails',
      actor: { type: 'SYSTEM' },
    })
    if (result.status !== 'ENROLLED') throw new Error(result.status)
    return result.tipLog
  }
  const logTips = (
    tipLog: TipLog,
    workDate: string,
    cash: string,
    card: string,
    note: string | null = null
  ) =>
    saveEntry({
      organizationId: tipLog.organizationId,
      tipLogId: tipLog.id,
      workDate,
      actor: { source: 'PORTAL' },
      mode: 'create',
      cash,
      card,
      note,
    })
  const accept = () =>
    acceptTipLog({
      organizationId,
      tipLogId: log.id,
      actor: { type: 'TECH' },
      source: 'SMS',
      phone: log.phone,
    })
  const reload = () => prisma.tipLog.findUniqueOrThrow({ where: { id: log.id } })
  const day = (extra: object = {}) => ({
    workplaceId,
    expected: null,
    isDayOff: false,
    cashAmount: '45',
    cardAmount: '30.50',
    note: null,
    reason: 'She called us',
    ...extra,
  })

  beforeEach(async () => {
    sendSms.mockReset()
    sendSms.mockImplementation(async () => ({
      success: true,
      sid: `SM${randomUUID()}`,
      status: 'queued',
    }))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    organizationId = (await createOrganization()).id
    admin = await createStaff(organizationId, 'ADMIN')
    manager = await createStaff(organizationId, 'MANAGER')
    staff = await createStaff(organizationId, 'STAFF')
    clientId = (await createClient(organizationId, 'Lân Trần', '+17135550147', staff)).id
    log = await enroll(organizationId, clientId)
    workplaceId = (await prisma.tipWorkplace.findFirstOrThrow({ where: { tipLogId: log.id } })).id
    today = textToday(new Date(), TIMEZONE)
    user = staff
  })
  afterEach(() => vi.restoreAllMocks())
  afterAll(() => prisma.$disconnect())

  describe('who sees what', () => {
    /** Every endpoint about one log */
    const requests = (about: { logId: string; clientId: string; workplaceId: string }) => {
      const { logId, workplaceId: salon } = about
      const year = today.slice(0, 4)
      return [
        [`/clients/${about.clientId}`, 'GET'],
        ['', 'POST', { clientId: about.clientId, timezone: TIMEZONE, sendInvitation: true }],
        [`/${logId}`, 'PATCH', { displayName: 'Hacked' }],
        [`/${logId}/pause`, 'POST'],
        [`/${logId}/resume`, 'POST'],
        [`/${logId}/replace-link`, 'POST'],
        [`/${logId}/invite`, 'POST'],
        [`/${logId}/entries/${today}`, 'PUT', day({ workplaceId: salon })],
        [
          `/${logId}/entries/${today}`,
          'DELETE',
          { workplaceId: salon, expected: null, reason: 'x' },
        ],
        [`/${logId}/history?month=${today.slice(0, 7)}`, 'GET'],
        [`/${logId}/workplaces`, 'POST', { name: 'Hacked' }],
        [`/${logId}/workplaces/${salon}`, 'PATCH', { name: 'Hacked' }],
        [`/${logId}/years/${year}/lock`, 'PUT'],
        [`/${logId}/years/${year}/lock`, 'DELETE'],
      ] as [string, string, object?][]
    }
    const state = (tipLogId: string) =>
      prisma.tipLog.findUniqueOrThrow({
        where: { id: tipLogId },
        include: {
          workplaces: true,
          entries: true,
          revisions: true,
          smsMessages: true,
          years: true,
        },
      })

    it('answers 404 on every endpoint for another organization and changes nothing', async () => {
      const other = await createOrganization('Other firm')
      const client = await createClient(other.id, 'Minh Le', '+17135550148')
      const otherLog = await enroll(other.id, client.id)
      await logTips(otherLog, today, '1', '2')
      const before = await state(otherLog.id)
      const about = {
        logId: otherLog.id,
        clientId: client.id,
        workplaceId: before.workplaces[0].id,
      }
      user = admin
      for (const [path, method, body] of requests(about)) {
        const { status } = await call(path, method, body)
        expect([method, path, status]).toEqual([method, path, 404])
      }
      expect(await state(otherLog.id)).toEqual(before)
      expect(sendSms).not.toHaveBeenCalled()
      expect((await call('')).body.data.map((row: { id: string }) => row.id)).toEqual([log.id])
    })

    it('answers the same for a client that is not assigned to the staff member', async () => {
      const client = await createClient(organizationId, 'Minh Le', '+17135550148')
      const otherLog = await enroll(organizationId, client.id)
      const before = await state(otherLog.id)
      const about = {
        logId: otherLog.id,
        clientId: client.id,
        workplaceId: before.workplaces[0].id,
      }
      for (const [path, method, body] of requests(about)) {
        const { status } = await call(path, method, body)
        const isUnlock = method === 'DELETE' && path.endsWith('/lock')
        expect([method, path, status]).toEqual([method, path, isUnlock ? 403 : 404])
      }
      expect(await state(otherLog.id)).toEqual(before)

      const ids = async () => (await call('')).body.data.map((row: { id: string }) => row.id).sort()
      expect(await ids()).toEqual([log.id])
      user = manager
      expect(await ids()).toEqual([log.id, otherLog.id].sort())
    })

    it('does not accept the salon of another log', async () => {
      const client = await createClient(organizationId, 'Minh Le', '+17135550148', staff)
      const otherLog = await enroll(organizationId, client.id)
      const foreign = await prisma.tipWorkplace.findFirstOrThrow({
        where: { tipLogId: otherLog.id },
      })
      const answers = await Promise.all([
        call(`/${log.id}/entries/${today}`, 'PUT', day({ workplaceId: foreign.id })),
        call(`/${log.id}/entries/${today}`, 'DELETE', {
          workplaceId: foreign.id,
          expected: null,
          reason: 'x',
        }),
        call(`/${log.id}/workplaces/${foreign.id}`, 'PATCH', { name: 'Hacked' }),
      ])
      expect(answers.map(({ status }) => status)).toEqual([404, 404, 404])
      expect(await prisma.tipWorkplace.findUnique({ where: { id: foreign.id } })).toEqual(foreign)
      expect(await prisma.tipEntry.count({ where: { tipLogId: otherLog.id } })).toBe(0)
    })

    it('shows the full phone to administrators only, everywhere', async () => {
      await prisma.tipSmsMessage.create({
        data: {
          organizationId,
          direction: 'INBOUND',
          phone: '+17135559999',
          body: 'TIP',
          result: { outcome: 'JOIN_NEEDS_REVIEW' },
        },
      })
      const everything = async () =>
        JSON.stringify(
          await Promise.all([
            call(''),
            call('/sign-ups'),
            call(`/clients/${clientId}`),
            call(`/${log.id}`, 'PATCH', { language: 'VI' }),
          ])
        )
      user = manager
      const masked = await everything()
      expect(masked).not.toMatch(/7135550147|7135559999/)
      expect(masked).toContain('*** *** 0147')
      user = admin
      const full = await everything()
      expect(full).toContain('+17135550147')
      expect(full).toContain('+17135559999')
    })
  })

  describe('enrollment', () => {
    it('suggests the settings, enrolls once and texts the invitation once', async () => {
      const client = await createClient(organizationId, 'Hoa Pham', '+17135550150', staff)
      expect((await call(`/clients/${client.id}`)).body.data).toEqual({
        tipLog: null,
        setup: {
          displayName: 'Hoa Pham',
          phone: '*** *** 0150',
          language: 'VI',
          timezone: 'America/Los_Angeles',
          canSendTexts: true,
          isIdentified: true,
        },
      })

      const input = {
        clientId: client.id,
        timezone: 'America/Chicago',
        reminderTime: '21:00',
        workplaceName: 'Diamond Nails',
        sendInvitation: true,
      }
      const first = await call('', 'POST', input)
      expect(first.status).toBe(201)
      expect(first.body.data).toMatchObject({
        isNew: true,
        invitation: { status: 'SENT' },
        tipLog: {
          status: 'INVITED',
          timezone: 'America/Chicago',
          reminders: { state: 'NOT_ACCEPTED', time: '21:00' },
          workplaces: [{ name: 'Diamond Nails', isActive: true }],
          invitation: { status: 'SENT' },
        },
      })
      const second = await call('', 'POST', { ...input, reminderTime: '09:00' })
      expect(second.status).toBe(200)
      expect(second.body.data).toMatchObject({
        isNew: false,
        invitation: null,
        tipLog: { reminders: { time: '21:00' } },
      })
      expect(await prisma.tipLog.count({ where: { clientId: client.id } })).toBe(1)
      expect(sendSms).toHaveBeenCalledTimes(1)
      const text = sendSms.mock.calls[0][0]
      expect(text.to).toBe('+17135550150')
      expect(text.body).toContain('Ella Tax')
      expect(text.body).toContain(first.body.data.tipLog.link)
      expect(text.body).toContain('STOP')
    })

    it('keeps the log when the invitation cannot be sent', async () => {
      sendSms.mockResolvedValue({ success: false, error: 'TWILIO_ERROR_30006' })
      const client = await createClient(organizationId, 'Hoa Pham', '+17135550150', staff)
      const { status, body } = await call('', 'POST', {
        clientId: client.id,
        timezone: TIMEZONE,
        sendInvitation: true,
      })
      expect(status).toBe(201)
      expect(body.data).toMatchObject({
        invitation: { status: 'FAILED' },
        tipLog: { invitation: { status: 'FAILED', retryAt: null } },
      })
    })

    it('refuses companies and callers nobody has identified', async () => {
      const company = await prisma.client.create({
        data: { name: 'Salon LLC', phone: '+17135550160', organizationId, clientType: 'BUSINESS' },
      })
      const caller = await prisma.client.create({
        data: {
          name: 'New Caller',
          source: 'INCOMING_CALL',
          phone: '+17135550161',
          organizationId,
          clientType: 'INDIVIDUAL',
        },
      })
      user = admin
      const input = { timezone: TIMEZONE, sendInvitation: false }
      expect((await call(`/clients/${company.id}`)).status).toBe(404)
      expect((await call('', 'POST', { ...input, clientId: company.id })).status).toBe(404)
      expect((await call(`/clients/${caller.id}`)).body.data.setup.isIdentified).toBe(false)
      expect(await call('', 'POST', { ...input, clientId: caller.id })).toMatchObject({
        status: 400,
        body: { error: 'CLIENT_NOT_IDENTIFIED' },
      })
      expect(await prisma.tipLog.count({ where: { organizationId } })).toBe(1)
    })
  })

  describe('settings', () => {
    it('starts over with a new phone, without the number in the activity log', async () => {
      await accept()
      const { body } = await call(`/${log.id}`, 'PATCH', { phone: '(713) 555-0199' })
      const after = await reload()
      expect(after).toMatchObject({ phone: '+17135550199', status: 'INVITED', consentAt: null })
      expect(after.accessToken).not.toBe(log.accessToken)
      expect(body.data).toMatchObject({
        phone: '*** *** 0199',
        status: 'INVITED',
        isClientPhoneDifferent: true,
        invitation: null,
      })
      const timeline = await prisma.activityLog.findMany({ where: { organizationId } })
      expect(timeline.map(({ action }) => action)).toContain('tip_log.phone_changed')
      expect(JSON.stringify(timeline)).not.toContain('5550199')
    })

    it('takes over the phone of the client record without showing it', async () => {
      await prisma.client.update({ where: { id: clientId }, data: { phone: '+17135550188' } })
      const before = await call(`/clients/${clientId}`)
      expect(before.body.data.tipLog.isClientPhoneDifferent).toBe(true)
      const { body } = await call(`/${log.id}`, 'PATCH', { useClientPhone: true })
      expect(body.data).toMatchObject({ phone: '*** *** 0188', isClientPhoneDifferent: false })
      expect((await reload()).phone).toBe('+17135550188')
    })

    it.each([
      [{ phone: '*** *** 0147' }, 'INVALID_PHONE'],
      [{ phone: '+17135550199', useClientPhone: true }, 'VALIDATION_ERROR'],
      [{ timezone: 'Mars/Base' }, 'INVALID_TIMEZONE'],
      [{ reminderTime: '23:00' }, 'INVALID_REMINDER_TIME'],
      [{ displayName: ' ' }, 'INVALID_NAME'],
      [{ reminderEnabled: true }, 'VALIDATION_ERROR'],
      [{ consentAt: '2027-01-01' }, 'VALIDATION_ERROR'],
    ])('refuses %j', async (settings, error) => {
      expect(await call(`/${log.id}`, 'PATCH', settings)).toMatchObject({
        status: 400,
        body: { error },
      })
      expect(await reload()).toEqual(log)
    })

    it('pauses, resumes and replaces the link', async () => {
      expect((await call(`/${log.id}/pause`, 'POST')).body.data).toMatchObject({
        status: 'PAUSED',
        isPaused: true,
      })
      expect(await call(`/${log.id}/invite`, 'POST')).toMatchObject({
        status: 409,
        body: { error: 'PAUSED' },
      })
      expect((await call(`/${log.id}/resume`, 'POST')).body.data.status).toBe('INVITED')
      const { body } = await call(`/${log.id}/replace-link`, 'POST')
      const { accessToken } = await reload()
      expect(accessToken).not.toBe(log.accessToken)
      expect(body.data.link.endsWith(`/tips/${accessToken}`)).toBe(true)
    })
  })

  describe('the invitation', () => {
    const invite = () => call(`/${log.id}/invite`, 'POST')

    it('goes out once a day for the same link, and again for a new one', async () => {
      const answers = await Promise.all([invite(), invite(), invite()])
      expect(answers.map(({ status }) => status).sort()).toEqual([200, 409, 409])
      expect(sendSms).toHaveBeenCalledTimes(1)
      await call(`/${log.id}/replace-link`, 'POST')
      expect((await invite()).status).toBe(200)
      expect(sendSms).toHaveBeenCalledTimes(2)
    })

    it('reaches a phone twice a day at most until the tech agrees, whatever the link', async () => {
      const replaceLink = () => call(`/${log.id}/replace-link`, 'POST')
      expect((await invite()).status).toBe(200)
      await replaceLink()
      expect((await invite()).status).toBe(200)
      await replaceLink()
      expect(await invite()).toMatchObject({
        status: 409,
        body: { error: 'TOO_MANY_INVITATIONS' },
      })
      // Changing the number forth and back is no way around it either
      await call(`/${log.id}`, 'PATCH', { phone: '+17135550177' })
      expect((await invite()).status).toBe(200)
      await call(`/${log.id}`, 'PATCH', { phone: log.phone })
      expect((await invite()).status).toBe(409)
      expect(sendSms).toHaveBeenCalledTimes(3)

      await accept()
      expect((await invite()).status).toBe(200)
    })

    it('may be repeated at once when it failed, and after a day', async () => {
      sendSms.mockResolvedValueOnce({ success: false, error: 'TWILIO_ERROR_30006' })
      expect(await invite()).toMatchObject({ status: 502, body: { error: 'TEXT_NOT_SENT' } })
      expect((await invite()).status).toBe(200)
      expect((await invite()).status).toBe(409)
      await prisma.tipSmsMessage.updateMany({
        where: { tipLogId: log.id },
        data: { createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) },
      })
      expect((await invite()).status).toBe(200)
    })

    it('never goes to a phone that said STOP, nor without a tip number', async () => {
      await recordTipOptOut({ organizationId, phone: log.phone })
      expect(await invite()).toMatchObject({ status: 409, body: { error: 'OPTED_OUT' } })
      await prisma.organization.update({
        where: { id: organizationId },
        data: { tipPhoneNumber: null },
      })
      expect(await invite()).toMatchObject({ status: 409, body: { error: 'NO_TIP_NUMBER' } })
      expect(sendSms).not.toHaveBeenCalled()
      expect(await prisma.tipSmsMessage.count({ where: { tipLogId: log.id } })).toBe(0)
    })

    it('still shows that the office paused a phone that then said STOP', async () => {
      await call(`/${log.id}/pause`, 'POST')
      await recordTipOptOut({ organizationId, phone: log.phone })
      const { body } = await call(`/clients/${log.clientId}`)
      expect(body.data.tipLog).toMatchObject({ status: 'STOPPED', isPaused: true })
      expect((await call(`/${log.id}/resume`, 'POST')).body.data).toMatchObject({
        status: 'STOPPED',
        isPaused: false,
      })
    })

    it('does not ask for the consent again', async () => {
      await accept()
      expect((await invite()).status).toBe(200)
      expect(sendSms.mock.calls[0][0].body).not.toContain('YES')
      expect(sendSms.mock.calls[0][0].body).toContain(log.accessToken)
    })
  })

  describe('corrections', () => {
    it('are shown as made by staff, with the reason', async () => {
      await logTips(log, today, '40', '30.50', 'Rain')
      const shown = { cashAmount: '40.00', cardAmount: '30.50', isDayOff: false, note: 'Rain' }
      const { status, body } = await call(
        `/${log.id}/entries/${today}`,
        'PUT',
        day({ expected: shown, note: 'Rain' })
      )
      expect(status).toBe(200)
      expect(body.data).toMatchObject({
        entries: [{ date: today, cashAmount: '45.00', source: 'STAFF', isLate: false }],
        month: { cash: '45.00', card: '30.50', total: '75.50' },
        year: { total: '75.50' },
      })
      const history = await call(`/${log.id}/history?month=${today.slice(0, 7)}`)
      expect(history.body.data).toMatchObject({
        hasMore: false,
        items: [
          {
            date: today,
            before: shown,
            after: { cashAmount: '45.00' },
            source: 'STAFF',
            staffName: 'STAFF Nguyen',
            reason: 'She called us',
          },
          { before: null, after: shown, source: 'PORTAL', staffName: null, reason: null },
        ],
      })
    })

    it('need a reason and what was on screen', async () => {
      await logTips(log, today, '40', '30')
      const path = `/${log.id}/entries/${today}`
      expect(await call(path, 'PUT', day({ reason: '  ' }))).toMatchObject({
        status: 400,
        body: { error: 'INVALID_REASON' },
      })
      expect(await call(path, 'PUT', day({ reason: undefined }))).toMatchObject({ status: 400 })
      expect(await call(path, 'PUT', day())).toMatchObject({
        status: 409,
        body: { error: 'TIP_DAY_CHANGED', details: { current: { cashAmount: '40.00' } } },
      })
      const entry = await prisma.tipEntry.findFirstOrThrow({ where: { tipLogId: log.id } })
      expect(entry.cashAmount.toFixed(2)).toBe('40.00')
    })

    it('can mark a day off and delete a day, which stays in the history', async () => {
      const path = `/${log.id}/entries/${today}`
      const off = await call(path, 'PUT', {
        workplaceId,
        expected: null,
        isDayOff: true,
        note: null,
        reason: 'Closed',
      })
      expect(off.body.data.entries[0]).toMatchObject({ isDayOff: true, total: '0.00' })
      const removed = await call(path, 'DELETE', {
        workplaceId,
        expected: { cashAmount: '0.00', cardAmount: '0.00', isDayOff: true, note: null },
        reason: 'Wrong day',
      })
      expect(removed.body.data.entries).toEqual([])
      const history = await call(`/${log.id}/history?month=${today.slice(0, 7)}`)
      expect(history.body.data.items[0]).toMatchObject({ after: null, reason: 'Wrong day' })
    })

    it('marks days that were written down late', async () => {
      const dates = [addDays(today, -2), addDays(today, -3)]
      const late: boolean[] = []
      for (const date of dates) {
        await logTips(log, date, '1', '1')
        const { body } = await call(`/clients/${clientId}?month=${date.slice(0, 7)}`)
        const { entries } = body.data.tipLog
        late.push(entries.find((entry: { date: string }) => entry.date === date).isLate)
      }
      expect(late).toEqual([false, true])
    })
  })

  describe('salons', () => {
    it('are added, renamed and closed, but never the last one', async () => {
      const added = await call(`/${log.id}/workplaces`, 'POST', { name: ' Diamond Nails ' })
      expect(added.body.data.workplaces).toMatchObject([
        { name: 'Queen Nails' },
        { name: 'Diamond Nails' },
      ])
      expect(await call(`/${log.id}/workplaces`, 'POST', { name: 'diamond nails' })).toMatchObject({
        status: 400,
        body: { error: 'DUPLICATE_NAME' },
      })
      const path = `/${log.id}/workplaces/${workplaceId}`
      const closed = await call(path, 'PATCH', { isActive: false })
      expect(closed.body.data.workplaces).toMatchObject([
        { name: 'Diamond Nails', isActive: true },
        { name: 'Queen Nails', isActive: false },
      ])
      const other = added.body.data.workplaces[1].id
      const last = await call(`/${log.id}/workplaces/${other}`, 'PATCH', { isActive: false })
      expect(last).toMatchObject({ status: 400, body: { error: 'LAST_WORKPLACE' } })
      const defaults = await prisma.tipWorkplace.findMany({
        where: { tipLogId: log.id, isDefault: true },
      })
      expect(defaults.map(({ id }) => id)).toEqual([other])
      expect((await call(path, 'PATCH', { isActive: true, name: 'Queen' })).status).toBe(200)
    })

    it('cannot both be closed at the same time', async () => {
      const added = await call(`/${log.id}/workplaces`, 'POST', { name: 'Diamond Nails' })
      const ids = added.body.data.workplaces.map(({ id }: { id: string }) => id)
      const answers = await Promise.all(
        ids.map((id: string) => call(`/${log.id}/workplaces/${id}`, 'PATCH', { isActive: false }))
      )
      expect(answers.map(({ status }) => status).sort()).toEqual([200, 400])
      const active = { tipLogId: log.id, isActive: true }
      expect(await prisma.tipWorkplace.count({ where: active })).toBe(1)
    })
  })

  describe('closing a year', () => {
    it('stops changes by everybody; only managers can open it again', async () => {
      const year = Number(today.slice(0, 4))
      const path = `/${log.id}/years/${year}/lock`
      const locked = await call(path, 'PUT')
      expect(locked.body.data.lockedYears).toEqual([year])
      const first = await prisma.tipYear.findFirstOrThrow({ where: { tipLogId: log.id } })
      expect(first.lockedById).toBe(staff.staffId)
      await call(path, 'PUT')
      expect(await prisma.tipYear.findFirst({ where: { tipLogId: log.id } })).toEqual(first)

      const refused = { status: 'REJECTED', code: 'YEAR_LOCKED' }
      expect(await logTips(log, today, '1', '1')).toEqual(refused)
      expect((await call(`/${log.id}/entries/${today}`, 'PUT', day())).status).toBe(423)

      expect((await call(path, 'DELETE')).status).toBe(403)
      user = manager
      expect((await call(path, 'DELETE')).body.data.lockedYears).toEqual([])
      expect((await call(`/${log.id}/entries/${today}`, 'PUT', day())).status).toBe(200)
      for (const wrong of [year + 1, year - 2, 'abc']) {
        expect((await call(`/${log.id}/years/${wrong}/lock`, 'PUT')).status).toBe(400)
      }
    })
  })

  describe('the list', () => {
    const NOW = new Date('2027-06-16T02:00:00Z') // June 15, 9 PM in Chicago
    const list = (extra: object = {}) =>
      loadTipList({
        organizationId,
        clientScope: {},
        canViewFullPhone: true,
        page: 1,
        limit: 50,
        now: NOW,
        ...extra,
      })
    /** A log set up long ago, with one entry of $10 + $5.25 on each given date */
    const createLog = async (name: string, dates: string[], data: object = {}) => {
      const phone = `+1713${randomInt(2_000_000, 9_000_000)}`
      const client = await createClient(organizationId, name, phone)
      const { id } = await enroll(organizationId, client.id)
      const tipLog = await prisma.tipLog.update({
        where: { id },
        data: { createdAt: new Date('2027-05-01T15:00:00Z'), ...data },
      })
      const salon = await prisma.tipWorkplace.findFirstOrThrow({ where: { tipLogId: id } })
      await prisma.tipEntry.createMany({
        data: dates.map((date) => ({
          organizationId,
          tipLogId: id,
          workplaceId: salon.id,
          workDate: workDateToDb(date),
          cashAmount: '10',
          cardAmount: '5.25',
          source: 'SMS' as const,
        })),
      })
      return tipLog
    }
    const consent = { status: 'ACTIVE', consentAt: new Date('2027-05-02T15:00:00Z') }

    beforeEach(() => prisma.tipLog.delete({ where: { id: log.id } }))

    it('shows the status of each log, and filters by it', async () => {
      await createLog('A active', ['2027-06-09'], consent)
      await createLog('B quiet', ['2027-06-08'], consent)
      await createLog('C never logged', [], consent)
      await createLog('D invited', [])
      await createLog('E only on the page', ['2027-06-15'])
      await createLog('F paused', ['2027-06-15'], { ...consent, status: 'PAUSED' })
      await createLog('G stopped', ['2027-06-15'], { ...consent, optedOutAt: NOW })
      const all = await list()
      expect(all.rows.map(({ status }) => status)).toEqual([
        'ACTIVE',
        'QUIET',
        'QUIET',
        'INVITED',
        'ACTIVE',
        'PAUSED',
        'STOPPED',
      ])
      expect(all.rows[4].reminders).toBe('NOT_ACCEPTED')
      expect(all.counts).toEqual({ ACTIVE: 2, QUIET: 2, INVITED: 1, PAUSED: 1, STOPPED: 1 })
      const quiet = await list({ status: 'QUIET', limit: 1, page: 2 })
      expect(quiet).toMatchObject({ total: 2, counts: all.counts })
      expect(quiet.rows.map(({ displayName }) => displayName)).toEqual(['C never logged'])
    })

    it('has the same numbers as the page of the tech, to the cent', async () => {
      const dates = ['2026-12-31', '2027-01-01', '2027-05-31', '2027-06-01', '2027-06-14']
      const hawaii = await createLog('A', dates, { timezone: 'Pacific/Honolulu' })
      const chicago = await createLog('B', [...dates, '2027-06-15'])
      // Still June 30 in Hawaii, already July 1 in Chicago
      const edge = new Date('2027-07-01T09:30:00Z')
      for (const now of [NOW, edge]) {
        const { rows } = await list({ now })
        for (const [index, tipLog] of [hawaii, chicago].entries()) {
          const page = await loadTipPage(tipLog, undefined, now)
          if (page.status !== 'OK') throw new Error(page.status)
          const { month, year } = page.view
          expect(rows[index].month).toEqual({ ...month, missingDays: month.missingDays.length })
          expect(rows[index].year).toEqual({
            year: year.year,
            cash: year.cash,
            card: year.card,
            total: year.total,
          })
        }
      }
      const months = (await list({ now: edge })).rows.map(({ month }) => month.month)
      expect(months).toEqual(['2027-06', '2027-07'])
    })

    it('finds names without accents, and only phone digits the viewer can see', async () => {
      const client = await createClient(organizationId, 'Đặng Thị Lan', '+17135550123')
      await enroll(organizationId, client.id)
      await createLog('Minh', [])
      const names = async (search: string, canViewFullPhone = true) =>
        (await list({ search, canViewFullPhone })).rows.map(({ displayName }) => displayName)
      for (const search of ['dang lan', 'Thị', 'LAN', '555-0123', '  lan ']) {
        expect(await names(search)).toEqual(['Đặng Thị Lan'])
      }
      expect(await names('555-0123', false)).toEqual([])
      expect(await names('0123', false)).toEqual(['Đặng Thị Lan'])
      expect(await names('nobody')).toEqual([])
    })

    describe('measures how it works out in the last 14 days', () => {
      const DAY_MS = 24 * 60 * 60 * 1000
      const texts = (phone: string, outcomes: (string | null)[], extra: object = {}) =>
        prisma.tipSmsMessage.createMany({
          data: outcomes.map((outcome) => ({
            organizationId,
            direction: 'INBOUND' as const,
            phone,
            body: 'x',
            createdAt: NOW,
            ...(outcome ? { result: { outcome } } : {}),
            ...extra,
          })),
        })

      it('in days logged out of days expected, up to yesterday', async () => {
        // NOW is June 15 for these techs, so the 14 days are June 1 to 14
        const long = await createLog('A long', ['2027-05-31', '2027-06-01', '2027-06-14'], consent)
        await prisma.tipEntry.create({
          data: {
            organizationId,
            tipLogId: long.id,
            workplaceId: (
              await prisma.tipWorkplace.create({ data: { tipLogId: long.id, name: 'Second' } })
            ).id,
            workDate: workDateToDb('2027-06-14'),
            isDayOff: true,
            source: 'PORTAL',
          },
        })
        await createLog('B new', ['2027-06-13', '2027-06-15'], {
          ...consent,
          // Set up in May, but agreed only then
          consentAt: new Date('2027-06-12T15:00:00Z'),
        })
        await createLog('C since today', [], { ...consent, consentAt: NOW })
        await createLog('D invited', [])
        await createLog('E stopped before starting', [], { optedOutAt: NOW })
        await createLog('F never agreed', ['2027-06-11', '2027-06-12', '2027-06-14'])
        const { rows, recentUse } = await list()
        const none = { texts: 0, understoodTexts: 0 }
        expect(rows.map((row) => row.recentUse)).toEqual([
          { loggedDays: 2, expectedDays: 14, ...none },
          { loggedDays: 1, expectedDays: 3, ...none },
          { loggedDays: 0, expectedDays: 0, ...none },
          null,
          null,
          { loggedDays: 3, expectedDays: 4, ...none },
        ])
        expect(recentUse).toEqual({ loggedDays: 6, expectedDays: 21, ...none })
        // Whatever status or page is shown, like the counts
        expect((await list({ status: 'INVITED', limit: 1 })).recentUse).toEqual(recentUse)
        expect((await list({ search: 'B new' })).recentUse).toEqual(rows[1].recentUse)
      })

      it('in texts understood the first time', async () => {
        const couple = { ...consent, phone: '+17135550301' }
        const lan = await createLog('A Lan', ['2027-06-14'], couple)
        await createLog('B Minh', ['2027-06-14'], couple)
        const an = await createLog('C An', ['2027-06-14'], consent)
        await texts(lan.phone, [
          'SAVED',
          'ASKED_KIND',
          'TOTAL',
          'ASKED_AGAIN',
          'UNCLEAR_FUTURE_DATE',
          'ASKED_CONFIRM',
          'REFUSED',
        ])
        await texts(lan.phone, ['SAVED'], { tipLogId: lan.id })
        // Nothing to read, not handled yet, or not the fault of the text
        const ignored = ['REACTION', 'PHOTO', 'UNKNOWN_PHONE', 'JOIN_NEEDS_REVIEW', 'FAILED', null]
        await texts(lan.phone, ignored)
        await texts(an.phone, ['SAVED'], {
          createdAt: new Date(NOW.getTime() - 14 * DAY_MS + 60_000),
        })
        await texts(an.phone, ['UNCLEAR_NOT_UNDERSTOOD'], {
          createdAt: new Date(NOW.getTime() - 14 * DAY_MS - 1),
        })
        await texts('+17135550399', ['UNCLEAR_NOT_UNDERSTOOD'])
        // The same phone at another office
        await texts(lan.phone, ['SAVED'], {
          organizationId: (await createOrganization()).id,
        })
        const { rows, recentUse } = await list()
        expect(rows.map((row) => [row.recentUse?.understoodTexts, row.recentUse?.texts])).toEqual([
          [5, 8],
          [4, 7],
          [1, 1],
        ])
        // Nobody knows whose the other 7 were, but they are counted once
        expect(recentUse).toMatchObject({ understoodTexts: 6, texts: 9 })
        expect((await list({ search: 'B Minh' })).rows[0].recentUse).toEqual(rows[1].recentUse)

        // With an own number Lan keeps the text that is surely hers
        await prisma.tipLog.update({ where: { id: lan.id }, data: { phone: '+17135550302' } })
        const moved = await list()
        expect(moved.rows[0].recentUse).toMatchObject({ understoodTexts: 1, texts: 1 })
        expect(moved.rows[1].recentUse).toEqual(rows[1].recentUse)
        expect(moved.recentUse).toEqual(recentUse)
      })

      it('only for the clients the viewer may see', async () => {
        await createLog('A', ['2027-06-14'], consent)
        const own = await createLog('B', [], consent)
        await texts(own.phone, ['SAVED'])
        // Somebody else on the same phone, whom this viewer may not see
        const other = await createLog('C', [], { ...consent, phone: own.phone })
        await texts(own.phone, ['SAVED', 'TOTAL'], { tipLogId: other.id })
        const { recentUse } = await list({ clientScope: { id: own.clientId } })
        expect(recentUse).toEqual({ loggedDays: 0, expectedDays: 14, texts: 1, understoodTexts: 1 })
        const nobody = { loggedDays: 0, expectedDays: 0, texts: 0, understoodTexts: 0 }
        expect((await list({ search: 'nobody' })).recentUse).toEqual(nobody)
      })
    })

    it('needs the same few queries for 1 log and for 500', async () => {
      await createLog('First', ['2027-06-01'])
      // Prisma reports queries a little later, also those of the setup before
      const allReported = async () => {
        let before: number
        do {
          before = queries.count
          await new Promise((done) => setTimeout(done, 750))
        } while (queries.count !== before)
      }
      const count = async () => {
        await allReported()
        queries.count = 0
        const { total } = await list()
        await allReported()
        return { queries: queries.count, total }
      }
      const one = await count()
      const techs = Array.from({ length: 500 }, (_, index) => ({
        id: randomUUID(),
        name: `Tech ${String(index).padStart(3, '0')}`,
        phone: `+1832${2_000_000 + index}`,
      }))
      await prisma.client.createMany({
        data: techs.map((tech) => ({ ...tech, organizationId, clientType: 'INDIVIDUAL' })),
      })
      await prisma.tipLog.createMany({
        data: techs.map(({ id, name, phone }) => ({
          organizationId,
          clientId: id,
          phone,
          displayName: name,
          timezone: TIMEZONE,
          ...consent,
          status: 'ACTIVE' as const,
          accessToken: randomUUID(),
        })),
      })
      const many = await count()
      expect([one.total, many.total]).toEqual([1, 501])
      expect(many.queries).toBe(one.queries)
      expect(one.queries).toBe(8)
    })
  })

  describe('sign-ups that need staff', () => {
    const request = (phone: string, createdAt = new Date(), outcome = 'JOIN_NEEDS_REVIEW') =>
      prisma.tipSmsMessage.create({
        data: {
          organizationId,
          direction: 'INBOUND',
          phone,
          body: 'TIP',
          result: { outcome },
          createdAt,
        },
      })

    it('are listed once per phone with the clients they may belong to', async () => {
      user = admin
      const earlier = new Date(Date.now() - 60_000)
      await request('+17135550201', earlier)
      const latest = await request('+17135550201')
      await request('+17135550202', earlier)
      await request('+17135550203', earlier, 'JOINED')
      await request(log.phone, earlier)
      await request('+17135550204', earlier)
      await recordTipOptOut({ organizationId, phone: '+17135550204' })
      const an = await createClient(organizationId, 'An', '+17135550202')
      const binh = await createClient(organizationId, 'Binh', '7135550202')
      const { body } = await call('/sign-ups')
      expect(body.data).toHaveLength(2)
      expect(body.data).toMatchObject([
        { id: latest.id, phone: '+17135550201', clients: [] },
        {
          phone: '+17135550202',
          clients: [an, binh].map(({ id, name }) => ({
            id,
            name,
            hasTipLog: false,
            isIdentified: true,
          })),
        },
      ])
      await enroll(organizationId, an.id)
      expect((await call('/sign-ups')).body.data).toHaveLength(1)
    })

    it('point at the record of an unknown caller, which needs a name first', async () => {
      user = admin
      await request('+17135550201')
      const { id } = await createClient(organizationId, 'New Caller', '+17135550201')
      await prisma.client.update({ where: { id }, data: { source: 'INCOMING_CALL' } })
      expect((await call('/sign-ups')).body.data[0].clients).toEqual([
        { id, name: 'New Caller', hasTipLog: false, isIdentified: false },
      ])
    })

    it('are only for those who see all clients', async () => {
      await request('+17135550201')
      expect((await call('/sign-ups')).status).toBe(403)
      user = manager
      expect((await call('/sign-ups')).body.data).toHaveLength(1)
    })
  })

  it('opens older years for reading', async () => {
    const thisYear = Number(today.slice(0, 4))
    const old = `${thisYear - 3}-05-04`
    const month = old.slice(0, 7)
    await prisma.tipEntry.create({
      data: {
        organizationId,
        tipLogId: log.id,
        workplaceId,
        workDate: workDateToDb(old),
        cashAmount: '12',
        source: 'SMS',
      },
    })
    const { body } = await call(`/clients/${clientId}?month=${month}`)
    expect(body.data.tipLog).toMatchObject({
      firstMonth: month,
      month: { month, cash: '12.00' },
      editableFrom: `${thisYear - 1}-01-01`,
      lastEntryDate: old,
    })
    // The page of the tech still ends with last year
    expect(await loadTipPage(log, month)).toEqual({ status: 'INVALID_MONTH' })
  })
})
