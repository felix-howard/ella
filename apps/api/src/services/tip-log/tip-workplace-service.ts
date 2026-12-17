/** The salons of a tip log. Each salon gets its own totals, because each one files its own 1099. */
import { prisma } from '../../lib/db'
import { lockTipLogRow } from './tip-locks'
import { logTipLogActivity, type TipLogTarget } from './tip-log-service'
import { MAX_NAME_LENGTH } from './tip-log-settings'
import { MAX_OPTIONS } from './tip-sms-questions'
import { cleanText, textLength } from './tip-text-input'

export type TipWorkplaceProblem =
  | 'INVALID_NAME'
  | 'DUPLICATE_NAME'
  | 'TOO_MANY_WORKPLACES'
  | 'LAST_WORKPLACE'

export type TipWorkplaceResult =
  | { status: 'UPDATED' }
  | { status: 'NOT_FOUND' }
  | { status: 'REJECTED'; code: TipWorkplaceProblem }

const rejected = (code: TipWorkplaceProblem) => ({ status: 'REJECTED', code }) as const

function normalizeName(name: string): string | null {
  const cleaned = cleanText(name)
  return cleaned && textLength(cleaned) <= MAX_NAME_LENGTH ? cleaned : null
}

const isSameName = (a: string | null, b: string) => a?.toLowerCase() === b.toLowerCase()

export async function addTipWorkplace(
  input: TipLogTarget & { name: string }
): Promise<TipWorkplaceResult> {
  const { organizationId, tipLogId, actor } = input
  const name = normalizeName(input.name)
  if (!name) return rejected('INVALID_NAME')

  const result = await prisma.$transaction(async (tx) => {
    if (!(await lockTipLogRow(tx, organizationId, tipLogId)))
      return { status: 'NOT_FOUND' } as const
    const workplaces = await tx.tipWorkplace.findMany({ where: { tipLogId } })
    if (workplaces.some((workplace) => isSameName(workplace.name, name))) {
      return rejected('DUPLICATE_NAME')
    }
    // More could not be offered as an answer by text
    if (workplaces.filter(({ isActive }) => isActive).length >= MAX_OPTIONS) {
      return rejected('TOO_MANY_WORKPLACES')
    }
    const { id } = await tx.tipWorkplace.create({ data: { tipLogId, name } })
    const tipLog = await tx.tipLog.findFirstOrThrow({ where: { id: tipLogId, organizationId } })
    return { status: 'UPDATED', workplaceId: id, tipLog } as const
  })
  if (result.status !== 'UPDATED') return result
  await logTipLogActivity(result.tipLog, actor, 'WORKPLACE_ADDED', 'Added a salon to a tip log', {
    workplaceId: result.workplaceId,
  })
  return { status: 'UPDATED' }
}

/** Closing a salon keeps its tips; it only takes no new days */
export async function updateTipWorkplace(
  input: TipLogTarget & {
    workplaceId: string
    name?: string
    isActive?: boolean
    /** Leaves a salon that already has a name as it is */
    onlyIfUnnamed?: boolean
  }
): Promise<TipWorkplaceResult> {
  const { organizationId, tipLogId, workplaceId, isActive, actor } = input
  const name = input.name === undefined ? undefined : normalizeName(input.name)
  if (name === null) return rejected('INVALID_NAME')

  const result = await prisma.$transaction(async (tx) => {
    if (!(await lockTipLogRow(tx, organizationId, tipLogId)))
      return { status: 'NOT_FOUND' } as const
    const workplaces = await tx.tipWorkplace.findMany({
      where: { tipLogId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    })
    const current = workplaces.find(({ id }) => id === workplaceId)
    if (!current) return { status: 'NOT_FOUND' } as const

    if (input.onlyIfUnnamed && current.name) return { status: 'UNCHANGED' } as const

    const others = workplaces.filter(({ id }) => id !== workplaceId)
    const activeOthers = others.filter((other) => other.isActive)
    if (name && others.some((other) => isSameName(other.name, name))) {
      return rejected('DUPLICATE_NAME')
    }
    const isClosing = isActive === false && current.isActive
    if (isClosing && activeOthers.length === 0) return rejected('LAST_WORKPLACE')
    if (isActive && !current.isActive && activeOthers.length >= MAX_OPTIONS) {
      return rejected('TOO_MANY_WORKPLACES')
    }

    const hasChanged =
      (name !== undefined && name !== current.name) ||
      (isActive !== undefined && isActive !== current.isActive)
    if (!hasChanged) return { status: 'UNCHANGED' } as const

    const movesDefault = isClosing && current.isDefault
    await tx.tipWorkplace.update({
      where: { id: workplaceId },
      data: { name, isActive, ...(movesDefault ? { isDefault: false } : {}) },
    })
    // Only one default is allowed at any moment, so the new one comes second
    if (movesDefault) {
      await tx.tipWorkplace.update({
        where: { id: activeOthers[0].id },
        data: { isDefault: true },
      })
    }
    const tipLog = await tx.tipLog.findFirstOrThrow({ where: { id: tipLogId, organizationId } })
    return { status: 'UPDATED', tipLog } as const
  })
  if (result.status === 'UNCHANGED') return { status: 'UPDATED' }
  if (result.status !== 'UPDATED') return result
  await logTipLogActivity(
    result.tipLog,
    actor,
    'WORKPLACE_UPDATED',
    'Updated a salon of a tip log',
    { workplaceId, ...(isActive === undefined ? {} : { isActive }) }
  )
  return { status: 'UPDATED' }
}
