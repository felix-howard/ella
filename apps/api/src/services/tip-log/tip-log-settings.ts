/** Validation of the settings a tech or staff can choose for a tip log */
import type { Language } from '@ella/db'
import { formatPhoneToE164, isValidPhoneNumber } from '../sms/twilio-client'
import { isValidTimezone } from './tip-dates'
import { cleanText, textLength } from './tip-text-input'

export const MAX_NAME_LENGTH = 120
const REMINDER_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/
/** Texts only go out between these local times */
const EARLIEST_REMINDER = '08:00'
const LATEST_REMINDER = '21:00'

export type TipLogSettingsProblem =
  | 'INVALID_PHONE'
  | 'INVALID_TIMEZONE'
  | 'INVALID_REMINDER_TIME'
  | 'INVALID_NAME'

export interface TipLogSettings {
  phone?: string
  displayName?: string
  language?: Language
  timezone?: string
  reminderTime?: string
  reminderEnabled?: boolean
}

export function normalizeSettings(
  settings: TipLogSettings
): { ok: true; data: TipLogSettings } | { ok: false; code: TipLogSettingsProblem } {
  const data: TipLogSettings = {
    language: settings.language,
    reminderEnabled: settings.reminderEnabled,
  }
  if (settings.phone !== undefined) {
    data.phone = formatPhoneToE164(settings.phone)
    if (!isValidPhoneNumber(data.phone)) return { ok: false, code: 'INVALID_PHONE' }
  }
  if (settings.displayName !== undefined) {
    data.displayName = cleanText(settings.displayName)
    if (!data.displayName || textLength(data.displayName) > MAX_NAME_LENGTH) {
      return { ok: false, code: 'INVALID_NAME' }
    }
  }
  if (settings.timezone !== undefined) {
    if (!isValidTimezone(settings.timezone)) return { ok: false, code: 'INVALID_TIMEZONE' }
    data.timezone = settings.timezone
  }
  if (settings.reminderTime !== undefined) {
    const time = settings.reminderTime
    const allowed =
      REMINDER_TIME_PATTERN.test(time) && time >= EARLIEST_REMINDER && time <= LATEST_REMINDER
    if (!allowed) return { ok: false, code: 'INVALID_REMINDER_TIME' }
    data.reminderTime = time
  }
  return { ok: true, data }
}
