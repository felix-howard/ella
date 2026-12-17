import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requestWaiting: vi.fn(),
  findDue: vi.fn(),
  send: vi.fn(),
  findSummaries: vi.fn(),
  sendSummaries: vi.fn(),
  findSignatures: vi.fn(),
  sendSignatures: vi.fn(),
  config: { nodeEnv: 'production', tipLog: { remindersEnabled: true } },
}))

vi.mock('../../lib/config', () => ({ config: mocks.config }))
vi.mock('../../lib/inngest', () => ({
  inngest: {
    createFunction: vi.fn((config, trigger, handler) => ({ config, trigger, handler })),
  },
}))
vi.mock('../../services/tip-log/tip-sms-inbox', () => ({
  requestWaitingTipTexts: mocks.requestWaiting,
}))
vi.mock('../../services/tip-log/tip-reminder-selection', () => ({
  findDueReminders: mocks.findDue,
  REMINDER_RUN_EVERY_MINUTES: 15,
}))
vi.mock('../../services/tip-log/tip-monthly-summary', () => ({
  findDueSummaries: mocks.findSummaries,
  sendSummaries: mocks.sendSummaries,
}))
vi.mock('../../services/tip-log/tip-signature-reminder', () => ({
  findDueSignatureReminders: mocks.findSignatures,
  sendSignatureReminders: mocks.sendSignatures,
}))
vi.mock('../../services/tip-log/tip-reminder-sending', () => ({ sendReminders: mocks.send }))

import { sendTipRemindersJob } from '../send-tip-reminders'

const job = sendTipRemindersJob as unknown as {
  config: { concurrency: { limit: number } }
  trigger: { cron: string }
  handler: (input: object) => Promise<object>
}
const step = { run: vi.fn((_id: string, work: () => unknown) => work()) }

describe('tip reminder job', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.config.nodeEnv = 'production'
    mocks.config.tipLog.remindersEnabled = true
    mocks.requestWaiting.mockResolvedValue(2)
    mocks.findDue.mockResolvedValue([])
    mocks.findSummaries.mockResolvedValue([])
    mocks.findSignatures.mockResolvedValue([])
    mocks.sendSignatures.mockResolvedValue({ sent: 1, skipped: 0, failed: 0 })
    mocks.sendSummaries.mockImplementation(async (ids: string[]) => ({
      sent: ids.length,
      skipped: 0,
      failed: 0,
    }))
    mocks.send.mockImplementation(async (ids: string[]) => ({
      sent: ids.length - 1,
      skipped: 0,
      failed: 1,
    }))
  })

  it('runs every 15 minutes, one run at a time', () => {
    expect(job.trigger.cron).toBe('*/15 * * * *')
    expect(job.config.concurrency.limit).toBe(1)
  })

  it.each(['development', 'test', 'staging'])(
    'does nothing on a server in %s mode',
    async (env) => {
      mocks.config.nodeEnv = env
      expect(await job.handler({ step })).toEqual({ skipped: 'NOT_PRODUCTION' })
      expect(step.run).not.toHaveBeenCalled()
    }
  )

  it('answers waiting texts but reminds nobody while switched off', async () => {
    mocks.config.tipLog.remindersEnabled = false
    expect(await job.handler({ step })).toEqual({ waitingTexts: 2, sent: 0, skipped: 0, failed: 0 })
    expect(mocks.requestWaiting).toHaveBeenCalledTimes(1)
    expect(mocks.findDue).not.toHaveBeenCalled()
    expect(mocks.send).not.toHaveBeenCalled()
    expect(mocks.findSummaries).not.toHaveBeenCalled()
    expect(mocks.sendSummaries).not.toHaveBeenCalled()
    expect(mocks.findSignatures).not.toHaveBeenCalled()
    expect(mocks.sendSignatures).not.toHaveBeenCalled()
  })

  it('sends texts about signing before it looks for the reminders of the day', async () => {
    mocks.findSignatures.mockResolvedValue(['log-1'])
    expect(await job.handler({ step })).toMatchObject({ sent: 1 })
    expect(mocks.sendSignatures).toHaveBeenCalledWith(['log-1'])
    const [sent] = mocks.sendSignatures.mock.invocationCallOrder
    expect(sent).toBeLessThan(mocks.findDue.mock.invocationCallOrder[0])
  })

  it('sends in groups with a step of its own for each', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const ids = Array.from({ length: 120 }, (_, index) => `log-${index}`)
    mocks.findDue.mockResolvedValue(ids)
    mocks.findSummaries.mockResolvedValue(ids.slice(0, 60))
    expect(await job.handler({ step })).toEqual({
      waitingTexts: 2,
      sent: 177,
      skipped: 0,
      failed: 3,
    })
    expect(mocks.send.mock.calls.map(([group]) => group.length)).toEqual([50, 50, 20])
    expect(mocks.send.mock.calls.flatMap(([group]) => group)).toEqual(ids)
    expect(mocks.sendSummaries.mock.calls.map(([group]) => group.length)).toEqual([50, 10])
    expect(logged).toHaveBeenCalledWith('[TipLog] 3 of 180 reminders could not be sent')
    const names = step.run.mock.calls.map(([name]) => name)
    expect(new Set(names).size).toBe(names.length)
  })
})
