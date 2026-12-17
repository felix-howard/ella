/** What a text does once it is clear what it asks for and whose tip log it is about */
import { monthOf, monthRange, textToday, yearOf } from './tip-dates'
import { loadPeriodTotals } from './tip-period-totals'
import { toPlainName } from './tip-sms-format'
import {
  canAddTo,
  dayLabel,
  personName,
  type TipLogWithWorkplaces,
  type TipQuestion,
  type TipRequest,
} from './tip-sms-questions'
import {
  recordDay,
  recordReading,
  tipLogUrl,
  type TipTextContext,
  type TipTextResult,
} from './tip-sms-recording'
import { MAX_SMS_NAME_LENGTH, renderTipReply } from './tip-sms-templates'
import { agreeByText, signUpByText } from './tip-sign-up'

export function contactOffice(context: TipTextContext, outcome: string): TipTextResult {
  return { outcome, reply: renderTipReply(context.language, 'contactOffice'), question: null }
}

function joined(
  tipLog: Pick<TipLogWithWorkplaces, 'id' | 'language' | 'displayName' | 'accessToken'>
): TipTextResult {
  const name = toPlainName(tipLog.displayName, MAX_SMS_NAME_LENGTH)
  return {
    outcome: 'JOINED',
    tipLogId: tipLog.id,
    reply: renderTipReply(tipLog.language, 'joined', name, tipLogUrl(tipLog.accessToken)),
    question: null,
  }
}

export async function joinNew(context: TipTextContext): Promise<TipTextResult> {
  const tipLog = await signUpByText(context)
  // Staff find these in the tip log list
  if (!tipLog) return contactOffice(context, 'JOIN_NEEDS_REVIEW')
  return joined(tipLog)
}

/** Everything that concerns one tech, once it is clear which one */
export async function handleRequest(
  context: TipTextContext,
  log: TipLogWithWorkplaces,
  request: TipRequest
): Promise<TipTextResult> {
  const { language } = log
  const url = tipLogUrl(log.accessToken)
  switch (request.type) {
    case 'LOG':
    case 'DAY_OFF':
    case 'ONE_NUMBER':
      return recordReading(context, log, request)
    case 'JOIN': {
      const agreed = await agreeByText(log, context.phone)
      return agreed ? joined(agreed) : contactOffice(context, 'JOIN_NEEDS_REVIEW')
    }
    case 'LINK':
      return {
        outcome: 'LINK',
        tipLogId: log.id,
        reply: renderTipReply(language, 'link', personName(log, context) ?? '', url),
      }
    case 'EDIT':
      return {
        outcome: 'EDIT',
        tipLogId: log.id,
        reply: renderTipReply(language, 'edit', url),
        question: null,
      }
    case 'TOTAL': {
      const today = textToday(context.receivedAt, log.timezone)
      const year = yearOf(today)
      const owner = { organizationId: context.organizationId, tipLogId: log.id }
      const { from, to } = monthRange(year, monthOf(today))
      const [month, wholeYear] = await Promise.all([
        loadPeriodTotals(owner, from, to),
        loadPeriodTotals(owner, `${year}-01-01`, `${year}-12-31`),
      ])
      return {
        outcome: 'TOTAL',
        tipLogId: log.id,
        reply: renderTipReply(language, 'total', month, wholeYear, today),
      }
    }
  }
}

/** The tech chose `option` for the question that was open */
export async function handleAnswer(
  context: TipTextContext,
  question: TipQuestion,
  option: number,
  /** False when the answer was probably written before the question arrived */
  hasReadQuestion: boolean
): Promise<TipTextResult> {
  if (question.type === 'PERSON') {
    const log = context.tipLogs.find(({ id }) => id === question.tipLogIds[option - 1])!
    const { request } = question
    const isOtherDay = 'date' in request && log.timezone !== question.timezone
    // The date was read with the clock of someone else on this phone
    const result = await handleRequest(
      context,
      log,
      isOtherDay ? { ...request, needsConfirmation: true } : request
    )
    return { question: null, ...result }
  }

  const log = context.tipLogs.find(({ id }) => id === question.tipLogId)!
  switch (question.type) {
    case 'KIND': {
      // The question showed the amount and the date, so the answer confirms both
      const { amount, date, needsConfirmation } = question.intent
      const isCash = option === 1
      return recordReading(context, log, {
        type: 'LOG',
        cash: isCash ? amount : '0',
        card: isCash ? '0' : amount,
        date,
        needsConfirmation: needsConfirmation && !hasReadQuestion,
      })
    }
    case 'CONFIRM':
      if (option === 1) return recordDay(context, log, question.intent)
      return {
        outcome: 'REFUSED',
        tipLogId: log.id,
        reply: renderTipReply(
          log.language,
          'sendAgain',
          question.intent.date === textToday(context.receivedAt, log.timezone)
            ? undefined
            : dayLabel(log, context, question.intent.date)
        ),
        question: null,
      }
    case 'WORKPLACE':
      return recordDay(context, log, question.intent, {
        workplaceId: question.workplaceIds[option - 1],
      })
    case 'EXISTING': {
      const { workplaceId, expected, intent } = question
      if (option === 1) {
        return recordDay(context, log, intent, { workplaceId, mode: 'replace', expected })
      }
      if (option === 2 && canAddTo(question)) {
        return recordDay(context, log, intent, { workplaceId, mode: 'add', expected })
      }
      return keepDay(context, log, question)
    }
  }
}

function keepDay(
  context: TipTextContext,
  log: TipLogWithWorkplaces,
  { intent, workplaceId, expected }: Extract<TipQuestion, { type: 'EXISTING' }>
): TipTextResult {
  return {
    outcome: 'KEPT',
    tipLogId: log.id,
    reply: renderTipReply(
      log.language,
      'kept',
      dayLabel(log, context, intent.date, workplaceId),
      expected
    ),
    question: null,
  }
}
