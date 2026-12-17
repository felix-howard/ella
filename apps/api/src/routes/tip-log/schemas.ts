/**
 * Validation of what the personal tip page sends. Strict on purpose: the page may
 * change tips, language and reminders, nothing else. Amounts, dates and lengths
 * are checked by the tip log services.
 */
import { z } from 'zod'

/** Base64 of a drawing of 500 KB */
const MAX_DRAWING_LENGTH = 700_000

const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)

/** The month the page shows, to send it back up to date after every change */
export const tipPageQuerySchema = z.object({ month: monthSchema.optional() })

/** What the page showed before the change; null when the day was empty */
const shownDaySchema = z
  .object({
    cashAmount: z.string().max(20),
    cardAmount: z.string().max(20),
    isDayOff: z.boolean(),
    note: z.string().nullable(),
  })
  .strict()
  .nullable()

const workplaceIdSchema = z.string().min(1).max(64)

const dayTarget = {
  workplaceId: workplaceIdSchema.optional(),
  expected: shownDaySchema,
}

export const saveTipDaySchema = z.union([
  z
    .object({
      ...dayTarget,
      isDayOff: z.literal(false),
      cashAmount: z.string().max(20),
      cardAmount: z.string().max(20),
      note: z.string().nullable(),
    })
    .strict(),
  z.object({ ...dayTarget, isDayOff: z.literal(true), note: z.string().nullable() }).strict(),
])

export const deleteTipDaySchema = z.object(dayTarget).strict()

const versionSchema = z.string().regex(/^[0-9a-f]{64}$/)

export const tipReportFileQuerySchema = z.object({
  workplaceId: workplaceIdSchema,
  /** Left out: the report with the numbers of now */
  version: versionSchema.optional(),
})

export const shareTipReportSchema = z
  .object({ workplaceId: workplaceIdSchema, version: versionSchema })
  .strict()

export const tipYearSchema = z.coerce.number().int().min(2000).max(2100)

export const signTipYearSchema = z
  .object({
    version: versionSchema,
    signedName: z.string().max(500),
    signaturePngDataUrl: z.string().startsWith('data:image/png;base64,').max(MAX_DRAWING_LENGTH),
    /** The statement was confirmed */
    isConfirmed: z.literal(true),
    hasStoppedWorking: z.boolean(),
  })
  .strict()

export const nameWorkplaceSchema = z.object({ name: z.string().max(500) }).strict()

export const tipSettingsSchema = z
  .object({
    language: z.enum(['VI', 'EN']).optional(),
    reminderTime: z.string().max(5).optional(),
    reminderEnabled: z.boolean().optional(),
  })
  .strict()
  .refine((settings) => Object.values(settings).some((value) => value !== undefined), {
    message: 'Nothing to change',
  })
