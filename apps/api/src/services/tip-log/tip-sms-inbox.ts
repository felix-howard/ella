/**
 * Receives a text to the tip number: stores it and wakes up the job that
 * answers it. Nothing is read or answered here, so the webhook stays fast.
 */
import { createHash } from 'node:crypto'
import { Prisma } from '@ella/db'
import { prisma } from '../../lib/db'
import { inngest } from '../../lib/inngest'
import { isValidPhoneNumber } from '../sms/twilio-client'
import { cleanText, truncateText } from './tip-text-input'

const MAX_BODY_LENGTH = 1600

export interface TipOrganization {
  id: string
  isActive: boolean
}

/** The organization whose tip number this is; null for every other number */
export async function findTipOrganization(to: unknown): Promise<TipOrganization | null> {
  if (typeof to !== 'string' || !to) return null
  return prisma.organization.findUnique({
    where: { tipPhoneNumber: to },
    select: { id: true, isActive: true },
  })
}

/** Same phone, same key: its texts are handled one at a time. The number itself stays in Ella. */
export function tipPhoneKey(organizationId: string, phone: string): string {
  return createHash('sha256').update(`${organizationId}:${phone}`).digest('hex')
}

/**
 * Asks for this text to be handled. Failing is not fatal: the text stays
 * unprocessed and can be requested again at any time, also more than once.
 */
export async function requestTipSmsProcessing(message: {
  id: string
  organizationId: string
  phone: string
}): Promise<boolean> {
  try {
    await inngest.send({
      name: 'tip-sms/received',
      data: {
        messageId: message.id,
        phoneKey: tipPhoneKey(message.organizationId, message.phone),
      },
    })
    return true
  } catch (error) {
    const reason = error instanceof Error ? error.name : 'unknown'
    console.error(`[TipLog] Text ${message.id} is stored but waits for processing: ${reason}`)
    return false
  }
}

export type ReceiveTipSmsResult = 'RECEIVED' | 'DUPLICATE' | 'IGNORED'

/** `form` are the fields of a Twilio request whose signature was checked */
export async function receiveTipSms(
  organization: TipOrganization,
  form: Record<string, unknown>
): Promise<ReceiveTipSmsResult> {
  const { MessageSid: twilioSid, From: phone } = form
  const isComplete = typeof twilioSid === 'string' && twilioSid && typeof phone === 'string'
  // Short codes and senders with a name cannot be a tech's phone
  if (!organization.isActive || !isComplete || !isValidPhoneNumber(phone)) {
    console.warn('[TipLog] Ignored a text: inactive organization or no usable sender')
    return 'IGNORED'
  }

  const mediaCount = Number.parseInt(String(form.NumMedia ?? '0'), 10) || 0
  const body = typeof form.Body === 'string' ? cleanText(form.Body) : ''
  let message: { id: string; organizationId: string; phone: string }
  try {
    message = await prisma.tipSmsMessage.create({
      data: {
        organizationId: organization.id,
        direction: 'INBOUND',
        phone,
        body: truncateText(body, MAX_BODY_LENGTH),
        twilioSid,
        ...(mediaCount > 0 ? { result: { mediaCount } } : {}),
      },
      select: { id: true, organizationId: true, phone: true },
    })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return 'DUPLICATE'
    }
    // The original error can quote the text
    throw new Error('A tip text could not be stored')
  }
  await requestTipSmsProcessing(message)
  return 'RECEIVED'
}
