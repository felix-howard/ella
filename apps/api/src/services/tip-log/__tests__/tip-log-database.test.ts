/**
 * Tip log services against a real Postgres: locks, unique indexes and cascades
 * cannot be proven with a mocked client. Skipped unless a LOCAL database is given:
 *
 *   createdb ella_tip_log_test
 *   cd packages/db && DATABASE_URL=$URL DIRECT_DATABASE_URL=$URL pnpm exec prisma migrate deploy
 *   cd apps/api && TIP_LOG_TEST_DATABASE_URL=$URL pnpm exec vitest run src/services/tip-log
 *
 * with URL=postgresql://localhost:5432/ella_tip_log_test. Each test creates its own
 * organization; nothing existing is read or changed.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const databaseUrl = process.env.TIP_LOG_TEST_DATABASE_URL

vi.mock('../../../lib/db', async () => {
  const url = process.env.TIP_LOG_TEST_DATABASE_URL
  if (!url) return { prisma: {} }
  if (!['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
    throw new Error('TIP_LOG_TEST_DATABASE_URL must point at this computer')
  }
  const { PrismaClient } = await import('@ella/db')
  // Parallel saves queue for a connection; a busy computer needs more than the default 2 s
  return {
    prisma: new PrismaClient({ datasourceUrl: url, transactionOptions: { maxWait: 15_000 } }),
  }
})

import { prisma } from '../../../lib/db'
import { deleteEntry, markDayOff, saveEntry, type TipEntryActor } from '../tip-entry-service'
import { workDateToDb } from '../tip-dates'
import { lockTipYear } from '../tip-locks'
import {
  acceptTipLog,
  enrollTipLog,
  pauseTipLog,
  resumeTipLog,
  rotateTipLogToken,
  updateTipLogSettings,
} from '../tip-log-service'
import { clearTipOptOut, lockAndReadTipOptOut, recordTipOptOut } from '../tip-opt-out'

const PHONE = '+17135550147'
const NOW = new Date('2027-06-16T02:00:00Z') // June 15, 9 PM in Chicago
const TODAY = '2027-06-15'
const PORTAL: TipEntryActor = { source: 'PORTAL' }
const TECH = { type: 'TECH' } as const

describe.skipIf(!databaseUrl)('tip log on Postgres', () => {
  let organizationId: string
  let clientId: string
  let staffId: string
  let tipLogId: string
  let workplaceId: string

  const createOrg = () =>
    prisma.organization.create({ data: { clerkOrgId: randomUUID(), name: 'Test firm' } })
  const createClient = (orgId: string, clientType: 'INDIVIDUAL' | 'BUSINESS' = 'INDIVIDUAL') =>
    prisma.client.create({
      data: { name: 'Lan Tran', phone: PHONE, organizationId: orgId, clientType },
    })
  const enroll = (orgId: string, client: string) =>
    enrollTipLog({
      organizationId: orgId,
      clientId: client,
      timezone: 'America/Chicago',
      actor: { type: 'SYSTEM' },
    })
  const day = (extra: object = {}) => ({
    organizationId,
    tipLogId,
    workDate: TODAY,
    actor: PORTAL,
    now: NOW,
    ...extra,
  })
  const save = (cash: string, card: string, extra: object = {}) =>
    saveEntry({ ...day(), mode: 'create', cash, card, ...extra })
  const createSms = async () =>
    (
      await prisma.tipSmsMessage.create({
        data: { organizationId, tipLogId, direction: 'INBOUND', phone: PHONE, body: '45 30' },
      })
    ).id
  const entries = () => prisma.tipEntry.findMany({ where: { tipLogId } })
  const revisions = () =>
    prisma.tipEntryRevision.findMany({ where: { tipLogId }, orderBy: { createdAt: 'asc' } })

  beforeEach(async () => {
    organizationId = (await createOrg()).id
    clientId = (await createClient(organizationId)).id
    staffId = (
      await prisma.staff.create({
        data: { name: 'Staff', email: `${randomUUID()}@example.test`, organizationId },
      })
    ).id
    const result = await enroll(organizationId, clientId)
    if (result.status !== 'ENROLLED') throw new Error(result.status)
    tipLogId = result.tipLog.id
    workplaceId = (await prisma.tipWorkplace.findFirstOrThrow({ where: { tipLogId } })).id
  })

  afterAll(() => prisma.$disconnect())

  describe('saving a day', () => {
    it('stores exact amounts on the right calendar day with one history row', async () => {
      const result = await save('45.50', '30')
      expect(result).toMatchObject({ status: 'SAVED', previous: null })
      const [entry] = await entries()
      expect(entry).toMatchObject({ workplaceId, source: 'PORTAL', firstLoggedAt: NOW })
      expect(entry.workDate).toEqual(workDateToDb(TODAY))
      expect(entry.cashAmount.toFixed(2)).toBe('45.50')
      expect(await revisions()).toMatchObject([
        {
          entryId: entry.id,
          before: null,
          after: { cashAmount: '45.50', cardAmount: '30.00', isDayOff: false, note: null },
        },
      ])
    })

    it('never overwrites in create mode, and repeating the same values does nothing', async () => {
      await save('45', '30')
      expect(await save('45.00', '30')).toMatchObject({ status: 'UNCHANGED' })
      const conflict = await save('50', '0')
      expect(conflict.status).toBe('CONFLICT')
      if (conflict.status === 'CONFLICT') {
        expect(conflict.entry?.cashAmount.toFixed(2)).toBe('45.00')
      }
      expect(await revisions()).toHaveLength(1)
    })

    it('replace swaps the values, add sums them', async () => {
      await save('45', '30', { note: 'khach Lisa' })
      await save('50', '0', { mode: 'replace' })
      const added = await save('1.25', '2', { mode: 'add', note: 'ca toi' })
      expect(added).toMatchObject({ status: 'SAVED', previous: { cashAmount: '50.00' } })
      const [entry] = await entries()
      expect(entry.cashAmount.toFixed(2)).toBe('51.25')
      expect(entry.cardAmount.toFixed(2)).toBe('2.00')
      expect(entry.note).toBe('khach Lisa\nca toi')
      expect(await revisions()).toHaveLength(3)
    })

    it('refuses a sum above the limit and leaves the day alone', async () => {
      await save('9999', '0')
      expect(await save('1', '0', { mode: 'add' })).toEqual({
        status: 'REJECTED',
        code: 'INVALID_AMOUNT',
      })
      expect((await entries())[0].cashAmount.toFixed(2)).toBe('9999.00')
    })

    it.each([
      ['2027-06-16', 'FUTURE_DATE'],
      ['2025-12-31', 'DATE_TOO_OLD'],
      ['2027-02-30', 'INVALID_DATE'],
    ])('refuses %s as %s', async (workDate, code) => {
      expect(await save('1', '1', { workDate })).toEqual({ status: 'REJECTED', code })
    })

    it('a day off has no money and tips can still follow', async () => {
      expect(await markDayOff({ ...day(), mode: 'create' })).toMatchObject({ status: 'SAVED' })
      expect(await save('0', '0')).toMatchObject({ status: 'CONFLICT' })
      await save('20', '0', { mode: 'add' })
      expect((await entries())[0]).toMatchObject({ isDayOff: false })
      expect(await markDayOff({ ...day(), mode: 'create' })).toMatchObject({ status: 'CONFLICT' })
      await markDayOff({ ...day(), mode: 'replace' })
      const [entry] = await entries()
      expect(entry.isDayOff).toBe(true)
      expect(entry.cashAmount.isZero()).toBe(true)
    })

    it('does not overwrite, add to or delete a day that changed since it was shown', async () => {
      await save('75', '0')
      const shown = { cashAmount: '75.00', cardAmount: '0.00', isDayOff: false, note: null }
      await save('90', '0', { mode: 'replace' }) // meanwhile, through the link
      const conflict = { status: 'CONFLICT', entry: expect.anything() }
      expect(await save('50', '0', { mode: 'replace', expected: shown })).toEqual(conflict)
      expect(await save('50', '0', { mode: 'add', expected: shown })).toEqual(conflict)
      expect(await save('50', '0', { mode: 'replace', expected: null })).toEqual(conflict)
      expect(await deleteEntry(day({ expected: shown }))).toEqual(conflict)
      expect((await entries())[0].cashAmount.toFixed(2)).toBe('90.00')

      const seenNow = { ...shown, cashAmount: '90.00' }
      expect(await save('50', '0', { mode: 'replace', expected: seenNow })).toMatchObject({
        status: 'SAVED',
      })
      await deleteEntry(day())
      expect(await save('1', '0', { mode: 'replace', expected: seenNow })).toEqual({
        status: 'CONFLICT',
        entry: null,
      })
    })

    it('limits notes to 500 characters, also when adding joins two', async () => {
      const tooLong = { status: 'REJECTED', code: 'NOTE_TOO_LONG' }
      expect(await save('1', '0', { note: 'a'.repeat(501) })).toEqual(tooLong)
      // An emoji is one character, as Postgres counts
      expect(await save('1', '0', { note: '\u{1F485}'.repeat(500) })).toMatchObject({
        status: 'SAVED',
      })
      expect(await save('1', '0', { mode: 'add', note: 'b' })).toEqual(tooLong)
      expect((await entries())[0].cashAmount.toFixed(2)).toBe('1.00')
    })

    it('stores notes Postgres would refuse, cleaned', async () => {
      await save('1', '0', { note: ' hi\u0000 \uD83D ok ' })
      expect((await entries())[0].note).toBe('hi  ok')
      await save('1', '0', { mode: 'replace', note: '' })
      expect((await entries())[0].note).toBeNull()
    })

    it('uses the local day around the spring clock change', async () => {
      // 2027-03-14, 11:30 PM daylight time in Chicago
      const now = new Date('2027-03-15T04:30:00Z')
      expect(await save('1', '0', { now, workDate: '2027-03-15' })).toEqual({
        status: 'REJECTED',
        code: 'FUTURE_DATE',
      })
      await save('1', '0', { now, workDate: '2027-03-14' })
      expect((await entries())[0].workDate).toEqual(workDateToDb('2027-03-14'))
    })

    it('deleting keeps the history and frees the day', async () => {
      await save('45', '30')
      expect(await deleteEntry(day())).toMatchObject({
        status: 'DELETED',
        previous: { cashAmount: '45.00' },
      })
      expect(await entries()).toHaveLength(0)
      const history = await revisions()
      expect(history).toHaveLength(2)
      expect(history[1].after).toBeNull()
      expect(await deleteEntry(day())).toEqual({ status: 'NOT_FOUND' })
      expect(await save('1', '0')).toMatchObject({ status: 'SAVED' })
    })
  })

  describe('at the same moment', () => {
    it('saves one of ten different creates and reports the rest as conflicts', async () => {
      const results = await Promise.all(
        Array.from({ length: 10 }, (_, i) => save(String(i + 1), '0'))
      )
      const statuses = results.map((result) => result.status)
      expect(statuses.filter((status) => status === 'SAVED')).toHaveLength(1)
      expect(statuses.filter((status) => status === 'CONFLICT')).toHaveLength(9)
      expect(await entries()).toHaveLength(1)
      expect(await revisions()).toHaveLength(1)
    })

    it('loses none of ten adds and writes each one down', async () => {
      await save('0', '0')
      await Promise.all(Array.from({ length: 10 }, () => save('1.10', '0.01', { mode: 'add' })))
      const [entry] = await entries()
      expect(entry.cashAmount.toFixed(2)).toBe('11.00')
      expect(entry.cardAmount.toFixed(2)).toBe('0.10')
      const amounts = (await revisions()).map(
        (revision) => (revision.after as { cashAmount: string }).cashAmount
      )
      expect(new Set(amounts).size).toBe(11)
    })

    it('applies one text once, even twice in parallel or on another day', async () => {
      const actor: TipEntryActor = { source: 'SMS', smsMessageId: await createSms() }
      const results = await Promise.all([
        save('10', '0', { actor, mode: 'add' }),
        save('10', '0', { actor, mode: 'add' }),
        save('10', '0', { actor, mode: 'add', workDate: '2027-06-14' }),
      ])
      expect(results.map((result) => result.status).sort()).toEqual([
        'ALREADY_APPLIED',
        'ALREADY_APPLIED',
        'SAVED',
      ])
      expect(await entries()).toHaveLength(1)
      expect((await entries())[0].cashAmount.toFixed(2)).toBe('10.00')
    })
  })

  describe('texts', () => {
    it('recognizes a handled text even after the salons or the log changed', async () => {
      const actor: TipEntryActor = { source: 'SMS', smsMessageId: await createSms() }
      await save('45', '30', { actor })
      await prisma.tipWorkplace.create({ data: { tipLogId, name: 'Second' } })
      expect(await save('45', '30', { actor })).toMatchObject({ status: 'ALREADY_APPLIED' })

      const spouse = await enroll(organizationId, (await createClient(organizationId)).id)
      if (spouse.status !== 'ENROLLED') throw new Error(spouse.status)
      expect(await save('45', '30', { actor, tipLogId: spouse.tipLog.id })).toMatchObject({
        status: 'ALREADY_APPLIED',
        entry: { tipLogId },
      })
    })

    it('refuses a text of another organization', async () => {
      const foreign = await prisma.tipSmsMessage.create({
        data: {
          organizationId: (await createOrg()).id,
          direction: 'INBOUND',
          phone: PHONE,
          body: '1',
        },
      })
      const actor: TipEntryActor = { source: 'SMS', smsMessageId: foreign.id }
      expect(await save('1', '0', { actor })).toEqual({
        status: 'REJECTED',
        code: 'SMS_MESSAGE_NOT_FOUND',
      })
      expect(await entries()).toHaveLength(0)
    })

    it('refuses a text that Ella sent itself', async () => {
      const smsMessageId = await createSms()
      await prisma.tipSmsMessage.update({
        where: { id: smsMessageId },
        data: { direction: 'OUTBOUND' },
      })
      expect(await save('1', '0', { actor: { source: 'SMS', smsMessageId } })).toEqual({
        status: 'REJECTED',
        code: 'SMS_MESSAGE_NOT_FOUND',
      })
    })
  })

  describe('STOP', () => {
    const phone = PHONE
    const other = '+17135550199'
    const optedOutAt = async () =>
      (await prisma.tipLog.findUniqueOrThrow({ where: { id: tipLogId } })).optedOutAt
    const changePhone = (next: string) =>
      updateTipLogSettings({ organizationId, tipLogId, actor: TECH, settings: { phone: next } })

    it('covers everyone on the phone, in this organization only, until START', async () => {
      const outsideOrg = (await createOrg()).id
      const outside = await enroll(outsideOrg, (await createClient(outsideOrg)).id)
      await recordTipOptOut({ organizationId, phone })
      const first = await optedOutAt()
      expect(first).toBeInstanceOf(Date)
      await recordTipOptOut({ organizationId, phone })
      expect(await optedOutAt()).toEqual(first)

      const spouse = await enroll(organizationId, (await createClient(organizationId)).id)
      expect(spouse).toMatchObject({ status: 'ENROLLED', tipLog: { optedOutAt: first } })
      if (outside.status !== 'ENROLLED') throw new Error(outside.status)
      expect(await prisma.tipLog.findUnique({ where: { id: outside.tipLog.id } })).toMatchObject({
        optedOutAt: null,
      })

      await clearTipOptOut({ organizationId, phone })
      expect(
        await prisma.tipLog.count({ where: { organizationId, NOT: { optedOutAt: null } } })
      ).toBe(0)
    })

    it('is remembered when the log leaves the phone and comes back', async () => {
      await recordTipOptOut({ organizationId, phone })
      await changePhone(other)
      expect(await optedOutAt()).toBeNull()
      await changePhone(phone)
      expect(await optedOutAt()).toBeInstanceOf(Date)
    })

    it('is not missed when it arrives between reading the status and saving the log', async () => {
      const fresh = (await createClient(organizationId)).id
      let stopping: Promise<unknown> = Promise.resolve()
      await prisma.$transaction(async (tx) => {
        const current = await lockAndReadTipOptOut(tx, { organizationId, phone })
        expect(current).toBeNull()
        stopping = recordTipOptOut({ organizationId, phone })
        await new Promise((resolve) => setTimeout(resolve, 200))
        await tx.tipLog.create({
          data: {
            organizationId,
            clientId: fresh,
            phone,
            displayName: 'Lan Tran',
            timezone: 'America/Chicago',
            accessToken: randomUUID(),
            optedOutAt: current,
          },
        })
      })
      await stopping
      expect(
        (await prisma.tipLog.findUniqueOrThrow({ where: { clientId: fresh } })).optedOutAt
      ).toBeInstanceOf(Date)
    })
  })

  describe('locked year', () => {
    const lockYear = (year: number) =>
      prisma.tipYear.create({ data: { tipLogId, year, lockedAt: new Date() } })

    it('blocks saving, days off and deleting in that year only', async () => {
      await save('45', '30')
      await lockYear(2027)
      const locked = { status: 'REJECTED', code: 'YEAR_LOCKED' }
      expect(await save('1', '0', { mode: 'replace' })).toEqual(locked)
      expect(await markDayOff({ ...day(), mode: 'replace' })).toEqual(locked)
      expect(await deleteEntry(day())).toEqual(locked)
      expect(await save('1', '0', { workDate: '2026-12-31' })).toMatchObject({ status: 'SAVED' })
    })

    it('makes a save wait for a lock in progress and then obey it', async () => {
      let release = () => {}
      const held = new Promise<void>((resolve) => (release = resolve))
      let locked = () => {}
      const lockTaken = new Promise<void>((resolve) => (locked = resolve))
      const locking = prisma.$transaction(async (tx) => {
        await lockTipYear(tx, tipLogId, 2027, 'exclusive')
        locked()
        await held
        await tx.tipYear.create({ data: { tipLogId, year: 2027, lockedAt: new Date() } })
      })
      await lockTaken
      const saving = save('1', '0')
      await new Promise((resolve) => setTimeout(resolve, 200))
      release()
      await locking
      expect(await saving).toEqual({ status: 'REJECTED', code: 'YEAR_LOCKED' })
    })
  })

  describe('boundaries', () => {
    it('treats ids of another organization as missing', async () => {
      const otherOrg = (await createOrg()).id
      const outsider = { organizationId: otherOrg }
      const missing = { status: 'REJECTED', code: 'TIP_LOG_NOT_FOUND' }
      await save('45', '30')
      expect(await save('1', '0', { ...outsider, mode: 'replace' })).toEqual(missing)
      expect(await deleteEntry(day(outsider))).toEqual(missing)
      expect(await enroll(otherOrg, clientId)).toEqual({ status: 'CLIENT_NOT_FOUND' })

      const foreignLog = { ...outsider, tipLogId, actor: TECH }
      const notFound = { status: 'NOT_FOUND' }
      expect(await rotateTipLogToken(foreignLog)).toEqual(notFound)
      expect(await pauseTipLog(foreignLog)).toEqual(notFound)
      expect(await resumeTipLog(foreignLog)).toEqual(notFound)
      expect(await acceptTipLog({ ...foreignLog, source: 'PORTAL', phone: PHONE })).toEqual(
        notFound
      )
      expect(await updateTipLogSettings({ ...foreignLog, settings: { language: 'EN' } })).toEqual(
        notFound
      )
    })

    it("refuses another tech's workplace", async () => {
      const other = await enroll(organizationId, (await createClient(organizationId)).id)
      if (other.status !== 'ENROLLED') throw new Error(other.status)
      const foreign = await prisma.tipWorkplace.findFirstOrThrow({
        where: { tipLogId: other.tipLog.id },
      })
      expect(await save('1', '0', { workplaceId: foreign.id })).toEqual({
        status: 'REJECTED',
        code: 'WORKPLACE_NOT_FOUND',
      })
      // The database refuses it too
      await expect(
        prisma.tipEntry.create({
          data: {
            organizationId,
            tipLogId,
            workplaceId: foreign.id,
            workDate: workDateToDb(TODAY),
            source: 'STAFF',
          },
        })
      ).rejects.toMatchObject({ code: 'P2003' })
    })

    it('asks which salon when there are two, and closes left salons for new days', async () => {
      await save('45', '30')
      const second = await prisma.tipWorkplace.create({ data: { tipLogId, name: 'Second' } })
      expect(await save('1', '0')).toEqual({ status: 'REJECTED', code: 'WORKPLACE_REQUIRED' })
      expect(await save('1', '0', { workplaceId: second.id })).toMatchObject({ status: 'SAVED' })

      await prisma.tipWorkplace.update({ where: { id: workplaceId }, data: { isActive: false } })
      const left = { workplaceId, mode: 'replace' }
      expect(await save('2', '0', left)).toMatchObject({ status: 'SAVED' })
      expect(await save('2', '0', { ...left, workDate: '2027-06-14' })).toEqual({
        status: 'REJECTED',
        code: 'WORKPLACE_INACTIVE',
      })
    })

    it('allows one default workplace and protects a workplace that has tips', async () => {
      await expect(
        prisma.tipWorkplace.create({ data: { tipLogId, isDefault: true } })
      ).rejects.toMatchObject({ code: 'P2002' })
      await save('45', '30')
      await expect(
        prisma.tipWorkplace.delete({ where: { id: workplaceId } })
      ).rejects.toMatchObject({ code: 'P2003' })
    })

    it('still lets a client with a full tip log be deleted', async () => {
      const actor: TipEntryActor = { source: 'SMS', smsMessageId: await createSms() }
      await save('45', '30', { actor })
      await prisma.client.delete({ where: { id: clientId } })
      expect(await prisma.tipLog.count({ where: { id: tipLogId } })).toBe(0)
      expect(await entries()).toHaveLength(0)
      expect(await revisions()).toHaveLength(0)
      expect(await prisma.tipSmsMessage.count({ where: { organizationId } })).toBe(0)
    })
  })

  describe('enrollment and settings', () => {
    it('enrolls once even when asked twice at the same time', async () => {
      const fresh = (await createClient(organizationId)).id
      const results = await Promise.all([
        enroll(organizationId, fresh),
        enroll(organizationId, fresh),
      ])
      expect(results.map((result) => result.status).sort()).toEqual([
        'ALREADY_ENROLLED',
        'ENROLLED',
      ])
      const log = await prisma.tipLog.findUniqueOrThrow({
        where: { clientId: fresh },
        include: { workplaces: true },
      })
      expect(log).toMatchObject({ status: 'INVITED', consentAt: null, displayName: 'Lan Tran' })
      expect(log.accessToken).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(log.workplaces).toMatchObject([{ isDefault: true, name: null }])
    })

    it('does not enroll a business client', async () => {
      const business = (await createClient(organizationId, 'BUSINESS')).id
      expect(await enroll(organizationId, business)).toEqual({ status: 'CLIENT_NOT_FOUND' })
    })

    it('activates at once when the tech asked to join', async () => {
      const result = await enrollTipLog({
        organizationId,
        clientId: (await createClient(organizationId)).id,
        timezone: 'America/Chicago',
        consentSource: 'SMS',
        actor: TECH,
      })
      expect(result).toMatchObject({
        status: 'ENROLLED',
        tipLog: { status: 'ACTIVE', consentSource: 'SMS', consentAt: expect.any(Date) },
      })
    })

    it.each([
      [{ phone: '123' }, 'INVALID_PHONE'],
      [{ timezone: 'Texas' }, 'INVALID_TIMEZONE'],
      [{ reminderTime: '21:01' }, 'INVALID_REMINDER_TIME'],
      [{ reminderTime: '07:59' }, 'INVALID_REMINDER_TIME'],
      [{ reminderTime: '8:30' }, 'INVALID_REMINDER_TIME'],
      [{ displayName: '  ' }, 'INVALID_NAME'],
    ])('refuses settings %j', async (settings, code) => {
      const log = { organizationId, tipLogId, actor: TECH }
      expect(await updateTipLogSettings({ ...log, settings })).toEqual({
        status: 'REJECTED',
        code,
      })
    })

    it('keeps the first consent, and a new phone must agree again', async () => {
      const log = { organizationId, tipLogId, actor: TECH }
      const first = await acceptTipLog({ ...log, source: 'PORTAL', phone: PHONE })
      const again = await acceptTipLog({ ...log, source: 'SMS', phone: PHONE })
      expect(again).toEqual(first)

      const old = await prisma.tipLog.findUniqueOrThrow({ where: { id: tipLogId } })
      const moved = await updateTipLogSettings({ ...log, settings: { phone: '713-555-0199' } })
      expect(moved).toMatchObject({
        status: 'UPDATED',
        tipLog: { phone: '+17135550199', status: 'INVITED', consentAt: null, consentSource: null },
      })
      // The old link may be in the hands of a stranger
      expect(await prisma.tipLog.findUnique({ where: { accessToken: old.accessToken } })).toBeNull()
      expect(await acceptTipLog({ ...log, source: 'PORTAL', phone: PHONE })).toEqual({
        status: 'PHONE_CHANGED',
      })
      expect(
        (await prisma.tipLog.findUniqueOrThrow({ where: { id: tipLogId } })).consentAt
      ).toBeNull()
    })

    it('resumes without inventing a consent and never undoes STOP', async () => {
      const log = { organizationId, tipLogId, actor: TECH }
      await pauseTipLog(log)
      expect(await resumeTipLog(log)).toMatchObject({ tipLog: { status: 'INVITED' } })

      await prisma.tipLog.update({ where: { id: tipLogId }, data: { optedOutAt: NOW } })
      await pauseTipLog(log)
      expect(await acceptTipLog({ ...log, source: 'PORTAL', phone: PHONE })).toMatchObject({
        tipLog: { status: 'PAUSED', optedOutAt: NOW },
      })
      expect(await resumeTipLog(log)).toMatchObject({
        tipLog: { status: 'ACTIVE', optedOutAt: NOW },
      })
    })

    it.each(['08:00', '21:00'])('accepts a reminder at %s', async (reminderTime) => {
      const log = { organizationId, tipLogId, actor: TECH }
      expect(await updateTipLogSettings({ ...log, settings: { reminderTime } })).toMatchObject({
        tipLog: { reminderTime },
      })
    })

    it('copes with a client name cut in the middle of an emoji', async () => {
      const client = await prisma.client.create({
        data: { name: 'x'.repeat(119) + '\u{1F485}\u{1F485}', phone: PHONE, organizationId },
      })
      expect(await enroll(organizationId, client.id)).toMatchObject({
        tipLog: { displayName: 'x'.repeat(119) + '\u{1F485}' },
      })
    })

    it('replaces the link', async () => {
      const before = await prisma.tipLog.findUniqueOrThrow({ where: { id: tipLogId } })
      await rotateTipLogToken({ organizationId, tipLogId, actor: TECH })
      expect(
        await prisma.tipLog.findUnique({ where: { accessToken: before.accessToken } })
      ).toBeNull()
    })
  })

  describe('activity log', () => {
    it('shows what staff did without amounts, phone numbers, reasons or links', async () => {
      const actor: TipEntryActor = { source: 'STAFF', staffId, reason: 'Tech typed 12345 twice' }
      const log = { organizationId, tipLogId, actor: { type: 'STAFF', staffId } as const }
      await save('876.54', '321.09', { actor })
      await deleteEntry(day({ actor }))
      await updateTipLogSettings({
        ...log,
        settings: { phone: '+17135550199', reminderTime: '20:00' },
      })
      const rotated = await rotateTipLogToken(log)
      if (rotated.status !== 'UPDATED') throw new Error(rotated.status)

      const logs = await prisma.activityLog.findMany({ where: { organizationId } })
      expect(logs.map((row) => row.action).sort()).toEqual([
        'tip_log.enrolled',
        'tip_log.entry_corrected',
        'tip_log.entry_deleted',
        'tip_log.link_rotated',
        'tip_log.phone_changed',
        'tip_log.settings_updated',
      ])
      expect(logs.every((row) => row.category === 'TIP_LOG' && row.clientId === clientId)).toBe(
        true
      )
      const written = JSON.stringify(
        logs.map(({ summary, metadata, targetLabel }) => ({ summary, metadata, targetLabel }))
      )
      for (const secret of [
        '876',
        '321',
        '5550147',
        '5550199',
        '12345',
        rotated.tipLog.accessToken,
      ]) {
        expect(written).not.toContain(secret)
      }
      expect(await revisions()).toMatchObject([
        { actorStaffId: staffId, reason: 'Tech typed 12345 twice', source: 'STAFF' },
        { actorStaffId: staffId, after: null },
      ])
    })

    it('needs a reason from staff and stays quiet about the tech logging', async () => {
      const actor: TipEntryActor = { source: 'STAFF', staffId, reason: ' ' }
      expect(await save('1', '0', { actor })).toEqual({
        status: 'REJECTED',
        code: 'INVALID_REASON',
      })
      await save('1', '0')
      const logs = await prisma.activityLog.findMany({ where: { organizationId } })
      expect(logs.map((row) => row.action)).toEqual(['tip_log.enrolled'])
    })
  })
})
