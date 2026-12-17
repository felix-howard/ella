/**
 * Signing a year and its files on a real Postgres, through the web addresses of techs
 * and staff. Only the file storage is replaced. Runs only with TIP_LOG_TEST_DATABASE_URL;
 * how to set that up is explained in services/tip-log/__tests__/tip-log-database.test.ts.
 */
import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import sharp from 'sharp'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as XLSX from 'xlsx'

const databaseUrl = process.env.TIP_LOG_TEST_DATABASE_URL

const storage = vi.hoisted(() => ({
  files: new Map<string, Buffer>(),
  isDown: false,
  onUpload: undefined as (() => Promise<unknown>) | undefined,
}))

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
vi.mock('../../../services/storage', () => ({
  uploadFile: async (key: string, body: Buffer) => {
    if (storage.isDown) throw new Error('storage is down')
    storage.files.set(key, body)
    await storage.onUpload?.()
    return { key, url: `https://storage.example.test/${key}` }
  },
  deleteFile: async (key: string) => storage.files.delete(key),
  fetchImageBuffer: async (key: string) => {
    const buffer = storage.isDown ? undefined : storage.files.get(key)
    return buffer ? { buffer, mimeType: 'image/png' } : null
  },
}))

import type { TipLog } from '@ella/db'
import { formatMoney } from '@ella/shared/tip-log'
import { prisma } from '../../../lib/db'
import { __resetRateLimitMapForTests } from '../../../middleware/rate-limiter'
import type { AuthUser } from '../../../services/auth'
import { addDays, workDateToDb } from '../../../services/tip-log/tip-dates'
import { saveEntry } from '../../../services/tip-log/tip-entry-service'
import { enrollTipLog } from '../../../services/tip-log/tip-log-service'
import { setTipYearLock } from '../../../services/tip-log/tip-year-lock'
import { readPdf } from '../../../services/tip-log/__tests__/pdf-text'
import { tipLogPublicRoute } from '../public'
import { tipLogStaffRoute } from '../staff'

const ZONE = 'America/Chicago'
/** Noon for the tech */
const noon = (date: string) => new Date(`${date}T18:00:00Z`)
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

let user: AuthUser
const app = new Hono<{ Variables: { user: AuthUser } }>()
app.use('/tip-logs/*', async (c, next) => {
  c.set('user', user)
  await next()
})
app.route('/tip-logs', tipLogStaffRoute)
app.route('/public/tips', tipLogPublicRoute)

const request = (path: string, method = 'GET', body?: object) =>
  app.request(path, {
    method,
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'Test phone' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
const call = async (path: string, method = 'GET', body?: object) => {
  const answer = await request(path, method, body)
  return { status: answer.status, body: await answer.json() }
}
const bytesOf = async (path: string) => {
  const answer = await request(path)
  expect(answer.status).toBe(200)
  return { headers: answer.headers, file: Buffer.from(await answer.arrayBuffer()) }
}

const pngUrl = async (svg: string) =>
  `data:image/png;base64,${(await sharp(Buffer.from(svg)).png().toBuffer()).toString('base64')}`
const drawingOf = (content: string) =>
  pngUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="300">${content}</svg>`)

describe.skipIf(!databaseUrl)('a tip log year', { timeout: 60_000 }, () => {
  let organizationId: string
  let log: TipLog
  let queen: string
  let drawing: string

  const createStaff = async (inOrganization: string, role: 'ADMIN' | 'STAFF') => {
    const staff = await prisma.staff.create({
      data: {
        clerkId: randomUUID(),
        email: `${randomUUID()}@example.test`,
        name: 'Hoa Le',
        role,
        organizationId: inOrganization,
      },
    })
    return {
      id: staff.clerkId,
      staffId: staff.id,
      email: staff.email,
      name: staff.name,
      role,
      organizationId: inOrganization,
      clerkOrgId: 'org',
      orgRole: role === 'ADMIN' ? 'org:admin' : 'org:member',
    } as AuthUser
  }
  const createOrganization = async () =>
    (await prisma.organization.create({ data: { clerkOrgId: randomUUID(), name: 'Ella Tax' } })).id
  const enroll = async (name: string) => {
    const client = await prisma.client.create({
      data: { name, phone: '+17135550147', organizationId, clientType: 'INDIVIDUAL' },
    })
    const result = await enrollTipLog({
      organizationId,
      clientId: client.id,
      timezone: ZONE,
      workplaceName: 'Queen Nails',
      actor: { type: 'SYSTEM' },
    })
    if (result.status !== 'ENROLLED') throw new Error(result.status)
    return prisma.tipLog.update({
      where: { id: result.tipLog.id },
      data: { createdAt: noon('2027-01-01') },
    })
  }
  const salonOf = async ({ id }: TipLog) =>
    (await prisma.tipWorkplace.findFirstOrThrow({ where: { tipLogId: id } })).id
  const day = (date: string, cash: string, card = '0', extra: object = {}) => ({
    organizationId,
    tipLogId: log.id,
    workplaceId: queen,
    workDate: workDateToDb(date),
    cashAmount: cash,
    cardAmount: card,
    source: 'PORTAL' as const,
    firstLoggedAt: noon(date),
    ...extra,
  })
  const page = (tipLog = log) => `/public/tips/${tipLog.accessToken}`
  const at = (date: string) => vi.setSystemTime(noon(date))
  const review = async (year: number) => (await call(`${page()}/years/${year}`)).body.data
  const sign = async (year: number, change: object = {}) =>
    call(`${page()}/years/${year}/signature`, 'POST', {
      version: (await review(year))?.version ?? 'a'.repeat(64),
      signedName: ' Nguyễn  Thị Lan ',
      signaturePngDataUrl: drawing,
      isConfirmed: true,
      hasStoppedWorking: false,
      ...change,
    })
  const signatures = async () => (await call(page())).body.data.signatures
  const save = (date: string, cash: string, options: object = {}) =>
    saveEntry({
      organizationId,
      tipLogId: log.id,
      workplaceId: queen,
      workDate: date,
      cash,
      card: '0',
      actor: { source: 'PORTAL' },
      mode: 'replace',
      ...options,
    })
  const tipYear = (year: number) =>
    prisma.tipYear.findUnique({
      where: { tipLogId_year: { tipLogId: log.id, year } },
      include: { formerSignatures: { orderBy: { clearedAt: 'asc' } } },
    })

  beforeAll(async () => {
    drawing = await drawingOf(
      '<path d="M20 200 Q300 20 500 220 T880 90" stroke="black" fill="none" stroke-width="6"/>'
    )
  })

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: noon('2028-01-10') })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    __resetRateLimitMapForTests()
    storage.files.clear()
    storage.isDown = false
    storage.onUpload = undefined
    organizationId = await createOrganization()
    user = await createStaff(organizationId, 'ADMIN')
    log = await enroll('Nguyễn Thị Lan')
    queen = await salonOf(log)
  })

  afterEach(() => {
    vi.useRealTimers()
  })
  afterAll(() => prisma.$disconnect())

  describe('files', () => {
    it('say the same to the cent as the screen, for a full year at two salons', async () => {
      const { id: star } = await prisma.tipWorkplace.create({ data: { tipLogId: log.id } })
      const days = Array.from({ length: 365 }, (_, index) => addDays('2027-01-01', index))
      await prisma.tipEntry.createMany({
        data: days.flatMap((date, index) => {
          // Sums of such amounts are where floating numbers go wrong
          const cash = `${(index * 37) % 211}.${String((index * 7) % 100).padStart(2, '0')}`
          const card = `${(index * 53) % 173}.${String((index * 11) % 100).padStart(2, '0')}`
          if (index % 7 === 6) return [day(date, '0', '0', { isDayOff: true })]
          const late = index % 10 === 0 ? { firstLoggedAt: noon(addDays(date, 5)) } : {}
          return [
            day(date, cash, card, late),
            ...(index % 5 === 0 ? [day(date, '0.10', '0.20', { workplaceId: star })] : []),
          ]
        }),
      })
      await prisma.tipEntry.updateMany({
        where: { tipLogId: log.id, workDate: workDateToDb('2027-03-01'), workplaceId: queen },
        data: { note: '=HYPERLINK("http://bad.test","Tiệc cưới\nnhà chị Hương")' },
      })
      // Tips of other years count nowhere here
      await prisma.tipEntry.createMany({
        data: [day('2026-12-31', '500'), day('2028-01-01', '600')],
      })
      expect(await sign(2027)).toMatchObject({ status: 200 })

      const { year } = (await call(`${page()}?month=2027-12`)).body.data
      expect(await review(2027)).toMatchObject({ total: year.total, months: year.months })

      const files = `${page()}/years/2027`
      const xlsx = await bytesOf(`${files}/xlsx`)
      expect(xlsx.headers.get('content-type')).toBe(XLSX_TYPE)
      expect(xlsx.headers.get('content-disposition')).toBe(
        'attachment; filename="tip-log-2027-nguyen-thi-lan.xlsx"'
      )
      const book = XLSX.read(xlsx.file, { cellNF: true })
      expect(book.SheetNames).toEqual(['Tip Log', 'Tổng kết', 'Hướng dẫn'])
      const [list, summary] = [book.Sheets['Tip Log'], book.Sheets['Tổng kết']]
      const money = (cell: XLSX.CellObject) => (cell.v as number).toFixed(2)
      year.months.forEach((month: { cash: string; card: string; total: string }, index: number) => {
        const row = 6 + index
        expect([summary[`B${row}`], summary[`C${row}`], summary[`D${row}`]].map(money)).toEqual([
          month.cash,
          month.card,
          month.total,
        ])
      })
      expect([summary.B18, summary.C18, summary.D18].map(money)).toEqual([
        year.cash,
        year.card,
        year.total,
      ])
      expect(summary.D18.f).toBe('SUM(D6:D17)')
      expect(summary.B2.v).toBe('Nguyễn Thị Lan')
      expect(summary.B3).toMatchObject({ t: 'n', v: 2027 })
      expect(summary.B23.v).toBe('Nguyễn Thị Lan')
      expect(summary.B24).toMatchObject({ t: 'n', w: '1/10/2028' })

      // The rows themselves add up to the same
      const rows = XLSX.utils.sheet_to_json<(string | number)[]>(list, { header: 1, raw: true })
      const cents = (column: number) =>
        rows.slice(1).reduce((sum, row) => sum + Math.round(Number(row[column]) * 100), 0)
      expect((cents(1) / 100).toFixed(2)).toBe(year.cash)
      expect((cents(2) / 100).toFixed(2)).toBe(year.card)
      expect((cents(3) / 100).toFixed(2)).toBe(year.total)
      expect(rows[0]).toEqual([
        'Ngày / Date',
        'Tip tiền mặt / Cash tips ($)',
        'Tip thẻ / Card tips ($)',
        'Tổng tip / Total tips ($)',
        'Ghi chú / Notes',
        'Tiệm / Salon',
      ])
      expect(list.A2).toMatchObject({ t: 'n', w: '1/1/2027' })
      expect([list.F2.v, list.F3.v]).toEqual(['Queen Nails', 'Tiệm 2 / Salon 2'])
      const note = rows.findIndex((row) => String(row[4] ?? '').startsWith('=HYPERLINK')) + 1
      expect(list[`E${note}`].t).toBe('s')
      expect(list[`E${note}`].f).toBeUndefined()

      const started = performance.now()
      const pdf = await bytesOf(`${files}/pdf`)
      expect(performance.now() - started).toBeLessThan(15_000)
      expect(pdf.headers.get('content-type')).toBe('application/pdf')
      const { text, pages } = await readPdf(pdf.file)
      expect(pages).toBeGreaterThan(5)
      for (const total of [year, ...year.months]) {
        expect(text).toContain(formatMoney(total.cash))
        expect(text).toContain(formatMoney(total.card))
        expect(text).toContain(formatMoney(total.total))
      }
      expect(text).toContain('Nguyễn Thị Lan')
      expect(text).toContain('Signed on Jan 10, 2028')
      // Of 365 days, those with index 0, 10, 20 ... that were no day off came late
      const late = days.filter((_, index) => index % 10 === 0 && index % 7 !== 6).length
      // Numbers at the start of a line are a block of their own in the file
      expect(text.replace(/\s+/g, ' ')).toContain(
        `${365 - late} of 365 days were written down within two days`
      )
      expect(text).toContain('No day is missing.')
      expect(text).toContain('Made on Jan 10, 2028 at 12:00')
      expect(text).toContain('12/31/2027')
      expect(text).not.toContain('12/31/2026')
      for (const secret of [log.phone, log.accessToken]) expect(text).not.toContain(secret)

      // Staff get the same
      const staffFiles = `/tip-logs/${log.id}/years/2027`
      const staffBook = XLSX.read((await bytesOf(`${staffFiles}/xlsx`)).file)
      expect(money(staffBook.Sheets['Tổng kết'].D18)).toBe(year.total)
      expect((await readPdf((await bytesOf(`${staffFiles}/pdf`)).file)).text).toBe(text)
    })

    it('are not signed when the days are not the signed ones, and name what is missing', async () => {
      await prisma.tipEntry.createMany({
        data: [day('2027-01-01', '10'), day('2027-01-04', '5', '0', { note: 'Vui' })],
      })
      await sign(2027)
      // Past every check of the app, like a repair by hand
      await prisma.tipEntry.updateMany({ where: { tipLogId: log.id }, data: { cashAmount: 11 } })
      const book = XLSX.read((await bytesOf(`${page()}/years/2027/xlsx`)).file)
      const summary = book.Sheets['Tổng kết']
      expect([summary.B23, summary.B24]).toEqual([undefined, undefined])
      expect(book.Sheets['Tip Log'].F1).toBeUndefined()
      const { text } = await readPdf((await bytesOf(`${page()}/years/2027/pdf`)).file)
      expect(text).toContain('Not signed / Chưa ký')
      expect(text).toContain('1/2/2027 - 1/3/2027, 1/5/2027 - 12/31/2027')
    })

    it('are made without the drawing while the storage is down', async () => {
      await prisma.tipEntry.create({ data: day('2027-01-01', '10') })
      await sign(2027)
      storage.isDown = true
      const { text } = await readPdf((await bytesOf(`${page()}/years/2027/pdf`)).file)
      expect(text).toContain('could not be loaded')
      expect(text).toContain('Signed on')
    })

    it('are only for the tech of the link and for staff who see the client', async () => {
      await prisma.tipEntry.createMany({ data: [day('2027-01-01', '10'), day('2025-05-05', '9')] })
      const other = await enroll('Minh Le')
      for (const format of ['xlsx', 'pdf']) {
        const nothing = await call(`${page(other)}/years/2027/${format}`)
        expect(nothing).toMatchObject({ status: 400, body: { error: 'NOTHING_LOGGED' } })
        // The page opens this year and last year
        for (const year of ['2025', '2029', 'abc']) {
          const refused = await call(`${page()}/years/${year}/${format}`)
          expect(refused).toMatchObject({ status: 400, body: { error: 'INVALID_YEAR' } })
        }
        const path = `/tip-logs/${log.id}/years`
        expect((await request(`${path}/2025/${format}`)).status).toBe(200)
        const admin = user
        user = await createStaff(organizationId, 'STAFF')
        expect((await request(`${path}/2027/${format}`)).status).toBe(404)
        user = await createStaff(await createOrganization(), 'ADMIN')
        expect((await request(`${path}/2027/${format}`)).status).toBe(404)
        user = admin
      }
    })

    it('are limited for one link, and the page still opens', async () => {
      await prisma.tipEntry.create({ data: day('2027-01-01', '10') })
      const tries = []
      for (let i = 0; i < 11; i++) tries.push((await request(`${page()}/years/2027/xlsx`)).status)
      expect(tries).toEqual([...Array(10).fill(200), 429])
      expect((await request(page())).status).toBe(200)
    })
  })

  describe('signing', () => {
    beforeEach(async () => {
      await prisma.tipEntry.createMany({
        data: [day('2027-05-01', '100.25', '50'), day('2027-05-02', '0', '0', { isDayOff: true })],
      })
    })

    it('stores who signed what, from where, and keeps the drawing private', async () => {
      expect(await signatures()).toEqual([
        { year: 2027, isYearOver: true, signedName: null, signedOn: null, isOutdated: false },
      ])
      const { status, body } = await sign(2027)
      expect(status).toBe(200)
      expect(body.data.signatures).toEqual([
        {
          year: 2027,
          isYearOver: true,
          signedName: 'Nguyễn Thị Lan',
          signedOn: '2028-01-10',
          isOutdated: false,
        },
      ])
      const stored = (await tipYear(2027))!
      expect(stored).toMatchObject({ signedName: 'Nguyễn Thị Lan', signerUserAgent: 'Test phone' })
      expect(stored.signedCashTotal?.toFixed(2)).toBe('100.25')
      expect(stored.signedCardTotal?.toFixed(2)).toBe('50.00')
      expect(stored.signedAt).toEqual(noon('2028-01-10'))
      const key = stored.signaturePngKey!
      expect([...storage.files.keys()]).toEqual([key])
      expect(key).toContain(`clients/${log.clientId}/tip-log/signatures/2027-`)
      const staffView = await request(`/tip-logs/clients/${log.clientId}?month=2027-05`)
      for (const answer of [JSON.stringify(body), await staffView.text()]) {
        expect(answer).not.toContain(key)
        expect(answer).not.toContain('Test phone')
      }
      expect(await prisma.activityLog.count({ where: { action: 'tip_log.year_signed' } })).not.toBe(
        0
      )

      // The same days a second time, for example after a lost answer
      expect((await sign(2027, { signedName: 'Somebody Else' })).status).toBe(200)
      expect((await tipYear(2027))?.signedName).toBe('Nguyễn Thị Lan')
      expect(storage.files.size).toBe(1)
    })

    it('is possible from December 31, earlier only for who stopped working', async () => {
      at('2027-12-30')
      expect((await signatures())[0]).toMatchObject({ isYearOver: false })
      expect(await sign(2027)).toMatchObject({ status: 400, body: { error: 'YEAR_NOT_OVER' } })
      expect((await sign(2027, { hasStoppedWorking: true })).status).toBe(200)
      await prisma.tipYear.deleteMany({ where: { tipLogId: log.id } })
      at('2027-12-31')
      expect((await review(2027)).missingDays).toContain('2027-12-31')
      expect((await sign(2027)).status).toBe(200)
    })

    it('is for this and last year from 2027 on, and only with tips', async () => {
      await prisma.tipEntry.create({ data: day('2026-12-31', '7') })
      for (const year of [2026, 2028, 2029]) {
        const error = year === 2028 ? 'NOTHING_TO_SIGN' : 'INVALID_YEAR'
        expect(await call(`${page()}/years/${year}`)).toMatchObject({ body: { error } })
        const { status, body } = await sign(year, { hasStoppedWorking: true })
        // Nothing was on screen that could be signed
        expect([status, body.error]).toEqual(
          year === 2028 ? [409, 'TIP_YEAR_CHANGED'] : [400, error]
        )
      }
      at('2027-05-05')
      expect((await signatures()).map((x: { year: number }) => x.year)).toEqual([2027])
    })

    it('refuses what is no signature, and stores nothing then', async () => {
      const blank = await drawingOf('')
      const text = `data:image/png;base64,${Buffer.from('<svg/>').toString('base64')}`
      for (const [change, error] of [
        [{ signedName: ' L ' }, 'INVALID_SIGNED_NAME'],
        [{ signedName: 'L'.repeat(121) }, 'INVALID_SIGNED_NAME'],
        [{ signaturePngDataUrl: blank }, 'INVALID_SIGNATURE'],
        [{ signaturePngDataUrl: text }, 'INVALID_SIGNATURE'],
        [{ signaturePngDataUrl: 'https://bad.test/x.png' }, 'VALIDATION_ERROR'],
        [{ isConfirmed: false }, 'VALIDATION_ERROR'],
      ] as const) {
        expect(await sign(2027, change)).toMatchObject({ status: 400, body: { error } })
      }
      storage.isDown = true
      expect(await sign(2027)).toMatchObject({
        status: 503,
        body: { error: 'SIGNATURE_NOT_STORED' },
      })
      expect(await tipYear(2027)).toBeNull()
      expect(storage.files.size).toBe(0)
    })

    it('asks to look again when a day changed after the page was opened', async () => {
      const { version } = await review(2027)
      await save('2027-05-03', '20')
      const late = await sign(2027, { version })
      expect(late).toMatchObject({ status: 409, body: { error: 'TIP_YEAR_CHANGED' } })

      // In the moment between the first look and the signature
      storage.onUpload = () => save('2027-05-03', '21')
      expect((await sign(2027)).status).toBe(409)
      expect((await tipYear(2027))?.signedAt ?? null).toBeNull()
      expect(storage.files.size).toBe(0)

      storage.onUpload = undefined
      expect((await sign(2027)).status).toBe(200)
    })

    it('says since when a log exists that starts during the year', async () => {
      await prisma.tipEntry.deleteMany({ where: { tipLogId: log.id } })
      await prisma.tipLog.update({
        where: { id: log.id },
        data: { createdAt: noon('2027-12-29') },
      })
      await prisma.tipEntry.createMany({ data: [day('2027-12-29', '5'), day('2027-12-31', '6')] })
      expect(await review(2027)).toMatchObject({
        startsOn: '2027-12-29',
        missingDays: ['2027-12-30'],
      })
      const { text } = await readPdf((await bytesOf(`${page()}/years/2027/pdf`)).file)
      expect(text).toContain('This log starts on Dec 29, 2027.')
    })

    it('keeps one signature and one drawing when it is sent twice at the same moment', async () => {
      const { version } = await review(2027)
      const answers = await Promise.all([sign(2027, { version }), sign(2027, { version })])
      expect(answers.map(({ status }) => status)).toEqual([200, 200])
      const stored = (await tipYear(2027))!
      expect(stored.formerSignatures).toHaveLength(0)
      expect([...storage.files.keys()]).toEqual([stored.signaturePngKey])
    })

    it('waits for a change that is being saved, and never signs old days', async () => {
      const { version } = await review(2027)
      const results = await Promise.all([
        sign(2027, { version }),
        save('2027-05-04', '1'),
        save('2027-05-05', '2'),
      ])
      expect([200, 409]).toContain(results[0].status)
      const stored = await tipYear(2027)
      // Signed first and cleared by the change, or never signed
      expect(stored?.signedAt ?? null).toBeNull()
      expect(stored?.formerSignatures.length ?? 0).toBe(results[0].status === 200 ? 1 : 0)
    })

    it('is cleared by any change of that year, whoever makes it, and kept in the history', async () => {
      await sign(2027)
      const key = (await tipYear(2027))!.signaturePngKey
      // Nothing changes, or another year does
      await save('2027-05-01', '100.25', { card: '50' })
      await save('2028-01-02', '33')
      expect((await tipYear(2027))?.signedAt).not.toBeNull()

      // Only a note, by staff
      const staff = { source: 'STAFF', staffId: user.staffId!, reason: 'Called' } as const
      await save('2027-05-01', '100.25', { card: '50', note: 'Corrected', actor: staff })
      expect(await signatures()).toMatchObject([
        // In January of a new year there is already something in it
        { year: 2028, isYearOver: false, isOutdated: false },
        { year: 2027, signedName: null, signedOn: null, isOutdated: true },
      ])
      const cleared = (await tipYear(2027))!
      expect(cleared).toMatchObject({ signedName: null, signaturePngKey: null, signedAt: null })
      expect(cleared.formerSignatures).toMatchObject([
        { signedName: 'Nguyễn Thị Lan', signaturePngKey: key, clearedSource: 'STAFF' },
      ])
      expect(storage.files.has(key!)).toBe(true)
      const staffLog = (await call(`/tip-logs/clients/${log.clientId}?month=2027-05`)).body.data
        .tipLog
      expect(staffLog.yearRecord).toEqual({
        current: null,
        former: [
          {
            signedName: 'Nguyễn Thị Lan',
            signedOn: '2028-01-10',
            clearedOn: '2028-01-10',
            clearedSource: 'STAFF',
            clearedByName: 'Hoa Le',
          },
        ],
        hasDays: true,
        fileName: 'tip-log-2027-nguyen-thi-lan',
      })

      // Signed again, then three days change at the same moment
      expect((await sign(2027)).status).toBe(200)
      const text = await prisma.tipSmsMessage.create({
        data: { organizationId, phone: log.phone, direction: 'INBOUND', body: '2' },
      })
      await Promise.all([
        save('2027-06-01', '1'),
        save('2027-06-02', '2', { actor: { source: 'SMS', smsMessageId: text.id } }),
        save('2027-06-03', '3'),
      ])
      expect(
        await prisma.tipEntryRevision.count({ where: { tipLogId: log.id, source: 'SMS' } })
      ).toBe(1)
      const again = (await tipYear(2027))!
      expect(again.signedAt).toBeNull()
      expect(again.formerSignatures).toHaveLength(2)
    })

    it('stays when the year is closed and reopened, and is possible in a closed year', async () => {
      const lock = (isLocked: boolean) =>
        setTipYearLock({
          organizationId,
          tipLogId: log.id,
          staffId: user.staffId!,
          year: 2027,
          isLocked,
        })
      await lock(true)
      expect((await sign(2027)).status).toBe(200)
      expect((await save('2027-05-01', '1')).status).toBe('REJECTED')
      await lock(false)
      expect((await signatures())[0]).toMatchObject({ signedName: 'Nguyễn Thị Lan' })
      await save('2027-05-01', '1')
      expect((await signatures())[0]).toMatchObject({ signedName: null, isOutdated: true })
    })

    it('does not count as a sign of life: the tip log itself stays as it was', async () => {
      const { updatedAt } = await prisma.tipLog.findUniqueOrThrow({ where: { id: log.id } })
      await sign(2027)
      await request(`${page()}/years/2027/xlsx`)
      expect((await prisma.tipLog.findUniqueOrThrow({ where: { id: log.id } })).updatedAt).toEqual(
        updatedAt
      )
    })
  })
})
