/**
 * Twilio Client Wrapper
 * Provides SMS sending capabilities with retry logic and error handling
 */
import Twilio from 'twilio'
import { config } from '../../lib/config'

// Twilio client singleton
let twilioClient: Twilio.Twilio | null = null

/** Twilio refuses a text with a longer validity (error 21624) */
const MAX_VALID_SECONDS = 36_000

/**
 * Get or create Twilio client instance
 */
export function getTwilioClient(): Twilio.Twilio {
  if (!config.twilio.isConfigured) {
    throw new Error('Twilio is not configured. Missing environment variables.')
  }

  if (!twilioClient) {
    twilioClient = Twilio(config.twilio.accountSid, config.twilio.authToken)
  }

  return twilioClient
}

/**
 * Check if Twilio is configured and available
 */
export function isTwilioConfigured(): boolean {
  return config.twilio.isConfigured
}

export interface SendSmsOptions {
  to: string
  body: string
  mediaUrl?: string[]
  statusCallback?: string
  /** Sending number, when it is not the main office number */
  from?: string
  /**
   * Extra attempts after an unknown error (default 2, none with media). Use 0 when
   * a text must not arrive twice: after a timeout Twilio may already have sent it.
   */
  maxRetries?: number
  /** Twilio drops the text when it could not be sent within this time (default and most: 10 hours) */
  validForSeconds?: number
}

export interface SendSmsResult {
  success: boolean
  sid?: string
  error?: string
  status?: string
}

function sanitizeTwilioErrorMessage(message: string): string {
  return message.replace(/https?:\/\/[^\s"'<>]+/g, '[REDACTED_URL]')
}

/**
 * Send SMS message via Twilio
 * Includes retry logic for transient failures
 */
export async function sendSms(options: SendSmsOptions): Promise<SendSmsResult> {
  if (!config.twilio.isConfigured) {
    console.warn('[Twilio] Not configured - SMS will not be sent')
    return { success: false, error: 'TWILIO_NOT_CONFIGURED' }
  }

  const client = getTwilioClient()
  const maxRetries = options.maxRetries ?? (options.mediaUrl?.length ? 0 : 2)
  let lastError: Error | null = null

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      // Auto-set statusCallback if webhook base URL is configured
      const statusCallback = options.statusCallback ||
        (config.twilio.webhookBaseUrl ? `${config.twilio.webhookBaseUrl}/webhooks/twilio/status` : undefined)

      const message = await client.messages.create({
        to: options.to,
        from: options.from ?? config.twilio.phoneNumber,
        body: options.body,
        ...(options.mediaUrl?.length ? { mediaUrl: options.mediaUrl } : {}),
        ...(options.validForSeconds
          ? { validityPeriod: Math.min(options.validForSeconds, MAX_VALID_SECONDS) }
          : {}),
        statusCallback,
      })

      return {
        success: true,
        sid: message.sid,
        status: message.status,
      }
    } catch (error) {
      lastError = error as Error
      const errorCode = (error as { code?: number })?.code

      // Don't retry on certain error codes (invalid number, etc.)
      const twilioMessage = (error as { message?: string })?.message
      if (
        errorCode === 21211 || // Invalid 'To' phone number
        errorCode === 21614 || // 'To' number not verified
        errorCode === 21408 || // Permission to send SMS not enabled
        errorCode === 21610 || // Attempt to send to unsubscribed recipient
        errorCode === 21612 || // 'To' phone number not a valid mobile number (landline)
        errorCode === 21408    // Permission to send SMS not enabled
      ) {
        return {
          success: false,
          error: `TWILIO_ERROR_${errorCode}:${sanitizeTwilioErrorMessage(twilioMessage || 'Unknown error')}`,
        }
      }

      // Retry on transient failures
      if (attempt < maxRetries) {
        const delay = Math.pow(2, attempt) * 500 // Exponential backoff
        await new Promise((resolve) => setTimeout(resolve, delay))
      }
    }
  }

  return {
    success: false,
    error: lastError?.message ? sanitizeTwilioErrorMessage(lastError.message) : 'TWILIO_SEND_FAILED',
  }
}

/**
 * Validate phone number format (basic E.164 check)
 */
export function isValidPhoneNumber(phone: string): boolean {
  // E.164 format: +[country code][number], 10-15 digits total
  const e164Regex = /^\+[1-9]\d{9,14}$/
  return e164Regex.test(phone)
}

/**
 * Format phone number to E.164 if possible
 * Assumes US number if no country code
 */
export function formatPhoneToE164(phone: string): string {
  // Remove all non-digit characters except leading +
  let cleaned = phone.replace(/[^\d+]/g, '')

  // If no +, assume US and add +1
  if (!cleaned.startsWith('+')) {
    // Remove leading 1 if present for US numbers
    if (cleaned.startsWith('1') && cleaned.length === 11) {
      cleaned = cleaned.substring(1)
    }
    // Add +1 for US
    if (cleaned.length === 10) {
      cleaned = '+1' + cleaned
    }
  }

  return cleaned
}
