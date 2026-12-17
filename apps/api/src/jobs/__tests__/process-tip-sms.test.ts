import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ process: vi.fn() }))

vi.mock('../../lib/inngest', () => ({
  inngest: {
    createFunction: vi.fn((config, trigger, handler) => ({ config, trigger, handler })),
  },
}))
vi.mock('../../services/tip-log/tip-sms-processing', () => ({ processOldestTipSms: mocks.process }))

import { processTipSmsJob } from '../process-tip-sms'

const job = processTipSmsJob as unknown as {
  config: { retries: number; concurrency: { limit: number; key: string } }
  trigger: { event: string }
  handler: (input: object) => Promise<{ handled: number }>
}
const step = { run: vi.fn((_id: string, work: () => unknown) => work()) }
const run = (attempt = 0) =>
  job.handler({ event: { data: { messageId: 'm1', phoneKey: 'key' } }, step, attempt })

describe('processTipSmsJob', () => {
  beforeEach(() => vi.clearAllMocks())

  it('runs one at a time per phone', () => {
    expect(job.trigger.event).toBe('tip-sms/received')
    expect(job.config.concurrency).toEqual({ limit: 1, key: 'event.data.phoneKey' })
  })

  it('handles every waiting text in its own step', async () => {
    mocks.process.mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockResolvedValue(false)
    expect(await run()).toEqual({ handled: 2 })
    const ids = step.run.mock.calls.map(([id]) => id)
    expect(new Set(ids).size).toBe(3)
  })

  it('stops after a fixed number of texts', async () => {
    mocks.process.mockResolvedValue(true)
    expect((await run()).handled).toBe(20)
  })

  it('gives up only on the last attempt', async () => {
    mocks.process.mockResolvedValue(false)
    await run(job.config.retries - 1)
    expect(mocks.process).toHaveBeenLastCalledWith({ messageId: 'm1', isLastAttempt: false })
    await run(job.config.retries)
    expect(mocks.process).toHaveBeenLastCalledWith({ messageId: 'm1', isLastAttempt: true })
  })
})
