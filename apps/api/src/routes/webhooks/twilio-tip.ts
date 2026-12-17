/**
 * Twilio webhooks of the tip number: received texts and delivery reports.
 * Separate from the client inbox; nothing here creates messages, actions or clients.
 */
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { checkRateLimit, getClientIp } from '../../middleware/rate-limiter'
import { generateTwimlResponse } from '../../services/sms'
import { findTipOrganization, receiveTipSms } from '../../services/tip-log/tip-sms-inbox'
import { updateTipSmsStatus } from '../../services/tip-log/tip-sms-sender'
import { readSignedTwilioForm } from './twilio-signed-request'

const MAX_BODY_BYTES = 64 * 1024
const REJECTED_PER_MINUTE = 60

const twilioTipWebhookRoute = new Hono()

/** An empty answer: replies are sent by the job, not by this response */
const emptyTwiml = (c: Context) =>
  c.text(generateTwimlResponse(), 200, { 'Content-Type': 'application/xml' })

/**
 * Only requests without a valid signature are limited. In the evening hundreds
 * of techs answer within a minute through a few Twilio addresses, and a text
 * refused here would be lost for good.
 */
function rejectUnsigned(c: Context) {
  const isWithinLimit = checkRateLimit(
    `twilio-tip-unsigned:${getClientIp(c)}`,
    60_000,
    REJECTED_PER_MINUTE
  )
  return isWithinLimit ? c.text('Forbidden', 403) : c.text('Rate limit exceeded', 429)
}

/** POST /webhooks/twilio/tip-sms - a text to the tip number */
twilioTipWebhookRoute.post('/tip-sms', bodyLimit({ maxSize: MAX_BODY_BYTES }), async (c) => {
  const form = await readSignedTwilioForm(c)
  if (!form) return rejectUnsigned(c)

  const organization = await findTipOrganization(form.To)
  if (!organization) {
    console.warn('[TipLog] Received a text for a number that is not a tip number')
    return emptyTwiml(c)
  }
  // A database error becomes a 500 on purpose: Twilio then reports the text as not delivered
  await receiveTipSms(organization, form)
  return emptyTwiml(c)
})

/** POST /webhooks/twilio/tip-status?messageId= - delivery report of a text we sent */
twilioTipWebhookRoute.post('/tip-status', bodyLimit({ maxSize: MAX_BODY_BYTES }), async (c) => {
  const form = await readSignedTwilioForm(c)
  if (!form) return rejectUnsigned(c)

  const messageId = c.req.query('messageId')
  const isUpdated = messageId ? await updateTipSmsStatus(messageId, form) : false
  return c.json({ received: true, processed: isUpdated })
})

export { twilioTipWebhookRoute }
