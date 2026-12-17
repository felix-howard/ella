/**
 * Joining by texting TIP. Only a phone that belongs to exactly one individual
 * client gets a tip log; everybody else gets one and the same answer, so that
 * nobody can find out who is a client. Never creates a client.
 */
import type { Prisma, TipLog } from '@ella/db'
import { prisma } from '../../lib/db'
import { acceptTipLog, enrollTipLog } from './tip-log-service'
import { timezoneForState } from './tip-us-timezones'

/** Given to the client record that Ella creates for an unknown caller */
const PLACEHOLDER_CLIENT_NAME = 'New Caller'

interface TipSignUp {
  organizationId: string
  /** E.164 */
  phone: string
}

const isPlaceholder: Prisma.ClientWhereInput = {
  name: PLACEHOLDER_CLIENT_NAME,
  source: { in: ['INCOMING_SMS', 'INCOMING_CALL'] },
}

/** People who can have a tip log: not companies, not callers nobody has identified */
export const canHaveTipLog = {
  clientType: 'INDIVIDUAL',
  NOT: isPlaceholder,
} satisfies Prisma.ClientWhereInput

/** Client phones are stored as +1XXXXXXXXXX; older records may lack the prefix */
export function storedPhoneForms(phone: string): string[] {
  const digits = phone.replace(/\D/g, '')
  return /^1\d{10}$/.test(digits) ? [phone, digits, digits.slice(1)] : [phone]
}

/** Null when staff have to look at it: no client, several clients, or a log on another phone */
export async function signUpByText({ organizationId, phone }: TipSignUp): Promise<TipLog | null> {
  const clients = await prisma.client.findMany({
    where: {
      organizationId,
      phone: { in: storedPhoneForms(phone) },
      ...canHaveTipLog,
    },
    select: { id: true },
    take: 2,
  })
  if (clients.length !== 1) return null

  const organization = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { state: true },
  })
  const result = await enrollTipLog({
    organizationId,
    clientId: clients[0].id,
    phone,
    timezone: timezoneForState(organization?.state),
    consentSource: 'SMS',
    actor: { type: 'TECH' },
  })
  if (result.status !== 'ENROLLED' && result.status !== 'ALREADY_ENROLLED') return null
  return agreeByText(result.tipLog, phone)
}

/** Records the consent of an enrolled tech; null when the log is on another phone by now */
export async function agreeByText(tipLog: TipLog, phone: string): Promise<TipLog | null> {
  const result = await acceptTipLog({
    organizationId: tipLog.organizationId,
    tipLogId: tipLog.id,
    actor: { type: 'TECH' },
    source: 'SMS',
    phone,
  })
  return result.status === 'UPDATED' ? result.tipLog : null
}
