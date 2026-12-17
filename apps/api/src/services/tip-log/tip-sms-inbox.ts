/**
 * Receives a text to the tip number: stores it and wakes up the job that
 * answers it. Nothing is read or answered here, so the webhook stays fast.
 */
import { createHash } from 'node:crypto'
import { Prisma } from '@ella/db'
import { prisma } from '../../lib/db'
import { forEachLimited } from '../../lib/for-each-limited'
import { inngest } from '../../lib/inngest'
import { isValidPhoneNumber } from '../sms/twilio-client'
import { cleanText, truncateText } from './tip-text-input'

const MAX_BODY_LENGTH = 1600
/** Long enough for the normal way: event, AI and reply */
const WAITING_AFTER_MS = 2 * 60 * 1000
const MAX_WAITING_TEXTS = 1000
const REQUEST_AT_ONCE = 10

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

/**
 * Asks again for texts that nobody handled, because an event got lost or the job
 * gave up. Once per phone: one run handles all texts of a phone, oldest first.
 */
export async function requestWaitingTipTexts(now: Date = new Date()): Promise<number> {
  const messages = await prisma.tipSmsMessage.findMany({
    where: {
      direction: 'INBOUND',
      processedAt: null,
      createdAt: { lt: new Date(now.getTime() - WAITING_AFTER_MS) },
    },
    // Latest first: texts that can never be handled must not keep out new ones
    orderBy: { createdAt: 'desc' },
    take: MAX_WAITING_TEXTS,
    select: { id: true, organizationId: true, phone: true },
  })
  const byPhone = new Map(
    messages.map((message) => [tipPhoneKey(message.organizationId, message.phone), message])
  )
  let requested = 0
  await forEachLimited([...byPhone.values()], REQUEST_AT_ONCE, async (message) => {
    if (await requestTipSmsProcessing(message)) requested += 1
  })
  return requested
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
