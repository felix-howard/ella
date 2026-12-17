/** Address and fields of a request from Twilio, needed to check its signature */
import type { Context } from 'hono'
import { validateTwilioSignature } from '../../services/sms'

export function getWebhookRequestUrl(
  c: Context,
  forwardedProto: string,
  forwardedHost: string
): string {
  const requestUrl = new URL(c.req.url)
  return `${forwardedProto}://${forwardedHost}${requestUrl.pathname}${requestUrl.search}`
}

/** The form fields, or null when the request was not signed by Twilio */
export async function readSignedTwilioForm(c: Context): Promise<Record<string, unknown> | null> {
  const protocol = c.req.header('x-forwarded-proto') || 'http'
  const host = c.req.header('x-forwarded-host') || c.req.header('host') || 'localhost:3002'
  const form = await c.req.parseBody()
  const { valid } = validateTwilioSignature(
    getWebhookRequestUrl(c, protocol, host),
    form as Record<string, string>,
    c.req.header('X-Twilio-Signature') || ''
  )
  return valid ? form : null
}
