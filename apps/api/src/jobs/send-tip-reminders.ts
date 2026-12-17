/**
 * Tip Reminder Job
 * Every 15 minutes: hands over texts to the tip number that nobody handled yet,
 * then sends the evening reminders, the texts about last month, and in January the
 * texts about signing last year that are due.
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
import { findDueSummaries, sendSummaries } from '../services/tip-log/tip-monthly-summary'
import {
  findDueSignatureReminders,
  sendSignatureReminders,
} from '../services/tip-log/tip-signature-reminder'
import { sendReminders, type TipReminderRun } from '../services/tip-log/tip-reminder-sending'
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

    let found = 0
    const sendAll = async (
      name: string,
      due: string[],
      send: (tipLogIds: string[]) => Promise<TipReminderRun>
    ) => {
      found += due.length
      for (let start = 0; start < due.length; start += REMINDERS_PER_STEP) {
        const run = await step.run(`send-${name}-from-${start}`, () =>
          send(due.slice(start, start + REMINDERS_PER_STEP))
        )
        total.sent += run.sent
        total.skipped += run.skipped
        total.failed += run.failed
      }
    }
    // First, because it takes the place of the reminder of the day
    const toSign = await step.run('find-due-signatures', () =>
      findDueSignatureReminders(new Date())
    )
    await sendAll('signatures', toSign, (ids) => sendSignatureReminders(ids))
    const reminders = await step.run('find-due-reminders', () => findDueReminders(new Date()))
    await sendAll('reminders', reminders, (ids) => sendReminders(ids))
    const summaries = await step.run('find-due-summaries', () => findDueSummaries(new Date()))
    await sendAll('summaries', summaries, (ids) => sendSummaries(ids))
    if (total.failed > 0) {
      console.error(`[TipLog] ${total.failed} of ${found} reminders could not be sent`)
    }
    return total
  }
)
