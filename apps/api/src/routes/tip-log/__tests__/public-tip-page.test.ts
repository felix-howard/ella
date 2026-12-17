/** The HTTP side of the personal tip page: who gets in, limits, headers and answers */
import { Prisma } from '@ella/db'
import { Hono } from 'hono'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  trustProxyHeaders: true,
  findTipLogByToken: vi.fn(),
  loadTipPage: vi.fn(),
  saveEntry: vi.fn(),
  markDayOff: vi.fn(),
  deleteEntry: vi.fn(),
  acceptTipLog: vi.fn(),
  updateTipLogSettings: vi.fn(),
  makeTipReportFile: vi.fn(),
  recordTipReportShare: vi.fn(),
  updateTipWorkplace: vi.fn(),
  loadTipYearReview: vi.fn(),
  signTipYear: vi.fn(),
  makeTipYearFile: vi.fn(),
}))

vi.mock('../../../lib/config', () => ({
  config: {
    security: {
      get trustProxyHeaders() {
        return mocks.trustProxyHeaders
      },
    },
  },
}))
vi.mock('../../../lib/db', () => ({ prisma: {} }))
vi.mock('../../../services/tip-log/tip-page-view', () => ({
  findTipLogByToken: mocks.findTipLogByToken,
  loadTipPage: mocks.loadTipPage,
}))
vi.mock('../../../services/tip-log/tip-entry-service', () => ({
  saveEntry: mocks.saveEntry,
  markDayOff: mocks.markDayOff,
  deleteEntry: mocks.deleteEntry,
}))
vi.mock('../../../services/tip-log/tip-log-service', () => ({
  acceptTipLog: mocks.acceptTipLog,
  updateTipLogSettings: mocks.updateTipLogSettings,
}))
vi.mock('../../../services/tip-log/tip-salon-report-service', () => ({
  makeTipReportFile: mocks.makeTipReportFile,
  recordTipReportShare: mocks.recordTipReportShare,
}))
vi.mock('../../../services/tip-log/tip-workplace-service', () => ({
  updateTipWorkplace: mocks.updateTipWorkplace,
}))

vi.mock('../../../services/tip-log/tip-year-service', () => ({
  loadTipYearReview: mocks.loadTipYearReview,
}))
vi.mock('../../../services/tip-log/tip-year-signing', () => ({ signTipYear: mocks.signTipYear }))
vi.mock('../../../services/tip-log/tip-year-export', () => ({
  makeTipYearFile: mocks.makeTipYearFile,
}))

import { errorHandler } from '../../../middleware/error-handler'
import { __resetRateLimitMapForTests } from '../../../middleware/rate-limiter'
import { tipLogPublicRoute } from '../public'

const app = new Hono()
app.onError(errorHandler)
app.route('/public/tips', tipLogPublicRoute)

const TOKEN = 'a'.repeat(43)
const LOG = { id: 'log_1', organizationId: 'org_1', phone: '+17135550147' }
const VIEW = { displayName: 'Lan' }
const ENTRY = {
  cashAmount: new Prisma.Decimal(45),
  cardAmount: new Prisma.Decimal('30.5'),
  isDayOff: false,
  note: null,
}
const SHOWN = { cashAmount: '45.00', cardAmount: '30.50', isDayOff: false, note: null }
const SHARED = { workplaceId: 'work_1', version: 'a'.repeat(64) }
const SIGNING = {
  version: 'a'.repeat(64),
  signedName: 'Lan',
  signaturePngDataUrl: 'data:image/png;base64,AAAA',
  isConfirmed: true,
  hasStoppedWorking: false,
}
const AMOUNTS = { expected: null, isDayOff: false, cashAmount: '45', cardAmount: '30', note: null }

const call = (path = '', method = 'GET', body?: unknown, ip = '203.0.113.1') =>
  app.request(`/public/tips/${TOKEN}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-real-ip': ip },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

describe('public tip page', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.trustProxyHeaders = true
    __resetRateLimitMapForTests()
    mocks.findTipLogByToken.mockResolvedValue(LOG)
    mocks.loadTipPage.mockResolvedValue({ status: 'OK', view: VIEW })
    mocks.saveEntry.mockResolvedValue({ status: 'SAVED' })
    mocks.markDayOff.mockResolvedValue({ status: 'SAVED' })
    mocks.deleteEntry.mockResolvedValue({ status: 'DELETED' })
    mocks.acceptTipLog.mockResolvedValue({ status: 'UPDATED', tipLog: LOG })
    mocks.updateTipLogSettings.mockResolvedValue({ status: 'UPDATED', tipLog: LOG })
  })

  describe('the link', () => {
    it('answers every wrong link alike, on every endpoint, without changing anything', async () => {
      mocks.findTipLogByToken.mockResolvedValue(null)
      const answers = await Promise.all([
        call(),
        call('/entries/2027-01-05', 'PUT', AMOUNTS),
        call('/entries/2027-01-05', 'PUT', { nonsense: true }),
        call('/entries/2027-01-05', 'DELETE', { expected: null }),
        call('/settings', 'PATCH', { language: 'EN' }),
        call('/accept', 'POST'),
        call('/reports/2027-01/pdf?workplaceId=work_1'),
        call('/reports/2027-01/shares', 'POST', SHARED),
        call('/workplaces/work_1/name', 'PUT', { name: 'Queen Nails' }),
        call('/years/2027'),
        call('/years/2027/signature', 'POST', SIGNING),
        call('/years/2027/xlsx'),
        call('/years/2027/pdf'),
        app.request('/public/tips/short'),
        app.request(`/public/tips/${'%00'.repeat(43)}`),
      ])
      const bodies = new Set(await Promise.all(answers.map((answer) => answer.text())))
      expect(answers.map((answer) => answer.status)).toEqual(Array(15).fill(404))
      expect(bodies.size).toBe(1)
      for (const change of [
        mocks.saveEntry,
        mocks.deleteEntry,
        mocks.updateTipLogSettings,
        mocks.acceptTipLog,
        mocks.makeTipReportFile,
        mocks.recordTipReportShare,
        mocks.updateTipWorkplace,
        mocks.loadTipYearReview,
        mocks.signTipYear,
        mocks.makeTipYearFile,
      ]) {
        expect(change).not.toHaveBeenCalled()
      }
    })

    it('does not look up what cannot be a link', async () => {
      for (const token of ['short', 'a'.repeat(44), `${'a'.repeat(42)}.`]) {
        expect((await app.request(`/public/tips/${token}`)).status).toBe(404)
      }
      expect(mocks.findTipLogByToken).not.toHaveBeenCalled()
    })

    it('keeps answers out of caches, search engines and referrers, errors included', async () => {
      const answers = [await call(), await call('/entries/2027-01-05', 'PUT', {})]
      mocks.loadTipPage.mockRejectedValue(new Error('database is down'))
      answers.push(await call())
      mocks.findTipLogByToken.mockResolvedValue(null)
      answers.push(await call())
      for (let i = 0; i < 60; i++) await call()
      answers.push(await call())
      expect(answers.map((answer) => answer.status)).toEqual([200, 400, 500, 404, 429])
      for (const { headers } of answers) {
        expect(headers.get('cache-control')).toBe('no-store')
        expect(headers.get('x-robots-tag')).toContain('noindex')
        expect(headers.get('referrer-policy')).toBe('no-referrer')
      }
    })
  })

  describe('limits', () => {
    const other = (index: number) => String(index).padStart(43, 'b')
    const visit = (token: string) =>
      app.request(`/public/tips/${token}`, { headers: { 'x-real-ip': '203.0.113.9' } })

    it('limits one link, whatever address it is opened from', async () => {
      for (let i = 0; i < 60; i++) {
        expect((await call('', 'GET', undefined, `203.0.113.${i}`)).status).toBe(200)
      }
      const refused = await call('', 'GET', undefined, '203.0.113.200')
      expect(refused.status).toBe(429)
      expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0)
      expect((await visit(other(1))).status).toBe(200)
    })

    it('limits one address, with room for a whole salon', async () => {
      for (let i = 0; i < 300; i++) expect((await visit(other(i))).status).toBe(200)
      expect((await visit(other(300))).status).toBe(429)
      expect((await call()).status).toBe(200)
    })

    it('never locks everybody out when the address of visitors is unknown', async () => {
      mocks.trustProxyHeaders = false
      for (let i = 0; i < 350; i++) expect((await visit(other(i))).status).toBe(200)
    })
  })

  describe('days', () => {
    it('saves for the tip log of the link and answers with the fresh page', async () => {
      const answer = await call('/entries/2027-01-05?month=2027-01', 'PUT', {
        ...AMOUNTS,
        expected: SHOWN,
        workplaceId: 'work_1',
      })
      expect(await answer.json()).toEqual({ success: true, data: VIEW })
      expect(mocks.saveEntry).toHaveBeenCalledWith({
        organizationId: 'org_1',
        tipLogId: 'log_1',
        workplaceId: 'work_1',
        workDate: '2027-01-05',
        actor: { source: 'PORTAL' },
        expected: SHOWN,
        mode: 'replace',
        cash: '45',
        card: '30',
        note: null,
      })
      expect(mocks.loadTipPage).toHaveBeenCalledWith(LOG, '2027-01')
    })

    it('marks a day off with its note', async () => {
      const dayOff = { expected: null, isDayOff: true, note: 'Sick' }
      expect((await call('/entries/2027-01-05', 'PUT', dayOff)).status).toBe(200)
      expect(mocks.markDayOff).toHaveBeenCalledWith(
        expect.objectContaining({ workDate: '2027-01-05', expected: null, note: 'Sick' })
      )
      expect(mocks.saveEntry).not.toHaveBeenCalled()
    })

    it('never reports a saved change as failed because the month on screen is too old', async () => {
      mocks.loadTipPage.mockImplementation((_log, month) =>
        month ? { status: 'INVALID_MONTH' } : { status: 'OK', view: VIEW }
      )
      const answers = [
        await call('/entries/2027-01-05?month=2025-12', 'PUT', AMOUNTS),
        await call('/entries/2027-01-05?month=2025-12', 'DELETE', { expected: SHOWN }),
        await call('/settings?month=2025-12', 'PATCH', { language: 'EN' }),
        await call('/accept?month=2025-12', 'POST'),
      ]
      for (const answer of answers) {
        expect(answer.status).toBe(200)
        expect(await answer.json()).toEqual({ success: true, data: VIEW })
      }
      expect((await call('?month=2025-12')).status).toBe(400)
    })

    it('refuses a request that is far too large', async () => {
      const huge = { ...AMOUNTS, note: 'x'.repeat(20_000) }
      expect((await call('/entries/2027-01-05', 'PUT', huge)).status).toBe(413)
      expect(mocks.saveEntry).not.toHaveBeenCalled()
    })

    it.each(['PUT', 'DELETE'])('%s answers 409 with the current values', async (method) => {
      const conflict = { status: 'CONFLICT', entry: ENTRY }
      mocks.saveEntry.mockResolvedValue(conflict)
      mocks.deleteEntry.mockResolvedValue(conflict)
      const body = method === 'PUT' ? AMOUNTS : { expected: null }
      const answer = await call('/entries/2027-01-05', method, body)
      expect(answer.status).toBe(409)
      expect(await answer.json()).toMatchObject({
        error: 'TIP_DAY_CHANGED',
        details: { current: SHOWN },
      })
    })

    it('answers 409 with no current values when the day is empty now', async () => {
      mocks.deleteEntry.mockResolvedValue({ status: 'CONFLICT', entry: null })
      const answer = await call('/entries/2027-01-05', 'DELETE', { expected: SHOWN })
      expect(answer.status).toBe(409)
      expect(await answer.json()).toMatchObject({
        error: 'TIP_DAY_CHANGED',
        details: { current: null },
      })
    })

    it('treats deleting an empty day as done, so that a retry works', async () => {
      mocks.deleteEntry.mockResolvedValue({ status: 'NOT_FOUND' })
      expect((await call('/entries/2027-01-05', 'DELETE', { expected: SHOWN })).status).toBe(200)
    })

    it.each([
      ['YEAR_LOCKED', 423],
      ['FUTURE_DATE', 400],
      ['INVALID_AMOUNT', 400],
      ['WORKPLACE_NOT_FOUND', 400],
      ['TIP_LOG_NOT_FOUND', 404],
    ])('answers %s with %i', async (code, status) => {
      mocks.saveEntry.mockResolvedValue({ status: 'REJECTED', code })
      const answer = await call('/entries/2027-01-05', 'PUT', AMOUNTS)
      expect(answer.status).toBe(status)
      if (status !== 404) expect(await answer.json()).toMatchObject({ error: code })
    })

    it.each([
      ['no `expected`: the page must say what it showed', { ...AMOUNTS, expected: undefined }],
      ['amounts as numbers', { ...AMOUNTS, cashAmount: 45 }],
      ['amounts on a day off', { ...AMOUNTS, isDayOff: true }],
      ['fields of other people', { ...AMOUNTS, tipLogId: 'log_2' }],
      ['an incomplete day', { expected: null, isDayOff: false, cashAmount: '45' }],
    ])('refuses %s', async (_reason, body) => {
      const answer = await call('/entries/2027-01-05', 'PUT', body)
      expect(answer.status).toBe(400)
      expect(await answer.json()).toMatchObject({ error: 'VALIDATION_ERROR' })
      expect(mocks.saveEntry).not.toHaveBeenCalled()
    })
  })

  describe('settings and consent', () => {
    it('passes on language and reminders only', async () => {
      const settings = { language: 'EN', reminderTime: '19:30', reminderEnabled: false }
      expect((await call('/settings', 'PATCH', settings)).status).toBe(200)
      expect(mocks.updateTipLogSettings).toHaveBeenCalledWith({
        organizationId: 'org_1',
        tipLogId: 'log_1',
        actor: { type: 'TECH' },
        settings,
      })
    })

    it.each([
      { phone: '+17135550199' },
      { timezone: 'America/Denver' },
      { displayName: 'Someone else' },
      { language: 'FR' },
      {},
    ])('refuses %j', async (settings) => {
      expect((await call('/settings', 'PATCH', settings)).status).toBe(400)
      expect(mocks.updateTipLogSettings).not.toHaveBeenCalled()
    })

    it('records consent for the phone the link belongs to', async () => {
      expect((await call('/accept', 'POST')).status).toBe(200)
      expect(mocks.acceptTipLog).toHaveBeenCalledWith({
        organizationId: 'org_1',
        tipLogId: 'log_1',
        actor: { type: 'TECH' },
        source: 'PORTAL',
        phone: LOG.phone,
      })
    })

    it('treats the link as dead when the phone was just changed', async () => {
      mocks.acceptTipLog.mockResolvedValue({ status: 'PHONE_CHANGED' })
      expect((await call('/accept', 'POST')).status).toBe(404)
    })
  })

  describe('reports for a salon', () => {
    const PDF = '/reports/2027-01/pdf?workplaceId=work_1'

    it('makes the version on screen, or the one of now for a download', async () => {
      const file = { status: 'OK', pdf: Buffer.from('%PDF'), fileName: 'tip-report.pdf' }
      mocks.makeTipReportFile.mockResolvedValue(file)
      const answer = await call(`${PDF}&version=${SHARED.version}`)
      expect(await answer.text()).toBe('%PDF')
      expect(answer.headers.get('cache-control')).toBe('no-store')
      await call(PDF)
      expect(mocks.makeTipReportFile.mock.calls).toEqual([
        [LOG, { period: '2027-01', ...SHARED }],
        [LOG, { period: '2027-01', workplaceId: 'work_1' }],
      ])
    })

    it('remembers a share and answers with the fresh page', async () => {
      mocks.recordTipReportShare.mockResolvedValue({ status: 'RECORDED' })
      const answer = await call('/reports/2027-01/shares?month=2027-02', 'POST', SHARED)
      expect(await answer.json()).toEqual({ success: true, data: VIEW })
      expect(mocks.recordTipReportShare).toHaveBeenCalledWith(LOG, { period: '2027-01', ...SHARED })
      expect(mocks.loadTipPage).toHaveBeenCalledWith(LOG, '2027-02')
    })

    it.each([
      ['CHANGED', 409, 'TIP_REPORT_CHANGED'],
      // Not 404, which means on the page that the link is dead
      ['NOT_FOUND', 400, 'TIP_REPORT_NOT_FOUND'],
      ['SALON_NAME_MISSING', 400, 'SALON_NAME_MISSING'],
    ])('answers %s with %i', async (status, code, error) => {
      mocks.makeTipReportFile.mockResolvedValue({ status })
      mocks.recordTipReportShare.mockResolvedValue({ status })
      for (const answer of [
        await call(PDF),
        await call('/reports/2027-01/shares', 'POST', SHARED),
      ]) {
        expect(answer.status).toBe(code)
        expect(await answer.json()).toMatchObject({ error })
      }
    })

    it.each([{ workplaceId: 'work_1' }, { ...SHARED, total: '1.00' }, {}])(
      'refuses to remember %j',
      async (body) => {
        expect((await call('/reports/2027-01/shares', 'POST', body)).status).toBe(400)
        expect(mocks.recordTipReportShare).not.toHaveBeenCalled()
      }
    )

    it('names a salon only when it has no name', async () => {
      mocks.updateTipWorkplace.mockResolvedValue({ status: 'UPDATED' })
      const path = '/workplaces/work_1/name'
      expect((await call(path, 'PUT', { name: 'Queen Nails' })).status).toBe(200)
      expect(mocks.updateTipWorkplace).toHaveBeenCalledWith({
        organizationId: 'org_1',
        tipLogId: 'log_1',
        actor: { type: 'TECH' },
        workplaceId: 'work_1',
        name: 'Queen Nails',
        onlyIfUnnamed: true,
      })
      mocks.updateTipWorkplace.mockResolvedValue({ status: 'REJECTED', code: 'DUPLICATE_NAME' })
      const refused = await call(path, 'PUT', { name: 'Queen Nails' })
      expect([refused.status, (await refused.json()).error]).toEqual([400, 'DUPLICATE_NAME'])
    })
  })

  it.each(['2027-13', '2027-1', 'x'])('refuses the month %s', async (month) => {
    expect((await call(`?month=${month}`)).status).toBe(400)
    expect(mocks.loadTipPage).not.toHaveBeenCalled()
  })

  describe('a year', () => {
    it('is signed for the tip log of the link, with where the request came from', async () => {
      mocks.signTipYear.mockResolvedValue({ status: 'SIGNED' })
      const answer = await call('/years/2027/signature?month=2027-12', 'POST', SIGNING)
      expect(await answer.json()).toEqual({ success: true, data: VIEW })
      expect(mocks.signTipYear).toHaveBeenCalledWith(LOG, {
        year: 2027,
        version: SIGNING.version,
        signedName: 'Lan',
        signaturePngDataUrl: SIGNING.signaturePngDataUrl,
        hasStoppedWorking: false,
        ipAddress: '203.0.113.1',
        userAgent: null,
      })
      // Without a trusted proxy the address is not known, and none is made up
      mocks.trustProxyHeaders = false
      await call('/years/2027/signature', 'POST', SIGNING)
      expect(mocks.signTipYear.mock.lastCall![1].ipAddress).toBeNull()
    })

    it('takes a drawing of usual size, and no large bodies anywhere else', async () => {
      mocks.signTipYear.mockResolvedValue({ status: 'SIGNED' })
      const drawing = (length: number) => ({
        ...SIGNING,
        signaturePngDataUrl: `data:image/png;base64,${'A'.repeat(length)}`,
      })
      const statusOf = async (path: string, method: string, length: number) =>
        (await call(path, method, drawing(length))).status
      expect(await statusOf('/years/2027/signature', 'POST', 600_000)).toBe(200)
      expect(await statusOf('/years/2027/signature', 'POST', 720_000)).toBe(400)
      expect(await statusOf('/years/2027/signature', 'POST', 900_000)).toBe(413)
      expect(await statusOf('/settings', 'PATCH', 20_000)).toBe(413)
      expect(await statusOf('/entries/signature', 'PUT', 20_000)).toBe(413)
      expect(mocks.signTipYear).toHaveBeenCalledTimes(1)
    })

    it('answers problems without a 404, which would mean a dead link', async () => {
      const problems = [
        ['CHANGED', 409, 'TIP_YEAR_CHANGED'],
        ['YEAR_NOT_OVER', 400, 'YEAR_NOT_OVER'],
        ['SIGNATURE_NOT_STORED', 503, 'SIGNATURE_NOT_STORED'],
      ] as const
      for (const [status, expected, error] of problems) {
        mocks.signTipYear.mockResolvedValue({ status })
        const answer = await call('/years/2027/signature', 'POST', SIGNING)
        expect([answer.status, (await answer.json()).error]).toEqual([expected, error])
      }
    })
  })
  describe('a file of a year', () => {
    const FILE = { status: 'OK', file: Buffer.from('x'), fileName: 'tip-log-2027-lan.pdf' }
    const open = (format: string) =>
      app.request(`/public/tips/${TOKEN}/years/2027/${format}`, {
        headers: { Accept: 'text/html,application/xhtml+xml' },
      })

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2028-01-10T18:00:00Z') })
      mocks.findTipLogByToken.mockResolvedValue({
        ...LOG,
        accessToken: TOKEN,
        timezone: 'America/Chicago',
      })
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    it('answers a phone with a page to read and a way back when there is none', async () => {
      for (const [code, status] of [
        ['NOTHING_LOGGED', 400],
        ['BUSY', 503],
      ] as const) {
        mocks.makeTipYearFile.mockResolvedValue({ status: code })
        const answer = await open('xlsx')
        expect(answer.status).toBe(status)
        expect(answer.headers.get('content-type')).toContain('text/html')
        expect(await answer.text()).toContain(`/tips/${TOKEN}"`)
        expect(await (await call('/years/2027/xlsx')).json()).toMatchObject({ error: code })
      }
    })

    it('never shows a raw error on a phone, and logs no more than its name', async () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      mocks.makeTipYearFile.mockRejectedValue(new RangeError('about Lan'))
      const answer = await open('pdf')
      expect(answer.status).toBe(500)
      expect(await answer.text()).toContain(`/tips/${TOKEN}"`)
      expect(log.mock.calls).toEqual([['[TipLog] File of a year failed:', 'RangeError']])
      log.mockRestore()
    })

    it('is made 3 times a minute as PDF and 10 times as Excel', async () => {
      mocks.makeTipYearFile.mockImplementation(async (_log, { format }) => ({ ...FILE, format }))
      for (const [format, most] of [
        ['pdf', 3],
        ['xlsx', 10],
      ] as const) {
        for (let count = 0; count < most; count += 1) {
          expect((await open(format)).status).toBe(200)
        }
        const refused = await open(format)
        expect(refused.status).toBe(429)
        expect(refused.headers.get('retry-after')).toBe('60')
        expect(await refused.text()).toContain('Please wait a minute')
      }
    })
  })
})
