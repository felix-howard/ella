/**
 * Validation of what staff send. Kept apart from the schemas of the public page,
 * so that a field for staff never becomes valid there. Phones, names, amounts,
 * dates and lengths are checked by the tip log services.
 */
import { z } from 'zod'
import { TIP_STAFF_STATUSES } from '../../services/tip-log/tip-staff-status'
import { deleteTipDaySchema, saveTipDaySchema } from './schemas'

const MAX_PAGE_SIZE = 100

const idSchema = z.string().min(1).max(64)
const reason = z.string().max(2000)
const settings = {
  phone: z.string().max(30).optional(),
  displayName: z.string().max(500).optional(),
  language: z.enum(['VI', 'EN']).optional(),
  timezone: z.string().max(64).optional(),
  reminderTime: z.string().max(5).optional(),
}

export const tipListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(50),
  search: z.string().max(120).optional(),
  status: z.enum(TIP_STAFF_STATUSES).optional(),
})

export const enrollTipLogSchema = z
  .object({
    ...settings,
    clientId: idSchema,
    timezone: z.string().max(64),
    workplaceName: z.string().max(500).optional(),
    /** Text the invitation right away */
    sendInvitation: z.boolean(),
  })
  .strict()

/** Whether reminders are on is the choice of the tech; staff can only pause texts */
export const updateTipLogSchema = z
  .object({
    ...settings,
    /** Take over the number of the client record, also by staff who may not see it */
    useClientPhone: z.literal(true).optional(),
  })
  .strict()
  .refine(({ phone, useClientPhone }) => phone === undefined || !useClientPhone, {
    message: 'Choose one phone',
  })

/** The salon is always named: staff see all of them, so nothing has to be guessed */
const staffDay = { workplaceId: idSchema, reason }

const [amounts, dayOff] = saveTipDaySchema.options
export const staffSaveDaySchema = z.union([
  amounts.extend(staffDay).strict(),
  dayOff.extend(staffDay).strict(),
])
export const staffDeleteDaySchema = deleteTipDaySchema.extend(staffDay).strict()

export const addWorkplaceSchema = z.object({ name: z.string().max(500) }).strict()
export const updateWorkplaceSchema = z
  .object({ name: z.string().max(500).optional(), isActive: z.boolean().optional() })
  .strict()

export const yearParamSchema = z.coerce.number().int().min(2000).max(2100)
