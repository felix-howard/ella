/**
 * Texts from the tip number. A text is first stored as `pending` and then sent
 * at most once: when in doubt it is lost, never sent twice.
 */
import type { Prisma } from '@ella/db'
import { config } from '../../lib/config'
import { prisma } from '../../lib/db'
import { sendSms } from '../sms/twilio-client'
import { recordTipOptOut } from './tip-opt-out'
import type { TipReply } from './tip-sms-templates'

/** Twilio refuses: this phone has said STOP to this number */
const TWILIO_OPTED_OUT = '21610'
/** Nothing changes after these; late "sent" reports are ignored */
const FINAL_STATUSES = ['delivered', 'undelivered', 'failed']
/**
 * Without a SID "failed" is only what we know: after a timeout Twilio may have
 * sent the text anyway, and its report is then the truth.
 */
const isFinal = {
  twilioSid: { not: null },
  OR: FINAL_STATUSES.map((status) => ({ twilioStatus: { startsWith: status } })),
}

/**
 * Stores a text to be sent. The caller has checked, under the phone lock, that
 * the phone has not opted out.
 */
export async function queueTipSms(
  tx: Prisma.TransactionClient,
  message: {
    organizationId: string
    tipLogId: string | null
    phone: string
    reply: TipReply
    /** The text this one answers */
    replyToId?: string
  }
): Promise<string> {
  const { reply, replyToId, ...target } = message
  const { id } = await tx.tipSmsMessage.create({
    data: {
      ...target,
      direction: 'OUTBOUND',
      body: reply.body,
      twilioStatus: 'pending',
      result: { template: reply.template, ...(replyToId ? { replyToId } : {}) },
    },
    select: { id: true },
  })
  return id
}

function statusCallback(messageId: string): string | undefined {
  if (!config.twilio.webhookBaseUrl) return undefined
  const url = new URL('/webhooks/twilio/tip-status', config.twilio.webhookBaseUrl)
  url.searchParams.set('messageId', messageId)
  return url.toString()
}

/**
 * Sends a stored text. Calling it again for the same text does nothing.
 * `validForSeconds` is for texts that are useless or not allowed later on.
 */
export async function deliverTipSms(
  messageId: string,
  { validForSeconds }: { validForSeconds?: number } = {}
): Promise<void> {
  const message = await prisma.tipSmsMessage.findFirst({
    where: { id: messageId, direction: 'OUTBOUND', twilioStatus: 'pending' },
    select: {
      organizationId: true,
      phone: true,
      body: true,
      organization: { select: { tipPhoneNumber: true } },
    },
  })
  if (!message) return

  const claimed = await prisma.tipSmsMessage.updateMany({
    where: { id: messageId, twilioStatus: 'pending' },
    data: { twilioStatus: 'sending' },
  })
  if (claimed.count === 0) return

  const { organizationId, phone, organization } = message
  const finish = (data: { twilioStatus: string; twilioSid?: string }) =>
    // Twilio may already have reported a newer status
    prisma.tipSmsMessage.updateMany({ where: { id: messageId, twilioStatus: 'sending' }, data })

  if (!organization.tipPhoneNumber) {
    console.warn(`[TipLog] Text ${messageId} not sent: the organization has no tip number`)
    await finish({ twilioStatus: 'failed' })
    return
  }

  if (validForSeconds !== undefined && validForSeconds < 1) {
    console.warn(`[TipLog] Text ${messageId} not sent: too late`)
    await finish({ twilioStatus: 'failed' })
    return
  }

  const result = await sendSms({
    to: phone,
    // Never a messaging service: STOP would then also block the office number
    from: organization.tipPhoneNumber,
    body: message.body,
    statusCallback: statusCallback(messageId),
    // After a timeout the text may have gone out already
    maxRetries: 0,
    ...(validForSeconds === undefined ? {} : { validForSeconds }),
  })
  if (result.success) {
    await finish({ twilioStatus: result.status ?? 'queued', twilioSid: result.sid })
    return
  }

  // The message of Twilio can contain the phone number, so only its code is kept
  const code = /^TWILIO_ERROR_(\d+)/.exec(result.error ?? '')?.[1]
  console.warn(`[TipLog] Text ${messageId} not sent${code ? `: Twilio error ${code}` : ''}`)
  await finish({ twilioStatus: code ? `failed:${code}` : 'failed' })
  if (code === TWILIO_OPTED_OUT) await recordTipOptOut({ organizationId, phone })
}

/** `form` are the fields of a Twilio request whose signature was checked */
export async function updateTipSmsStatus(
  messageId: string,
  form: Record<string, unknown>
): Promise<boolean> {
  const { MessageSid: twilioSid, MessageStatus: status, ErrorCode: errorCode } = form
  if (typeof twilioSid !== 'string' || !twilioSid) return false
  if (typeof status !== 'string' || !/^[a-z_]{1,30}$/.test(status)) return false

  const hasErrorCode = typeof errorCode === 'string' && /^\d{1,10}$/.test(errorCode)
  const { count } = await prisma.tipSmsMessage.updateMany({
    where: {
      id: messageId,
      direction: 'OUTBOUND',
      OR: [{ twilioSid: null }, { twilioSid }],
      NOT: isFinal,
    },
    data: { twilioSid, twilioStatus: hasErrorCode ? `${status}:${errorCode}` : status },
  })
  return count > 0
}
