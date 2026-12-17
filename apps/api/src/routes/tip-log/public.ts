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
import {
  deleteTipDaySchema,
  saveTipDaySchema,
  tipPageQuerySchema,
  tipSettingsSchema,
} from './schemas'

type TipPageEnv = { Variables: { tipLog: TipLog } }

const RATE_LIMIT_WINDOW_MS = 60_000
const MAX_REQUESTS_PER_LINK = 60
/** A whole salon can share one Wi-Fi address */
const MAX_REQUESTS_PER_IP = 300
const MAX_BODY_BYTES = 16 * 1024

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

const requireTipLink = createMiddleware<TipPageEnv>(async (c, next) => {
  const token = c.req.param('token') ?? ''
  const exceeded = findExceededLimit(getClientIp(c), token)
  if (exceeded) {
    c.header('Retry-After', String(getRateLimitRetryAfterSeconds(exceeded) ?? 60))
    return c.json({ error: 'RATE_LIMITED', message: 'Too many requests' }, 429)
  }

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

const tipLogPublicRoute = new Hono<TipPageEnv>()

tipLogPublicRoute.use(
  '/:token/*',
  privateResponse,
  requireTipLink,
  bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: (c) => c.json({ error: 'TOO_LARGE', message: 'Request is too large' }, 413),
  })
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

export { tipLogPublicRoute }
