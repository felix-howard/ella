import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
}))

vi.mock('../../../lib/config', () => ({
  config: {
    twilio: {
      isConfigured: true,
      accountSid: 'AC_test',
      authToken: 'auth_test',
      phoneNumber: '+15550000000',
      webhookBaseUrl: '',
    },
  },
}))

vi.mock('twilio', () => ({
  default: vi.fn(() => ({
    messages: {
      create: mocks.create,
    },
  })),
}))

import { sendSms } from '../twilio-client'

describe('twilio MMS send', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('does not retry media sends because provider create is not idempotent', async () => {
    mocks.create.mockRejectedValue(new Error('temporary provider failure https://signed.example.com/image.png'))

    const result = await sendSms({
      to: '+15551234567',
      body: '',
      mediaUrl: ['https://signed.example.com/image.png'],
    })

    expect(mocks.create).toHaveBeenCalledTimes(1)
    expect(result).toEqual({
      success: false,
      error: 'temporary provider failure [REDACTED_URL]',
    })
  })
})

describe('twilio SMS options', () => {
  const text = { to: '+15551234567', body: 'Hello' }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('sends from the office number and retries unless told otherwise', async () => {
    mocks.create.mockRejectedValueOnce(new Error('timeout')).mockResolvedValue({ sid: 'SM1' })
    expect((await sendSms(text)).success).toBe(true)
    expect(mocks.create).toHaveBeenCalledTimes(2)
    expect(mocks.create).toHaveBeenLastCalledWith(expect.objectContaining({ from: '+15550000000' }))
  })

  it('uses the given number and does not retry when retries are off', async () => {
    mocks.create.mockRejectedValue(new Error('timeout'))
    const result = await sendSms({ ...text, from: '+15559999999', maxRetries: 0 })
    expect(result.success).toBe(false)
    expect(mocks.create).toHaveBeenCalledTimes(1)
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ from: '+15559999999' }))
  })
})
