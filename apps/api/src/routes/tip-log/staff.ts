/**
 * Tip logs for staff, mounted on /tip-logs behind the login.
 *
 * Every endpoint first checks that the viewer may see the client behind the log;
 * a log of another organization or of somebody else's client is simply not found.
 * Changes answer with the complete log, so that totals always match the change.
 */
import { Hono, type Context } from 'hono'
import { createMiddleware } from 'hono/factory'
import { zValidator } from '@hono/zod-validator'
import type { ZodSchema } from 'zod'
import type { TipLog } from '@ella/db'
import { prisma } from '../../lib/db'
import { buildClientScopeFilter } from '../../lib/org-scope'
import { canViewFullPhone, serializePhone } from '../../lib/phone-privacy'
import { requireAdminOrManager, requireOrg, type AuthVariables } from '../../middleware/auth'
import {
  deleteEntry,
  markDayOff,
  saveEntry,
  type DeleteTipEntryResult,
  type SaveTipEntryResult,
} from '../../services/tip-log/tip-entry-service'
import { toSnapshot } from '../../services/tip-log/tip-entry-values'
import { sendTipInvitation } from '../../services/tip-log/tip-invitation'
import {
  enrollTipLog,
  pauseTipLog,
  resumeTipLog,
  rotateTipLogToken,
  updateTipLogSettings,
} from '../../services/tip-log/tip-log-service'
import { canHaveTipLog } from '../../services/tip-log/tip-sign-up'
import { makeTipReportFile } from '../../services/tip-log/tip-salon-report-service'
import { loadTipSignUpRequests } from '../../services/tip-log/tip-sign-up-requests'
import { loadTipList } from '../../services/tip-log/tip-staff-list'
import { loadTipHistory, loadTipStaffView } from '../../services/tip-log/tip-staff-view'
import { timezoneForState } from '../../services/tip-log/tip-us-timezones'
import { addTipWorkplace, updateTipWorkplace } from '../../services/tip-log/tip-workplace-service'
import { setTipYearLock } from '../../services/tip-log/tip-year-lock'
import { tipPageQuerySchema, tipReportFileQuerySchema, tipYearSchema } from './schemas'
import { sendTipReportFile } from './send-tip-report'
import { sendTipYearFile } from './send-tip-year-file'
import {
  addWorkplaceSchema,
  enrollTipLogSchema,
  staffDeleteDaySchema,
  staffSaveDaySchema,
  tipListQuerySchema,
  updateTipLogSchema,
  updateWorkplaceSchema,
} from './staff-schemas'

type StaffTipEnv = { Variables: AuthVariables & { tipLog: TipLog } }

const notFound = (c: Context) => c.json({ error: 'NOT_FOUND', message: 'Tip log not found' }, 404)

const invalidRequest = (c: Context, code = 'VALIDATION_ERROR') =>
  c.json({ error: code, message: 'Invalid request data' }, 400)

const validate = <Target extends 'query' | 'json', Schema extends ZodSchema>(
  target: Target,
  schema: Schema
) => zValidator(target, schema, (result, c) => (result.success ? undefined : invalidRequest(c)))

/** The organization and staff member of the viewer; `requireOrg` ran before */
function viewer(c: Context<StaffTipEnv>) {
  const user = c.get('user')
  return { user, organizationId: user.organizationId!, staffId: user.staffId! }
}

function findVisibleTipLog(c: Context<StaffTipEnv>, tipLogId: string): Promise<TipLog | null> {
  const { user, organizationId } = viewer(c)
  return prisma.tipLog.findFirst({
    where: { id: tipLogId, organizationId, client: buildClientScopeFilter(user) },
  })
}

/** On every route with :tipLogId */
const requireTipLog = createMiddleware<StaffTipEnv>(async (c, next) => {
  const tipLog = await findVisibleTipLog(c, c.req.param('tipLogId') ?? '')
  if (!tipLog) return notFound(c)
  c.set('tipLog', tipLog)
  await next()
})

/** Reads the log again, so that the answer contains the change that was just made */
async function loadView(c: Context<StaffTipEnv>, tipLogId: string, month: string | undefined) {
  const { user } = viewer(c)
  const tipLog = await findVisibleTipLog(c, tipLogId)
  if (!tipLog) return null
  let page = await loadTipStaffView(tipLog, month)
  // The month on a screen that was left open for long may be out of range by now
  if (page.status === 'INVALID_MONTH') page = await loadTipStaffView(tipLog)
  if (page.status !== 'OK') return null
  return { ...page.view, phone: serializePhone(user, page.view.phone) }
}

async function sendView(c: Context<StaffTipEnv>, tipLogId: string, month?: string) {
  const view = await loadView(c, tipLogId, month)
  return view ? c.json({ success: true, data: view }) : notFound(c)
}

/** Null when the change is done, or was already done by an earlier try */
function sendDayProblem(c: Context, result: SaveTipEntryResult | DeleteTipEntryResult) {
  if (result.status === 'CONFLICT') {
    const { entry } = result
    return c.json(
      {
        error: 'TIP_DAY_CHANGED',
        message: 'This day was changed meanwhile',
        details: { current: entry ? toSnapshot(entry) : null },
      },
      409
    )
  }
  if (result.status !== 'REJECTED') return null
  if (result.code === 'TIP_LOG_NOT_FOUND' || result.code === 'WORKPLACE_NOT_FOUND') {
    return notFound(c)
  }
  if (result.code === 'YEAR_LOCKED') {
    return c.json({ error: result.code, message: 'This year is closed' }, 423)
  }
  return invalidRequest(c, result.code)
}

const tipLogStaffRoute = new Hono<StaffTipEnv>()

tipLogStaffRoute.use('*', requireOrg, async (c, next) => {
  // Changes are recorded with the staff member who made them
  if (!c.get('user').staffId) {
    return c.json({ error: 'NO_STAFF_RECORD', message: 'Staff record not found' }, 403)
  }
  c.header('Cache-Control', 'no-store')
  await next()
})

tipLogStaffRoute.get('/', validate('query', tipListQuerySchema), async (c) => {
  const { user, organizationId } = viewer(c)
  const { page, limit, search, status } = c.req.valid('query')
  const { rows, total, counts, recentUse } = await loadTipList({
    organizationId,
    clientScope: buildClientScopeFilter(user),
    canViewFullPhone: canViewFullPhone(user),
    search,
    status,
    page,
    limit,
  })
  return c.json({
    data: rows,
    counts,
    recentUse,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  })
})

/** Only for those who see all clients: a request can be about anybody */
tipLogStaffRoute.get('/sign-ups', requireAdminOrManager, async (c) => {
  const { user, organizationId } = viewer(c)
  const requests = await loadTipSignUpRequests(organizationId)
  return c.json({
    data: requests.map((request) => ({ ...request, phone: serializePhone(user, request.phone) })),
  })
})

/** The Tips tab of a client: the log, or what to start with when there is none */
tipLogStaffRoute.get('/clients/:clientId', validate('query', tipPageQuerySchema), async (c) => {
  const { user, organizationId } = viewer(c)
  const client = await prisma.client.findFirst({
    where: {
      id: c.req.param('clientId'),
      clientType: 'INDIVIDUAL',
      ...buildClientScopeFilter(user),
    },
    select: {
      id: true,
      name: true,
      phone: true,
      language: true,
      tipLog: { select: { id: true } },
      organization: { select: { state: true, tipPhoneNumber: true } },
    },
  })
  if (!client) return notFound(c)

  if (client.tipLog) {
    const tipLog = await loadView(c, client.tipLog.id, c.req.valid('query').month)
    return tipLog ? c.json({ success: true, data: { tipLog, setup: null } }) : notFound(c)
  }
  const canEnroll = await prisma.client.count({
    where: { id: client.id, organizationId, ...canHaveTipLog },
  })
  return c.json({
    success: true,
    data: {
      tipLog: null,
      setup: {
        displayName: client.name,
        phone: serializePhone(user, client.phone),
        language: client.language,
        timezone: timezoneForState(client.organization?.state),
        canSendTexts: Boolean(client.organization?.tipPhoneNumber),
        /** False for a caller nobody has identified yet */
        isIdentified: canEnroll > 0,
      },
    },
  })
})

tipLogStaffRoute.post('/', validate('json', enrollTipLogSchema), async (c) => {
  const { user, organizationId, staffId } = viewer(c)
  const { clientId, sendInvitation, ...input } = c.req.valid('json')
  const isVisible = { id: clientId, ...buildClientScopeFilter(user) }
  const client = await prisma.client.findFirst({
    where: { ...isVisible, clientType: 'INDIVIDUAL' },
    select: { id: true },
  })
  if (!client) return notFound(c)
  if ((await prisma.client.count({ where: { ...isVisible, ...canHaveTipLog } })) === 0) {
    return invalidRequest(c, 'CLIENT_NOT_IDENTIFIED')
  }

  const result = await enrollTipLog({
    ...input,
    organizationId,
    clientId,
    actor: { type: 'STAFF', staffId },
  })
  if (result.status === 'CLIENT_NOT_FOUND') return notFound(c)
  if (result.status === 'REJECTED') return invalidRequest(c, result.code)

  // Somebody else was faster: their settings count and their invitation is out
  const isNew = result.status === 'ENROLLED'
  const invitation =
    isNew && sendInvitation
      ? await sendTipInvitation({ organizationId, tipLogId: result.tipLog.id, staffId })
      : null
  const tipLog = await loadView(c, result.tipLog.id, undefined)
  if (!tipLog) return notFound(c)
  return c.json({ success: true, data: { tipLog, isNew, invitation } }, isNew ? 201 : 200)
})

tipLogStaffRoute.patch(
  '/:tipLogId',
  requireTipLog,
  validate('query', tipPageQuerySchema),
  validate('json', updateTipLogSchema),
  async (c) => {
    const { organizationId, staffId } = viewer(c)
    const { id: tipLogId, clientId } = c.get('tipLog')
    const { useClientPhone, ...settings } = c.req.valid('json')
    if (useClientPhone) {
      const client = await prisma.client.findFirst({
        where: { id: clientId, organizationId },
        select: { phone: true },
      })
      if (!client) return notFound(c)
      settings.phone = client.phone
    }
    const result = await updateTipLogSettings({
      organizationId,
      tipLogId,
      actor: { type: 'STAFF', staffId },
      settings,
    })
    if (result.status === 'NOT_FOUND') return notFound(c)
    if (result.status === 'REJECTED') return invalidRequest(c, result.code)
    return sendView(c, tipLogId, c.req.valid('query').month)
  }
)

const LOG_ACTIONS = {
  pause: pauseTipLog,
  resume: resumeTipLog,
  'replace-link': rotateTipLogToken,
} as const

for (const [path, change] of Object.entries(LOG_ACTIONS)) {
  tipLogStaffRoute.post(
    `/:tipLogId/${path}`,
    requireTipLog,
    validate('query', tipPageQuerySchema),
    async (c) => {
      const { organizationId, staffId } = viewer(c)
      const tipLogId = c.get('tipLog').id
      const result = await change({
        organizationId,
        tipLogId,
        actor: { type: 'STAFF', staffId },
      })
      if (result.status === 'NOT_FOUND') return notFound(c)
      return sendView(c, tipLogId, c.req.valid('query').month)
    }
  )
}

/** Sends the link by text: an invitation, or only the link to a tech who has agreed before */
tipLogStaffRoute.post(
  '/:tipLogId/invite',
  requireTipLog,
  validate('query', tipPageQuerySchema),
  async (c) => {
    const { organizationId, staffId } = viewer(c)
    const tipLogId = c.get('tipLog').id
    const result = await sendTipInvitation({ organizationId, tipLogId, staffId })
    if (result.status === 'NOT_FOUND') return notFound(c)
    if (result.status === 'REJECTED') {
      return c.json({ error: result.code, message: 'The text was not sent' }, 409)
    }
    if (result.status === 'FAILED') {
      return c.json({ error: 'TEXT_NOT_SENT', message: 'The text could not be sent' }, 502)
    }
    return sendView(c, tipLogId, c.req.valid('query').month)
  }
)

tipLogStaffRoute.put(
  '/:tipLogId/entries/:date',
  requireTipLog,
  validate('query', tipPageQuerySchema),
  validate('json', staffSaveDaySchema),
  async (c) => {
    const { organizationId, staffId } = viewer(c)
    const tipLogId = c.get('tipLog').id
    const input = c.req.valid('json')
    const target = {
      organizationId,
      tipLogId,
      workplaceId: input.workplaceId,
      workDate: c.req.param('date'),
      actor: { source: 'STAFF', staffId, reason: input.reason } as const,
      expected: input.expected,
      // Safe together with `expected`: only what staff saw can be replaced
      mode: 'replace' as const,
      note: input.note,
    }
    const result = input.isDayOff
      ? await markDayOff(target)
      : await saveEntry({ ...target, cash: input.cashAmount, card: input.cardAmount })
    return sendDayProblem(c, result) ?? sendView(c, tipLogId, c.req.valid('query').month)
  }
)

tipLogStaffRoute.delete(
  '/:tipLogId/entries/:date',
  requireTipLog,
  validate('query', tipPageQuerySchema),
  validate('json', staffDeleteDaySchema),
  async (c) => {
    const { organizationId, staffId } = viewer(c)
    const tipLogId = c.get('tipLog').id
    const { workplaceId, expected, reason } = c.req.valid('json')
    const result = await deleteEntry({
      organizationId,
      tipLogId,
      workplaceId,
      workDate: c.req.param('date'),
      actor: { source: 'STAFF', staffId, reason },
      expected,
    })
    return sendDayProblem(c, result) ?? sendView(c, tipLogId, c.req.valid('query').month)
  }
)

tipLogStaffRoute.get(
  '/:tipLogId/history',
  requireTipLog,
  validate('query', tipPageQuerySchema.required()),
  async (c) => {
    const history = await loadTipHistory(c.get('tipLog'), c.req.valid('query').month)
    return history ? c.json({ success: true, data: history }) : invalidRequest(c, 'INVALID_MONTH')
  }
)

/** The same report the tech can give to the salon. Looking at it does not count as shared. */
tipLogStaffRoute.get(
  '/:tipLogId/reports/:period/pdf',
  requireTipLog,
  validate('query', tipReportFileQuerySchema),
  async (c) => {
    const period = c.req.param('period')
    return sendTipReportFile(
      c,
      await makeTipReportFile(c.get('tipLog'), { period, ...c.req.valid('query') })
    )
  }
)

tipLogStaffRoute.post(
  '/:tipLogId/workplaces',
  requireTipLog,
  validate('query', tipPageQuerySchema),
  validate('json', addWorkplaceSchema),
  async (c) => {
    const { organizationId, staffId } = viewer(c)
    const tipLogId = c.get('tipLog').id
    const result = await addTipWorkplace({
      organizationId,
      tipLogId,
      actor: { type: 'STAFF', staffId },
      name: c.req.valid('json').name,
    })
    if (result.status === 'NOT_FOUND') return notFound(c)
    if (result.status === 'REJECTED') return invalidRequest(c, result.code)
    return sendView(c, tipLogId, c.req.valid('query').month)
  }
)

tipLogStaffRoute.patch(
  '/:tipLogId/workplaces/:workplaceId',
  requireTipLog,
  validate('query', tipPageQuerySchema),
  validate('json', updateWorkplaceSchema),
  async (c) => {
    const { organizationId, staffId } = viewer(c)
    const tipLogId = c.get('tipLog').id
    const result = await updateTipWorkplace({
      organizationId,
      tipLogId,
      actor: { type: 'STAFF', staffId },
      workplaceId: c.req.param('workplaceId'),
      ...c.req.valid('json'),
    })
    if (result.status === 'NOT_FOUND') return notFound(c)
    if (result.status === 'REJECTED') return invalidRequest(c, result.code)
    return sendView(c, tipLogId, c.req.valid('query').month)
  }
)

async function changeYearLock(c: Context<StaffTipEnv>, isLocked: boolean) {
  const { organizationId, staffId } = viewer(c)
  const tipLogId = c.get('tipLog').id
  const year = tipYearSchema.safeParse(c.req.param('year'))
  const month = tipPageQuerySchema.safeParse(c.req.query())
  if (!year.success || !month.success) return invalidRequest(c)
  const result = await setTipYearLock({
    organizationId,
    tipLogId,
    staffId,
    year: year.data,
    isLocked,
  })
  if (result.status === 'NOT_FOUND') return notFound(c)
  if (result.status === 'REJECTED') return invalidRequest(c, result.code)
  return sendView(c, tipLogId, month.data.month)
}

tipLogStaffRoute.put('/:tipLogId/years/:year/lock', requireTipLog, (c) => changeYearLock(c, true))
/** A closed year may already be in someone's tax return */
tipLogStaffRoute.delete('/:tipLogId/years/:year/lock', requireAdminOrManager, requireTipLog, (c) =>
  changeYearLock(c, false)
)

/** The whole year for the tax return; also years that can no longer be changed */
for (const format of ['xlsx', 'pdf'] as const) {
  tipLogStaffRoute.get(`/:tipLogId/years/:year/${format}`, requireTipLog, async (c) => {
    const year = tipYearSchema.safeParse(c.req.param('year'))
    if (!year.success) return invalidRequest(c, 'INVALID_YEAR')
    return sendTipYearFile(c, c.get('tipLog'), { year: year.data, format })
  })
}

export { tipLogStaffRoute }
