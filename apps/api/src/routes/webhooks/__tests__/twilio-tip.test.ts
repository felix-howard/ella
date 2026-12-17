import { createHmac } from 'node:crypto'
import { Hono } from 'hono'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  findOrganization: vi.fn(),
  receiveTipSms: vi.fn(),
  updateTipSmsStatus: vi.fn(),
  processIncomingMessage: vi.fn(),
}))

vi.mock('../../../lib/config', () => ({
  config: {
    twilio: { authToken: 'auth-token', phoneNumber: '+15550000000', webhookBaseUrl: '' },
    security: { trustProxyHeaders: false },
  },
}))
vi.mock('../../../lib/db', () => ({ prisma: {} }))
vi.mock('../../../services/tip-log/tip-sms-inbox', () => ({
  findTipOrganization: mocks.findOrganization,
  receiveTipSms: mocks.receiveTipSms,
}))
vi.mock('../../../services/tip-log/tip-sms-sender', () => ({
  updateTipSmsStatus: mocks.updateTipSmsStatus,
}))
vi.mock('../../../services/sms', async () => {
  const { validateTwilioSignature, generateTwimlResponse } =
    await import('../../../services/sms/webhook-handler')
  return {
    processIncomingMessage: mocks.processIncomingMessage,
    validateTwilioSignature,
    generateTwimlResponse,
  }
})
vi.mock('../../../services/voice', () => ({}))
vi.mock('../../../services/voice/voicemail-helpers', () => ({}))
vi.mock('../../../services/sms/mms-media-handler', () => ({}))
vi.mock('../../../services/sms/lead-inbound-handler', () => ({}))
vi.mock('../../../services/sms/tapback-reaction-handler', () => ({}))
vi.mock('../../../services/web-push', () => ({}))
vi.mock('../../../services/activity-tracker', () => ({}))
vi.mock('../../../services/realtime/message-publisher', () => ({}))

import { __resetRateLimitMapForTests } from '../../../middleware/rate-limiter'
import { twilioWebhookRoute } from '../twilio'
import { twilioTipWebhookRoute } from '../twilio-tip'

const app = new Hono()
app.route('/webhooks/twilio', twilioWebhookRoute)
app.route('/webhooks/twilio', twilioTipWebhookRoute)

const organization = { id: 'org_1', isActive: true }
const form = {
  MessageSid: 'SM1',
  From: '+17135550147',
  To: '+18786789996',
  Body: '45 30',
  NumMedia: '0',
}

function post(path: string, fields: Record<string, string>, signature?: string) {
  const url = `https://api.example.test/webhooks/twilio${path}`
  const sorted = Object.keys(fields)
    .sort()
    .map((key) => key + fields[key])
    .join('')
  const valid = createHmac('sha1', 'auth-token')
    .update(url + sorted)
    .digest('base64')
  return app.request(`/webhooks/twilio${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-Forwarded-Proto': 'https',
      'X-Forwarded-Host': 'api.example.test',
      'X-Twilio-Signature': signature ?? valid,
    },
    body: new URLSearchParams(fields).toString(),
  })
}

describe('tip number webhooks', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
    __resetRateLimitMapForTests()
    mocks.findOrganization.mockResolvedValue(organization)
    mocks.receiveTipSms.mockResolvedValue('RECEIVED')
    mocks.processIncomingMessage.mockResolvedValue({ success: true })
  })

  it('hands a signed text to the tip log and answers with empty TwiML', async () => {
    const response = await post('/tip-sms', form)
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toContain('application/xml')
    expect(await response.text()).not.toContain('<Message>')
    expect(mocks.receiveTipSms).toHaveBeenCalledWith(organization, expect.objectContaining(form))
  })

  it.each(['/tip-sms', '/tip-status?messageId=m1'])(
    'refuses a bad signature on %s',
    async (path) => {
      for (const signature of ['', 'bad', Buffer.alloc(20).toString('base64')]) {
        expect((await post(path, form, signature)).status).toBe(403)
      }
      expect(mocks.receiveTipSms).not.toHaveBeenCalled()
      expect(mocks.updateTipSmsStatus).not.toHaveBeenCalled()
    }
  )

  it('limits unsigned requests but never a signed text', async () => {
    const statuses = new Set<number>()
    for (let index = 0; index < 70; index++)
      statuses.add((await post('/tip-sms', form, 'bad')).status)
    expect(statuses).toEqual(new Set([403, 429]))
    for (let index = 0; index < 70; index++) {
      expect((await post('/tip-sms', form)).status).toBe(200)
    }
  })

  it('refuses an oversized body', async () => {
    const response = await post('/tip-sms', { ...form, Body: 'x'.repeat(70_000) })
    expect(response.status).toBe(413)
  })

  it('ignores a number that is not a tip number', async () => {
    mocks.findOrganization.mockResolvedValue(null)
    expect((await post('/tip-sms', form)).status).toBe(200)
    expect(mocks.receiveTipSms).not.toHaveBeenCalled()
    expect(mocks.processIncomingMessage).not.toHaveBeenCalled()
  })

  it('reports an error when the text could not be stored', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.receiveTipSms.mockRejectedValue(new Error('down'))
    expect((await post('/tip-sms', form)).status).toBe(500)
  })

  it('passes delivery reports on with the id of our text', async () => {
    mocks.updateTipSmsStatus.mockResolvedValue(true)
    const report = { MessageSid: 'SM2', MessageStatus: 'delivered' }
    const response = await post('/tip-status?messageId=m1', report)
    expect(await response.json()).toEqual({ received: true, processed: true })
    expect(mocks.updateTipSmsStatus).toHaveBeenCalledWith('m1', report)
    expect(await (await post('/tip-status', report)).json()).toMatchObject({ processed: false })
  })

  describe('a tip number that points at the office URL by mistake', () => {
    it('goes to the tip log, not to the client inbox, and the phone is not logged', async () => {
      expect((await post('/sms', form)).status).toBe(200)
      expect(mocks.receiveTipSms).toHaveBeenCalledTimes(1)
      expect(mocks.processIncomingMessage).not.toHaveBeenCalled()
      expect(JSON.stringify(vi.mocked(console.log).mock.calls)).not.toContain('5550147')
    })

    it('leaves texts to the office number alone', async () => {
      mocks.findOrganization.mockResolvedValue(null)
      await post('/sms', { ...form, To: '+15550000000' })
      expect(mocks.receiveTipSms).not.toHaveBeenCalled()
      expect(mocks.processIncomingMessage).toHaveBeenCalledWith(
        expect.objectContaining({ MessageSid: 'SM1', Body: '45 30' })
      )
    })
  })
})
