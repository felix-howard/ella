/**
 * Tip Reminder Job
 * Every 15 minutes: hands over texts to the tip number that nobody handled yet,
 * then sends the reminders that are due.
 *
 * Reminders go to real people, so they stay off until TIP_LOG_REMINDERS_ENABLED
 * is "true". Texts that came in are answered either way.
 *
 * Only in production: the job runs by itself, and a computer of a developer can
 * hold keys and a database with which it would text real people.
 */
import { config } from '../lib/config'
import { inngest } from '../lib/inngest'
import {
  findDueReminders,
  REMINDER_RUN_EVERY_MINUTES,
} from '../services/tip-log/tip-reminder-selection'
import { sendReminders } from '../services/tip-log/tip-reminder-sending'
import { requestWaitingTipTexts } from '../services/tip-log/tip-sms-inbox'

/** One step per group keeps each request to the API short */
const REMINDERS_PER_STEP = 50

export const sendTipRemindersJob = inngest.createFunction(
  { id: 'send-tip-reminders', retries: 2, concurrency: { limit: 1 } },
  { cron: `*/${REMINDER_RUN_EVERY_MINUTES} * * * *` },
  async ({ step }) => {
    if (config.nodeEnv !== 'production') return { skipped: 'NOT_PRODUCTION' }
    const waitingTexts = await step.run('request-waiting-texts', () => requestWaitingTipTexts())
    const total = { waitingTexts, sent: 0, skipped: 0, failed: 0 }
    if (!config.tipLog.remindersEnabled) return total

    const due = await step.run('find-due-reminders', () => findDueReminders(new Date()))
    for (let start = 0; start < due.length; start += REMINDERS_PER_STEP) {
      const run = await step.run(`send-reminders-from-${start}`, () =>
        sendReminders(due.slice(start, start + REMINDERS_PER_STEP))
      )
      total.sent += run.sent
      total.skipped += run.skipped
      total.failed += run.failed
    }
    if (total.failed > 0) {
      console.error(`[TipLog] ${total.failed} of ${due.length} reminders could not be sent`)
    }
    return total
  }
)
