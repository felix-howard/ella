/**
 * Access to the tip logs of staff, without a database: no endpoint may do anything
 * before the log was found inside the organization and clients of the viewer.
 */
import { Hono } from 'hono'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  findTipLog: vi.fn(),
  findClient: vi.fn(),
  service: vi.fn(),
}))

vi.mock('../../../lib/db', () => ({
  prisma: {
    tipLog: { findFirst: mocks.findTipLog },
    client: { findFirst: mocks.findClient, count: mocks.service },
  },
}))
vi.mock('../../../services/tip-log/tip-entry-service', () => ({
  saveEntry: mocks.service,
  markDayOff: mocks.service,
  deleteEntry: mocks.service,
}))
vi.mock('../../../services/tip-log/tip-log-service', () => ({
  enrollTipLog: mocks.service,
  pauseTipLog: mocks.service,
  resumeTipLog: mocks.service,
  rotateTipLogToken: mocks.service,
  updateTipLogSettings: mocks.service,
}))
vi.mock('../../../services/tip-log/tip-invitation', () => ({ sendTipInvitation: mocks.service }))
vi.mock('../../../services/tip-log/tip-salon-report-service', () => ({
  makeTipReportFile: mocks.service,
}))
vi.mock('../../../services/tip-log/tip-sign-up', () => ({ canHaveTipLog: {} }))
vi.mock('../../../services/tip-log/tip-sign-up-requests', () => ({
  loadTipSignUpRequests: mocks.service,
}))
vi.mock('../../../services/tip-log/tip-staff-list', () => ({ loadTipList: mocks.service }))
vi.mock('../../../services/tip-log/tip-staff-view', () => ({
  loadTipStaffView: mocks.service,
  loadTipHistory: mocks.service,
}))
vi.mock('../../../services/tip-log/tip-workplace-service', () => ({
  addTipWorkplace: mocks.service,
  updateTipWorkplace: mocks.service,
}))
vi.mock('../../../services/tip-log/tip-year-lock', () => ({ setTipYearLock: mocks.service }))

import { errorHandler } from '../../../middleware/error-handler'
import { tipLogStaffRoute } from '../staff'

const DAY = { workplaceId: 'salon_1', expected: null, reason: 'Called us' }
const AMOUNTS = { ...DAY, isDayOff: false, cashAmount: '45', cardAmount: '30', note: null }
const ABOUT_ONE_LOG: [string, string, object?][] = [
  ['PATCH', '/log_1', { displayName: 'Lan' }],
  ['POST', '/log_1/pause'],
  ['POST', '/log_1/resume'],
  ['POST', '/log_1/replace-link'],
  ['POST', '/log_1/invite'],
  ['PUT', '/log_1/entries/2027-01-05', AMOUNTS],
  ['DELETE', '/log_1/entries/2027-01-05', DAY],
  ['GET', '/log_1/history?month=2027-01'],
  ['GET', '/log_1/reports/2027-01/pdf?workplaceId=salon_1'],
  ['POST', '/log_1/workplaces', { name: 'Queen Nails' }],
  ['PATCH', '/log_1/workplaces/salon_1', { name: 'Queen Nails' }],
  ['PUT', '/log_1/years/2027/lock'],
  ['DELETE', '/log_1/years/2027/lock'],
  ['GET', '/log_1/years/2027/xlsx'],
  ['GET', '/log_1/years/2027/pdf'],
]
const ABOUT_ONE_CLIENT: [string, string, object?][] = [
  ['GET', '/clients/client_1'],
  ['POST', '', { clientId: 'client_1', timezone: 'America/Chicago', sendInvitation: true }],
]

let user: object
const app = new Hono<{ Variables: { user: object } }>()
app.onError(errorHandler)
app.use('*', async (c, next) => {
  c.set('user', user)
  await next()
})
app.route('/tip-logs', tipLogStaffRoute)
const call = (method: string, path: string, body?: object) =>
  app.request(`/tip-logs${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
const member = (role: 'ADMIN' | 'MANAGER' | 'STAFF', extra: object = {}) => ({
  id: 'clerk_1',
  organizationId: 'org_1',
  clerkOrgId: 'clerk_org_1',
  staffId: 'staff_1',
  role,
  orgRole: role === 'ADMIN' ? 'org:admin' : 'org:member',
  ...extra,
})

describe('access to tip logs', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.findTipLog.mockResolvedValue(null)
    mocks.findClient.mockResolvedValue(null)
    user = member('MANAGER')
  })

  it('covers every endpoint here', () => {
    const tested = [...ABOUT_ONE_LOG, ...ABOUT_ONE_CLIENT].map(([method, path]) =>
      `${method} /tip-logs${path}`
        .replace(/\?.*/, '')
        .replace('log_1', ':tipLogId')
        .replace('client_1', ':clientId')
        .replace('salon_1', ':workplaceId')
        .replace('2027-01-05', ':date')
        .replace('2027-01', ':period')
        .replace('/2027/', '/:year/')
    )
    const all = app.routes
      .filter(({ method }) => method !== 'ALL')
      .map(({ method, path }) => `${method} ${path}`)
    expect([...new Set(all)].sort()).toEqual(
      [...tested, 'GET /tip-logs', 'GET /tip-logs/sign-ups'].sort()
    )
  })

  it.each([...ABOUT_ONE_LOG, ...ABOUT_ONE_CLIENT])(
    '%s %s finds nothing outside the organization',
    async (method, path, body) => {
      const response = await call(method, path, body)
      expect(response.status).toBe(404)
      expect(await response.json()).toMatchObject({ error: 'NOT_FOUND' })
      expect(mocks.service).not.toHaveBeenCalled()
      const [{ where }] = [...mocks.findTipLog.mock.calls, ...mocks.findClient.mock.calls][0]
      expect(where.organizationId).toBe('org_1')
    }
  )

  it.each([...ABOUT_ONE_LOG, ...ABOUT_ONE_CLIENT])(
    '%s %s looks only at assigned clients for staff',
    async (method, path, body) => {
      user = member('STAFF')
      const isUnlock = method === 'DELETE' && path.endsWith('/lock')
      expect((await call(method, path, body)).status).toBe(isUnlock ? 403 : 404)
      expect(mocks.service).not.toHaveBeenCalled()
      if (isUnlock) return
      const [{ where }] = [...mocks.findTipLog.mock.calls, ...mocks.findClient.mock.calls][0]
      expect(where.organizationId).toBe('org_1')
      expect(JSON.stringify(where)).toContain('staff_1')
    }
  )

  it('needs an organization and a staff record', async () => {
    for (const extra of [{ organizationId: null }, { staffId: null }]) {
      user = member('ADMIN', extra)
      for (const [method, path, body] of [
        ...ABOUT_ONE_LOG,
        ...ABOUT_ONE_CLIENT,
        ['GET', ''] as [string, string, object?],
        ['GET', '/sign-ups'] as [string, string, object?],
      ]) {
        expect((await call(method, path, body)).status).toBe(403)
      }
    }
    expect(mocks.findTipLog).not.toHaveBeenCalled()
    expect(mocks.service).not.toHaveBeenCalled()
  })

  it('shows sign-up requests to those who see all clients', async () => {
    mocks.service.mockResolvedValue([])
    expect((await call('GET', '/sign-ups')).status).toBe(200)
    user = member('STAFF')
    expect((await call('GET', '/sign-ups')).status).toBe(403)
    expect(mocks.service).toHaveBeenCalledTimes(1)
  })

  it('limits the list to the clients of the viewer', async () => {
    mocks.service.mockResolvedValue({ rows: [], total: 0, counts: {} })
    user = member('STAFF')
    const response = await call('GET', '?limit=10&page=2&status=QUIET&search=lan')
    expect(response.headers.get('cache-control')).toBe('no-store')
    const [input] = mocks.service.mock.calls[0]
    expect(input).toMatchObject({
      organizationId: 'org_1',
      canViewFullPhone: false,
      page: 2,
      limit: 10,
      status: 'QUIET',
      search: 'lan',
    })
    expect(JSON.stringify(input.clientScope)).toContain('staff_1')
    for (const wrong of ['?limit=1000', '?page=0', '?status=GONE']) {
      expect((await call('GET', wrong)).status).toBe(400)
    }
  })

  it('gives out the report of the log that was found, with the numbers of now', async () => {
    const log = { id: 'log_1', clientId: 'client_1' }
    mocks.findTipLog.mockResolvedValue(log)
    const path = '/log_1/reports/2027-01/pdf?workplaceId=salon_1'
    mocks.service.mockResolvedValue({
      status: 'OK',
      pdf: Buffer.from('%PDF'),
      fileName: 'tip-report-2027-01-lan.pdf',
    })
    const response = await call('GET', path)
    expect(await response.text()).toBe('%PDF')
    expect(response.headers.get('content-type')).toBe('application/pdf')
    expect(response.headers.get('content-disposition')).toContain('tip-report-2027-01-lan.pdf')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(mocks.service).toHaveBeenCalledWith(log, { period: '2027-01', workplaceId: 'salon_1' })

    mocks.service.mockResolvedValue({ status: 'SALON_NAME_MISSING' })
    const refused = await call('GET', path)
    expect([refused.status, (await refused.json()).error]).toEqual([400, 'SALON_NAME_MISSING'])
    expect((await call('GET', '/log_1/reports/2027-01/pdf')).status).toBe(400)
  })

  it('refuses fields staff may not set', async () => {
    mocks.findTipLog.mockResolvedValue({ id: 'log_1', clientId: 'client_1' })
    for (const [method, path, body] of [
      ['PATCH', '/log_1', { accessToken: 'x' }],
      ['PATCH', '/log_1', { reminderEnabled: true }],
      ['PUT', '/log_1/entries/2027-01-05', { ...AMOUNTS, source: 'SMS' }],
      ['PUT', '/log_1/entries/2027-01-05', { ...AMOUNTS, reason: undefined }],
      ['PUT', '/log_1/entries/2027-01-05', { ...AMOUNTS, workplaceId: undefined }],
      ['DELETE', '/log_1/entries/2027-01-05', { ...DAY, expected: undefined }],
    ] as [string, string, object][]) {
      expect((await call(method, path, body)).status).toBe(400)
    }
    expect(mocks.service).not.toHaveBeenCalled()
  })
})
