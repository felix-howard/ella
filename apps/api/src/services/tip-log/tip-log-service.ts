/**
 * A tech's tip log: enrollment, settings, personal link and consent to texts.
 *
 * Every function takes the organization and treats a log of another organization
 * as missing. Staff routes must also check client access (lib/org-scope) first.
 */
import { randomBytes } from 'node:crypto'
import { Prisma, type Language, type TipLog, type TipSource } from '@ella/db'
import { prisma } from '../../lib/db'
import { ACTIVITY_ACTIONS, ACTIVITY_TARGET_TYPES } from '../activity-actions'
import { logClientPortalActivity, logStaffActivity, logSystemActivity } from '../activity-log'
import { lockAndReadTipOptOut } from './tip-opt-out'
import {
  MAX_NAME_LENGTH,
  normalizeSettings,
  type TipLogSettings,
  type TipLogSettingsProblem,
} from './tip-log-settings'
import { cleanText, textLength, truncateText } from './tip-text-input'

const ACCESS_TOKEN_BYTES = 32

export type TipLogActor = { type: 'STAFF'; staffId: string } | { type: 'TECH' } | { type: 'SYSTEM' }

interface TipLogTarget {
  organizationId: string
  tipLogId: string
  actor: TipLogActor
}

type NotFound = { status: 'NOT_FOUND' }
type Rejected = { status: 'REJECTED'; code: TipLogSettingsProblem }

export type EnrollTipLogResult =
  | { status: 'ENROLLED' | 'ALREADY_ENROLLED'; tipLog: TipLog }
  | { status: 'CLIENT_NOT_FOUND' }
  | Rejected

export type UpdateTipLogResult = { status: 'UPDATED'; tipLog: TipLog } | NotFound

export function generateTipAccessToken(): string {
  return randomBytes(ACCESS_TOKEN_BYTES).toString('base64url')
}

async function logTipLogActivity(
  tipLog: TipLog,
  actor: TipLogActor,
  action: keyof typeof ACTIVITY_ACTIONS.TIP_LOG,
  summary: string,
  metadata?: Record<string, unknown>
): Promise<void> {
  const input = {
    organizationId: tipLog.organizationId,
    clientId: tipLog.clientId,
    action: ACTIVITY_ACTIONS.TIP_LOG[action],
    targetType: ACTIVITY_TARGET_TYPES.TIP_LOG,
    targetId: tipLog.id,
    targetLabel: tipLog.displayName,
    summary,
    metadata,
  }
  if (actor.type === 'STAFF') await logStaffActivity({ ...input, actorStaffId: actor.staffId })
  else if (actor.type === 'TECH') await logClientPortalActivity(input)
  else await logSystemActivity(input)
}

/**
 * Creates the log with its first workplace. Safe to repeat: an enrolled client
 * gets their existing log back, unchanged. Pass `consentSource` only when the
 * tech asked to join themselves; otherwise the log waits as INVITED.
 */
export async function enrollTipLog(input: {
  organizationId: string
  clientId: string
  timezone: string
  phone?: string
  displayName?: string
  language?: Language
  reminderTime?: string
  workplaceName?: string
  consentSource?: TipSource
  actor: TipLogActor
}): Promise<EnrollTipLogResult> {
  const { organizationId, clientId, consentSource, actor } = input
  const client = await prisma.client.findFirst({
    where: { id: clientId, organizationId, clientType: 'INDIVIDUAL' },
    select: { name: true, firstName: true, lastName: true, phone: true, language: true },
  })
  if (!client) return { status: 'CLIENT_NOT_FOUND' }

  const findExisting = () => prisma.tipLog.findFirst({ where: { clientId, organizationId } })
  const existing = await findExisting()
  if (existing) return { status: 'ALREADY_ENROLLED', tipLog: existing }

  const clientName = client.name || [client.firstName, client.lastName].filter(Boolean).join(' ')
  const settings = normalizeSettings({
    phone: input.phone ?? client.phone,
    displayName: input.displayName ?? truncateText(clientName, MAX_NAME_LENGTH),
    timezone: input.timezone,
    reminderTime: input.reminderTime,
  })
  if (!settings.ok) return { status: 'REJECTED', code: settings.code }
  const workplaceName = cleanText(input.workplaceName ?? '') || null
  if (workplaceName && textLength(workplaceName) > MAX_NAME_LENGTH) {
    return { status: 'REJECTED', code: 'INVALID_NAME' }
  }

  const phone = settings.data.phone!
  let tipLog: TipLog
  try {
    tipLog = await prisma.$transaction(async (tx) =>
      tx.tipLog.create({
        data: {
          organizationId,
          clientId,
          phone,
          // This phone may have said STOP earlier, for example for a spouse's log
          optedOutAt: await lockAndReadTipOptOut(tx, { organizationId, phone }),
          displayName: settings.data.displayName!,
          timezone: settings.data.timezone!,
          reminderTime: settings.data.reminderTime,
          language: input.language ?? client.language,
          accessToken: generateTipAccessToken(),
          ...(consentSource
            ? { status: 'ACTIVE' as const, consentAt: new Date(), consentSource }
            : {}),
          workplaces: { create: { name: workplaceName, isDefault: true } },
        },
      })
    )
  } catch (error) {
    // Someone else enrolled the same client a moment earlier
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const winner = await findExisting()
      if (winner) return { status: 'ALREADY_ENROLLED', tipLog: winner }
    }
    throw error
  }

  await logTipLogActivity(tipLog, actor, 'ENROLLED', 'Set up a tip log', {
    status: tipLog.status,
  })
  return { status: 'ENROLLED', tipLog }
}

/**
 * Reads the log under a row lock, so a change is always based on its latest state.
 * `prepare` runs before that lock, for locks that must come first.
 */
async function updateLockedTipLog(
  { organizationId, tipLogId }: Pick<TipLogTarget, 'organizationId' | 'tipLogId'>,
  decide: (current: TipLog) => Prisma.TipLogUncheckedUpdateInput | null,
  prepare?: (tx: Prisma.TransactionClient) => Promise<void>
): Promise<{ before: TipLog; after: TipLog; changed: boolean } | null> {
  return prisma.$transaction(async (tx) => {
    await prepare?.(tx)
    await tx.$queryRaw`
      SELECT "id" FROM "TipLog"
      WHERE "id" = ${tipLogId} AND "organizationId" = ${organizationId}
      FOR NO KEY UPDATE
    `
    const before = await tx.tipLog.findFirst({ where: { id: tipLogId, organizationId } })
    if (!before) return null
    const data = decide(before)
    if (!data) return { before, after: before, changed: false }
    const after = await tx.tipLog.update({ where: { id: before.id }, data })
    return { before, after, changed: true }
  })
}

/**
 * Changing the phone starts over: the person on the new number has not agreed to
 * texts yet, the STOP status is the one of the new number, and the link changes
 * because the old one may have gone to a wrong number.
 */
export async function updateTipLogSettings(
  input: TipLogTarget & { settings: TipLogSettings }
): Promise<UpdateTipLogResult | Rejected> {
  const settings = normalizeSettings(input.settings)
  if (!settings.ok) return { status: 'REJECTED', code: settings.code }

  const { organizationId } = input
  const { phone } = settings.data
  let changedFields: string[] = []
  let phoneOptedOutAt: Date | null = null
  const decide = (current: TipLog) => {
    const data: Prisma.TipLogUncheckedUpdateInput = { ...settings.data }
    changedFields = (Object.keys(settings.data) as (keyof TipLogSettings)[]).filter(
      (key) => settings.data[key] !== undefined && settings.data[key] !== current[key]
    )
    if (changedFields.length === 0) return null
    if (changedFields.includes('phone')) {
      data.consentAt = null
      data.consentSource = null
      data.optedOutAt = phoneOptedOutAt
      data.accessToken = generateTipAccessToken()
      if (current.status === 'ACTIVE') data.status = 'INVITED'
    }
    return data
  }
  const result = await updateLockedTipLog(input, decide, async (tx) => {
    if (phone) phoneOptedOutAt = await lockAndReadTipOptOut(tx, { organizationId, phone })
  })
  if (!result) return { status: 'NOT_FOUND' }

  if (changedFields.includes('phone')) {
    await logTipLogActivity(result.after, input.actor, 'PHONE_CHANGED', 'Changed the tip log phone')
  }
  const otherFields = changedFields.filter((field) => field !== 'phone')
  if (otherFields.length > 0) {
    await logTipLogActivity(
      result.after,
      input.actor,
      'SETTINGS_UPDATED',
      'Updated tip log settings',
      { changedFields: otherFields }
    )
  }
  return { status: 'UPDATED', tipLog: result.after }
}

/** Issues a new personal link; the old one stops working at once */
export async function rotateTipLogToken(input: TipLogTarget): Promise<UpdateTipLogResult> {
  const result = await updateLockedTipLog(input, () => ({ accessToken: generateTipAccessToken() }))
  if (!result) return { status: 'NOT_FOUND' }
  await logTipLogActivity(result.after, input.actor, 'LINK_ROTATED', 'Replaced the tip log link')
  return { status: 'UPDATED', tipLog: result.after }
}

/**
 * The tech agrees to recurring texts. Keeps the first consent when repeated.
 * Does not undo STOP (only START from the phone does) nor a pause by staff.
 * `phone` is the number the tech agreed for: if the log has moved to another
 * number meanwhile, that number has not consented.
 */
export async function acceptTipLog(
  input: TipLogTarget & { source: TipSource; phone: string }
): Promise<UpdateTipLogResult | { status: 'PHONE_CHANGED' }> {
  const result = await updateLockedTipLog(input, (current) => {
    if (current.consentAt || current.phone !== input.phone) return null
    return {
      consentAt: new Date(),
      consentSource: input.source,
      ...(current.status === 'INVITED' ? { status: 'ACTIVE' as const } : {}),
    }
  })
  if (!result) return { status: 'NOT_FOUND' }
  if (result.before.phone !== input.phone) return { status: 'PHONE_CHANGED' }
  if (result.changed) {
    await logTipLogActivity(result.after, input.actor, 'ACCEPTED', 'Agreed to tip log texts', {
      source: input.source,
    })
  }
  return { status: 'UPDATED', tipLog: result.after }
}

/** Stops texts only; the tech can still log tips */
export async function pauseTipLog(input: TipLogTarget): Promise<UpdateTipLogResult> {
  const result = await updateLockedTipLog(input, (current) =>
    current.status === 'PAUSED' ? null : { status: 'PAUSED' }
  )
  if (!result) return { status: 'NOT_FOUND' }
  if (result.changed) {
    await logTipLogActivity(result.after, input.actor, 'PAUSED', 'Paused a tip log')
  }
  return { status: 'UPDATED', tipLog: result.after }
}

/** Back to ACTIVE only with a consent on record, otherwise to INVITED */
export async function resumeTipLog(input: TipLogTarget): Promise<UpdateTipLogResult> {
  const result = await updateLockedTipLog(input, (current) =>
    current.status === 'PAUSED' ? { status: current.consentAt ? 'ACTIVE' : 'INVITED' } : null
  )
  if (!result) return { status: 'NOT_FOUND' }
  if (result.changed) {
    await logTipLogActivity(result.after, input.actor, 'RESUMED', 'Resumed a tip log')
  }
  return { status: 'UPDATED', tipLog: result.after }
}
