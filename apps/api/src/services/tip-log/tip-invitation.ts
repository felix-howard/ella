/**
 * The text with which staff send a tech the personal link: an invitation as long
 * as the tech has not agreed to texts, afterwards only the link.
 */
import type { Prisma, TipLog } from '@ella/db'
import { prisma } from '../../lib/db'
import { lockTipLogRow } from './tip-locks'
import { logTipLogActivity } from './tip-log-service'
import { lockAndReadTipOptOut } from './tip-opt-out'
import { toPlainName } from './tip-sms-format'
import { tipLogUrl } from './tip-sms-recording'
import { deliverTipSms, queueTipSms } from './tip-sms-sender'
import { MAX_SMS_NAME_LENGTH, renderTipReply } from './tip-sms-templates'

const MAX_OFFICE_NAME_LENGTH = 40
/** People who have not agreed yet must not be texted again and again */
const RESEND_AFTER_MS = 24 * 60 * 60 * 1000
/** Counts every link to that phone: a new link must not be a way around the rule above */
const MAX_INVITATIONS_PER_PHONE = 2

export type TipInvitationProblem =
  | 'NO_TIP_NUMBER'
  | 'PAUSED'
  | 'OPTED_OUT'
  | 'SENT_RECENTLY'
  | 'TOO_MANY_INVITATIONS'
  | 'PHONE_CHANGED'

export type SendTipInvitationResult =
  | { status: 'SENT' | 'FAILED' | 'NOT_FOUND' }
  | { status: 'REJECTED'; code: TipInvitationProblem }

export interface LastTipInvitation {
  sentAt: Date
  status: 'SENT' | 'DELIVERED' | 'FAILED'
  /** When the same link may be sent again; null when that is possible now */
  retryAt: Date | null
}

function deliveryStatus(twilioStatus: string | null): LastTipInvitation['status'] {
  if (twilioStatus === 'delivered') return 'DELIVERED'
  return /^(failed|undelivered)/.test(twilioStatus ?? '') ? 'FAILED' : 'SENT'
}

/** Last time staff sent the current link to the current phone */
export async function findLastTipInvitation(
  tipLog: Pick<TipLog, 'id' | 'organizationId' | 'phone' | 'accessToken'>,
  now: Date,
  db: Prisma.TransactionClient = prisma
): Promise<LastTipInvitation | null> {
  const message = await db.tipSmsMessage.findFirst({
    where: {
      organizationId: tipLog.organizationId,
      tipLogId: tipLog.id,
      phone: tipLog.phone,
      direction: 'OUTBOUND',
      body: { contains: tipLog.accessToken },
      OR: ['invite', 'newLink'].map((template) => ({
        result: { path: ['template'], equals: template },
      })),
    },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true, twilioStatus: true },
  })
  if (!message) return null
  const status = deliveryStatus(message.twilioStatus)
  const retryAt = new Date(message.createdAt.getTime() + RESEND_AFTER_MS)
  return {
    sentAt: message.createdAt,
    status,
    retryAt: status === 'FAILED' || retryAt <= now ? null : retryAt,
  }
}

/** Invitations of the last 24 hours to a phone, whoever of the techs on it they were for */
async function countRecentInvitations(
  tx: Prisma.TransactionClient,
  { organizationId, phone }: Pick<TipLog, 'organizationId' | 'phone'>,
  now: Date
): Promise<number> {
  const messages = await tx.tipSmsMessage.findMany({
    where: {
      organizationId,
      phone,
      direction: 'OUTBOUND',
      createdAt: { gt: new Date(now.getTime() - RESEND_AFTER_MS) },
      result: { path: ['template'], equals: 'invite' },
    },
    select: { twilioStatus: true },
  })
  return messages.filter(({ twilioStatus }) => deliveryStatus(twilioStatus) !== 'FAILED').length
}

export async function sendTipInvitation(input: {
  organizationId: string
  tipLogId: string
  staffId: string
}): Promise<SendTipInvitationResult> {
  const { organizationId, tipLogId, staffId } = input
  const rejected = (code: TipInvitationProblem) => ({ status: 'REJECTED', code }) as const

  const found = await prisma.tipLog.findFirst({
    where: { id: tipLogId, organizationId },
    select: { phone: true, organization: { select: { name: true, tipPhoneNumber: true } } },
  })
  if (!found) return { status: 'NOT_FOUND' }
  const { phone, organization } = found
  if (!organization.tipPhoneNumber) return rejected('NO_TIP_NUMBER')

  const queued = await prisma.$transaction(async (tx) => {
    // The phone lock comes first and keeps out a STOP until the text is stored
    const optedOutAt = await lockAndReadTipOptOut(tx, { organizationId, phone })
    if (!(await lockTipLogRow(tx, organizationId, tipLogId)))
      return { status: 'NOT_FOUND' } as const
    const tipLog = await tx.tipLog.findFirstOrThrow({ where: { id: tipLogId, organizationId } })
    if (tipLog.phone !== phone) return rejected('PHONE_CHANGED')
    if (optedOutAt) return rejected('OPTED_OUT')
    if (tipLog.status === 'PAUSED') return rejected('PAUSED')
    const now = new Date()
    const last = await findLastTipInvitation(tipLog, now, tx)
    if (last?.retryAt) return rejected('SENT_RECENTLY')
    if (
      !tipLog.consentAt &&
      (await countRecentInvitations(tx, tipLog, now)) >= MAX_INVITATIONS_PER_PHONE
    ) {
      return rejected('TOO_MANY_INVITATIONS')
    }

    const person = toPlainName(tipLog.displayName, MAX_SMS_NAME_LENGTH)
    const url = tipLogUrl(tipLog.accessToken)
    const reply = tipLog.consentAt
      ? renderTipReply(tipLog.language, 'newLink', person, url)
      : renderTipReply(
          tipLog.language,
          'invite',
          toPlainName(organization.name, MAX_OFFICE_NAME_LENGTH),
          person,
          url
        )
    const messageId = await queueTipSms(tx, { organizationId, tipLogId, phone, reply })
    return { status: 'QUEUED', messageId, tipLog } as const
  })
  if (queued.status !== 'QUEUED') return queued

  const { messageId, tipLog } = queued
  await deliverTipSms(messageId)
  const sent = await prisma.tipSmsMessage.findUnique({
    where: { id: messageId },
    select: { twilioStatus: true },
  })
  if (deliveryStatus(sent?.twilioStatus ?? null) === 'FAILED') return { status: 'FAILED' }

  const isInvitation = !tipLog.consentAt
  await logTipLogActivity(
    tipLog,
    { type: 'STAFF', staffId },
    isInvitation ? 'INVITATION_SENT' : 'LINK_SENT',
    isInvitation ? 'Sent a tip log invitation' : 'Sent the tip log link'
  )
  return { status: 'SENT' }
}
