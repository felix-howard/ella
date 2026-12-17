/**
 * Public API of the tech's personal tip page, mounted on /public/tips.
 *
 * The link is the only key. Unknown, replaced and malformed links all get the same
 * 404, and every change is limited to the tip log behind the link. Each successful
 * answer is the complete page, so the totals always match the change just made.
 */
import { createHash } from 'node:crypto'
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { zValidator } from '@hono/zod-validator'
import type { ZodSchema } from 'zod'
import type { TipEntry, TipLog } from '@ella/db'
import {
  checkRateLimit,
  getClientIp,
  getRateLimitRetryAfterSeconds,
} from '../../middleware/rate-limiter'
import {
  deleteEntry,
  markDayOff,
  saveEntry,
  type DeleteTipEntryResult,
  type SaveTipEntryResult,
  type TipEntryRejection,
} from '../../services/tip-log/tip-entry-service'
import { toSnapshot } from '../../services/tip-log/tip-entry-values'
import { acceptTipLog, updateTipLogSettings } from '../../services/tip-log/tip-log-service'
import { findTipLogByToken, loadTipPage } from '../../services/tip-log/tip-page-view'
import { localToday, yearOf } from '../../services/tip-log/tip-dates'
import { loadTipYearReview } from '../../services/tip-log/tip-year-service'
import { signTipYear, type SignTipYearResult } from '../../services/tip-log/tip-year-signing'
import {
  makeTipReportFile,
  recordTipReportShare,
} from '../../services/tip-log/tip-salon-report-service'
import { updateTipWorkplace } from '../../services/tip-log/tip-workplace-service'
import {
  deleteTipDaySchema,
  nameWorkplaceSchema,
  saveTipDaySchema,
  shareTipReportSchema,
  signTipYearSchema,
  tipPageQuerySchema,
  tipReportFileQuerySchema,
  tipSettingsSchema,
  tipYearSchema,
} from './schemas'
import { sendTipReportFile, sendTipReportProblem } from './send-tip-report'
import { sendTipYearFile, sendYearFileProblem } from './send-tip-year-file'

type TipPageEnv = { Variables: { tipLog: TipLog } }

const RATE_LIMIT_WINDOW_MS = 60_000
const MAX_REQUESTS_PER_LINK = 60
/** A whole salon can share one Wi-Fi address */
const MAX_REQUESTS_PER_IP = 300
const MAX_BODY_BYTES = 16 * 1024
/** Only for signing: the drawing comes with the request */
const MAX_SIGNATURE_BODY_BYTES = 768 * 1024
/** A PDF of a whole year keeps the server busy for a second or more */
const MAX_YEAR_FILES_PER_LINK = { xlsx: 10, pdf: 3 }

/** Form of a link made by `generateTipAccessToken` */
const ACCESS_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/

const PORTAL_ACTOR = { source: 'PORTAL' } as const
const TECH = { type: 'TECH' } as const

const linkNotFound = (c: Context) =>
  c.json({ error: 'TIP_LINK_NOT_FOUND', message: 'Link not found' }, 404)

const invalidRequest = (c: Context, code = 'VALIDATION_ERROR') =>
  c.json({ error: code, message: 'Invalid request data' }, 400)

const validate = <Target extends 'query' | 'json', Schema extends ZodSchema>(
  target: Target,
  schema: Schema
) => zValidator(target, schema, (result, c) => (result.success ? undefined : invalidRequest(c)))

const privateResponse = createMiddleware(async (c, next) => {
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')
  c.header('X-Robots-Tag', 'noindex, nofollow')
  await next()
})

/** True when this address or this link has made too many requests */
function findExceededLimit(ip: string, token: string): string | null {
  // Without a trusted proxy every visitor looks the same; one shared limit would
  // lock everybody out at 8:30 PM
  const ipKey = `tip-page-ip:${ip}`
  if (ip !== 'unknown' && !checkRateLimit(ipKey, RATE_LIMIT_WINDOW_MS, MAX_REQUESTS_PER_IP)) {
    return ipKey
  }
  const linkKey = `tip-page-link:${createHash('sha256').update(token).digest('hex')}`
  return checkRateLimit(linkKey, RATE_LIMIT_WINDOW_MS, MAX_REQUESTS_PER_LINK) ? null : linkKey
}

const tooManyRequests = (c: Context, exceeded: string) => {
  c.header('Retry-After', String(getRateLimitRetryAfterSeconds(exceeded) ?? 60))
  return c.json({ error: 'RATE_LIMITED', message: 'Too many requests' }, 429)
}

const requireTipLink = createMiddleware<TipPageEnv>(async (c, next) => {
  const token = c.req.param('token') ?? ''
  const exceeded = findExceededLimit(getClientIp(c), token)
  if (exceeded) return tooManyRequests(c, exceeded)

  const tipLog = ACCESS_TOKEN_PATTERN.test(token) ? await findTipLogByToken(token) : null
  if (!tipLog) return linkNotFound(c)
  c.set('tipLog', tipLog)
  await next()
})

async function sendPage(c: Context, tipLog: TipLog, month: string | undefined) {
  const page = await loadTipPage(tipLog, month)
  if (page.status === 'INVALID_MONTH') return invalidRequest(c, page.status)
  return c.json({ success: true, data: page.view })
}

/**
 * After a change. The month on a page that was left open for long may be out of
 * range by now; the change is saved all the same, so show the current month.
 */
async function sendChangedPage(c: Context, tipLog: TipLog, month: string | undefined) {
  const page = await loadTipPage(tipLog, month)
  return page.status === 'OK'
    ? c.json({ success: true, data: page.view })
    : sendPage(c, tipLog, undefined)
}

function sendRejection(c: Context, code: TipEntryRejection) {
  if (code === 'TIP_LOG_NOT_FOUND') return linkNotFound(c)
  if (code === 'YEAR_LOCKED') {
    return c.json({ error: code, message: 'This year is closed' }, 423)
  }
  return invalidRequest(c, code)
}

/** The day changed since the page showed it, for example by a text */
function sendConflict(c: Context, entry: TipEntry | null) {
  return c.json(
    {
      error: 'TIP_DAY_CHANGED',
      message: 'This day was changed meanwhile',
      details: { current: entry ? toSnapshot(entry) : null },
    },
    409
  )
}

/** Null when the change is done, or was already done by an earlier try */
function sendDayProblem(c: Context, result: SaveTipEntryResult | DeleteTipEntryResult) {
  if (result.status === 'REJECTED') return sendRejection(c, result.code)
  if (result.status === 'CONFLICT') return sendConflict(c, result.entry)
  return null
}

const limitBody = (maxSize: number) =>
  bodyLimit({
    maxSize,
    onError: (c) => c.json({ error: 'TOO_LARGE', message: 'Request is too large' }, 413),
  })
const limitPageBody = limitBody(MAX_BODY_BYTES)
const limitSignatureBody = limitBody(MAX_SIGNATURE_BODY_BYTES)
const isSigning = (path: string) => /\/years\/\d+\/signature$/.test(path)

const tipLogPublicRoute = new Hono<TipPageEnv>()

tipLogPublicRoute.use('/:token/*', privateResponse, requireTipLink, (c, next) =>
  isSigning(c.req.path) ? limitSignatureBody(c, next) : limitPageBody(c, next)
)

tipLogPublicRoute.get('/:token', validate('query', tipPageQuerySchema), async (c) =>
  sendPage(c, c.get('tipLog'), c.req.valid('query').month)
)

tipLogPublicRoute.put(
  '/:token/entries/:date',
  validate('query', tipPageQuerySchema),
  validate('json', saveTipDaySchema),
  async (c) => {
    const tipLog = c.get('tipLog')
    const input = c.req.valid('json')
    const target = {
      organizationId: tipLog.organizationId,
      tipLogId: tipLog.id,
      workplaceId: input.workplaceId,
      workDate: c.req.param('date'),
      actor: PORTAL_ACTOR,
      expected: input.expected,
      // Safe together with `expected`: only what the tech saw can be replaced
      mode: 'replace' as const,
    }
    const result = input.isDayOff
      ? await markDayOff({ ...target, note: input.note })
      : await saveEntry({
          ...target,
          cash: input.cashAmount,
          card: input.cardAmount,
          note: input.note,
        })
    return sendDayProblem(c, result) ?? sendChangedPage(c, tipLog, c.req.valid('query').month)
  }
)

tipLogPublicRoute.delete(
  '/:token/entries/:date',
  validate('query', tipPageQuerySchema),
  validate('json', deleteTipDaySchema),
  async (c) => {
    const tipLog = c.get('tipLog')
    const { workplaceId, expected } = c.req.valid('json')
    const result = await deleteEntry({
      organizationId: tipLog.organizationId,
      tipLogId: tipLog.id,
      workplaceId,
      workDate: c.req.param('date'),
      actor: PORTAL_ACTOR,
      expected,
    })
    return sendDayProblem(c, result) ?? sendChangedPage(c, tipLog, c.req.valid('query').month)
  }
)

tipLogPublicRoute.patch(
  '/:token/settings',
  validate('query', tipPageQuerySchema),
  validate('json', tipSettingsSchema),
  async (c) => {
    const { organizationId, id: tipLogId } = c.get('tipLog')
    const { language, reminderTime, reminderEnabled } = c.req.valid('json')
    const result = await updateTipLogSettings({
      organizationId,
      tipLogId,
      actor: TECH,
      settings: { language, reminderTime, reminderEnabled },
    })
    if (result.status === 'NOT_FOUND') return linkNotFound(c)
    if (result.status === 'REJECTED') return invalidRequest(c, result.code)
    return sendChangedPage(c, result.tipLog, c.req.valid('query').month)
  }
)

/** The tech agrees to reminder texts on the phone this link belongs to */
tipLogPublicRoute.post('/:token/accept', validate('query', tipPageQuerySchema), async (c) => {
  const { organizationId, id: tipLogId, phone } = c.get('tipLog')
  const result = await acceptTipLog({
    organizationId,
    tipLogId,
    actor: TECH,
    source: 'PORTAL',
    phone,
  })
  // A new phone also gets a new link, so this one is no longer valid
  if (result.status !== 'UPDATED') return linkNotFound(c)
  return sendChangedPage(c, result.tipLog, c.req.valid('query').month)
})

/** One month (YYYY-MM) or finished year (YYYY) for one salon, to give to that salon */
tipLogPublicRoute.get(
  '/:token/reports/:period/pdf',
  validate('query', tipReportFileQuerySchema),
  async (c) => {
    const period = c.req.param('period')
    return sendTipReportFile(
      c,
      await makeTipReportFile(c.get('tipLog'), { period, ...c.req.valid('query') })
    )
  }
)

/** The tech opened a report to share it. Nothing is sent from here. */
tipLogPublicRoute.post(
  '/:token/reports/:period/shares',
  validate('query', tipPageQuerySchema),
  validate('json', shareTipReportSchema),
  async (c) => {
    const tipLog = c.get('tipLog')
    const period = c.req.param('period')
    const { status } = await recordTipReportShare(tipLog, { period, ...c.req.valid('json') })
    if (status !== 'RECORDED') return sendTipReportProblem(c, status)
    return sendChangedPage(c, tipLog, c.req.valid('query').month)
  }
)

/** A report needs the name of the salon. Names that exist are changed by the office only. */
tipLogPublicRoute.put(
  '/:token/workplaces/:workplaceId/name',
  validate('query', tipPageQuerySchema),
  validate('json', nameWorkplaceSchema),
  async (c) => {
    const tipLog = c.get('tipLog')
    const result = await updateTipWorkplace({
      organizationId: tipLog.organizationId,
      tipLogId: tipLog.id,
      actor: TECH,
      workplaceId: c.req.param('workplaceId'),
      name: c.req.valid('json').name,
      onlyIfUnnamed: true,
    })
    if (result.status === 'NOT_FOUND') return invalidRequest(c, 'WORKPLACE_NOT_FOUND')
    if (result.status === 'REJECTED') return invalidRequest(c, result.code)
    return sendChangedPage(c, tipLog, c.req.valid('query').month)
  }
)

/** The whole year, to look at before signing */
tipLogPublicRoute.get('/:token/years/:year', async (c) => {
  const year = tipYearSchema.safeParse(c.req.param('year'))
  if (!year.success) return invalidRequest(c, 'INVALID_YEAR')
  const result = await loadTipYearReview(c.get('tipLog'), year.data)
  if (result.status !== 'OK') return invalidRequest(c, result.status)
  return c.json({ success: true, data: result.review })
})

function sendSigningProblem(c: Context, status: Exclude<SignTipYearResult['status'], 'SIGNED'>) {
  if (status === 'CHANGED') {
    return c.json({ error: 'TIP_YEAR_CHANGED', message: 'The days changed meanwhile' }, 409)
  }
  if (status === 'SIGNATURE_NOT_STORED') {
    return c.json({ error: status, message: 'The signature could not be stored' }, 503)
  }
  return invalidRequest(c, status)
}

tipLogPublicRoute.post(
  '/:token/years/:year/signature',
  validate('query', tipPageQuerySchema),
  validate('json', signTipYearSchema),
  async (c) => {
    const year = tipYearSchema.safeParse(c.req.param('year'))
    if (!year.success) return invalidRequest(c, 'INVALID_YEAR')
    const tipLog = c.get('tipLog')
    const { version, signedName, signaturePngDataUrl, hasStoppedWorking } = c.req.valid('json')
    const ip = getClientIp(c)
    const { status } = await signTipYear(tipLog, {
      year: year.data,
      version,
      signedName,
      signaturePngDataUrl,
      hasStoppedWorking,
      ipAddress: ip === 'unknown' ? null : ip,
      userAgent: c.req.header('user-agent') ?? null,
    })
    if (status !== 'SIGNED') return sendSigningProblem(c, status)
    return sendChangedPage(c, tipLog, c.req.valid('query').month)
  }
)

/** For the tech's own records. Only the years this page opens. */
for (const format of ['xlsx', 'pdf'] as const) {
  tipLogPublicRoute.get(`/:token/years/:year/${format}`, async (c) => {
    const tipLog = c.get('tipLog')
    const thisYear = yearOf(localToday(new Date(), tipLog.timezone))
    const year = tipYearSchema
      .min(thisYear - 1)
      .max(thisYear)
      .safeParse(c.req.param('year'))
    if (!year.success) return sendYearFileProblem(c, 'INVALID_YEAR', { backTo: tipLog })
    const limitKey = `tip-year-file:${format}:${tipLog.id}`
    if (!checkRateLimit(limitKey, RATE_LIMIT_WINDOW_MS, MAX_YEAR_FILES_PER_LINK[format])) {
      const retryAfter = getRateLimitRetryAfterSeconds(limitKey) ?? undefined
      return sendYearFileProblem(c, 'RATE_LIMITED', { backTo: tipLog, retryAfter })
    }
    return sendTipYearFile(c, tipLog, { year: year.data, format, backTo: tipLog })
  })
}

export { tipLogPublicRoute }
