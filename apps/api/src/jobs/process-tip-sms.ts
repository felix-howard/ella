/**
 * Tip Text Job
 * Reads and answers texts to the tip number.
 *
 * One step handles one text completely, and only one step per phone runs at a
 * time, so texts of a phone are handled in the order they came in. Every run
 * takes the oldest waiting text: a retry or a lost event cannot change the order.
 */
import { inngest } from '../lib/inngest'
import { processOldestTipSms } from '../services/tip-log/tip-sms-processing'

const RETRIES = 3
/** More waiting texts than this are left to the runs of their own events */
const MAX_TEXTS_PER_RUN = 20

export const processTipSmsJob = inngest.createFunction(
  {
    id: 'process-tip-sms',
    retries: RETRIES,
    concurrency: { limit: 1, key: 'event.data.phoneKey' },
  },
  { event: 'tip-sms/received' },
  async ({ event, step, attempt }) => {
    let handled = 0
    while (handled < MAX_TEXTS_PER_RUN) {
      const didHandle = await step.run(`handle-text-${handled}`, () =>
        processOldestTipSms({
          messageId: event.data.messageId as string,
          isLastAttempt: attempt >= RETRIES,
        })
      )
      if (!didHandle) break
      handled++
    }
    return { handled }
  }
)
