import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const gemini = vi.hoisted(() => ({ generateContent: vi.fn() }))

vi.mock('@google/generative-ai', () => ({
  GoogleGenerativeAI: class {
    getGenerativeModel() {
      return { generateContent: gemini.generateContent }
    }
  },
}))

vi.mock('../../../lib/config', () => ({
  config: {
    ai: {
      geminiApiKey: 'test-key',
      isConfigured: true,
      model: 'test-model',
      fallbackModels: [],
      maxRetries: 1,
      retryDelayMs: 0,
    },
  },
}))

import { generateJsonContent } from '../gemini-client'

/** Not JSON, and it holds words that must never reach the logs */
const PRIVATE_REPLY = 'khach Lisa cho 20, mat 45 the 30 — not json at all'

const replyWith = (text: string) => {
  gemini.generateContent.mockResolvedValue({ response: { text: () => text } })
}

describe('generateJsonContent with isPrivate', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    gemini.generateContent.mockReset()
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    errorSpy.mockRestore()
  })

  it('does not log the response text when parsing fails', async () => {
    replyWith(PRIVATE_REPLY)

    const result = await generateJsonContent('prompt', undefined, { isPrivate: true })

    expect(result.success).toBe(false)
    expect(errorSpy).toHaveBeenCalledTimes(1)
    const logged = errorSpy.mock.calls.flat().join(' ')
    expect(logged).toContain('[hidden]')
    expect(logged).not.toContain('Lisa')
    expect(logged).not.toContain('mat 45')
    expect(logged).not.toContain('khach')
  })

  it('still logs a preview of the response when not private', async () => {
    replyWith(PRIVATE_REPLY)

    const result = await generateJsonContent('prompt')

    expect(result.success).toBe(false)
    const logged = errorSpy.mock.calls.flat().join(' ')
    expect(logged).toContain('khach Lisa cho 20')
    expect(logged).not.toContain('[hidden]')
  })

  it('returns parsed data for a private reply that is valid JSON, with nothing logged', async () => {
    replyWith('{"intent":"DAY_OFF","date":null}')

    const result = await generateJsonContent<{ intent: string }>('prompt', undefined, {
      isPrivate: true,
    })

    expect(result).toMatchObject({ success: true, data: { intent: 'DAY_OFF' } })
    expect(errorSpy).not.toHaveBeenCalled()
  })
})
