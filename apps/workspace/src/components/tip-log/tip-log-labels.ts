/** Names and times as staff read them */
import type { TFunction } from 'i18next'
import { formatPhoneInput } from '../../lib/formatters'
import type { TipWorkplace } from '../../lib/tip-log-api'

const LOCALES: Record<string, string> = { vi: 'vi-VN', en: 'en-US' }
const localeOf = (language: string) => LOCALES[language] ?? LOCALES.en

const TIMEZONES = [
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Phoenix',
  'America/Los_Angeles',
  'America/Anchorage',
  'Pacific/Honolulu',
  'America/Puerto_Rico',
]

/** "Central Time (Chicago)" */
export function timezoneLabel(timezone: string, language: string): string {
  const name = new Intl.DateTimeFormat(localeOf(language), {
    timeZone: timezone,
    timeZoneName: 'longGeneric',
  })
    .formatToParts(new Date())
    .find(({ type }) => type === 'timeZoneName')?.value
  const city = timezone.slice(timezone.lastIndexOf('/') + 1).replaceAll('_', ' ')
  return name ? `${name} (${city})` : city
}

/** Zones of the US, plus the current one when it is another */
export function timezoneOptions(current: string, language: string) {
  const zones = TIMEZONES.includes(current) ? TIMEZONES : [current, ...TIMEZONES]
  return zones.map((value) => ({ value, label: timezoneLabel(value, language) }))
}

/** "Dec 17, 2026, 8:30 PM" on the clock of the reader, as everywhere else in the workspace */
export function formatMoment(iso: string, language: string): string {
  return new Intl.DateTimeFormat(localeOf(language), {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso))
}

/** A salon without a name is called by its place in the list, as in the texts */
export function workplaceLabel(
  workplaces: TipWorkplace[],
  workplaceId: string,
  t: TFunction
): string {
  const index = workplaces.findIndex(({ id }) => id === workplaceId)
  return workplaces[index]?.name || t('tipLog.unnamedSalon', { number: index + 1 })
}

/**
 * A US number while it is typed or pasted: "+1 713 555 0147" -> "(713) 555-0147".
 * Area codes never start with 1, so a leading 1 is always the country.
 */
export function usPhoneInput(value: string): string {
  return formatPhoneInput(value.replace(/\D/g, '').replace(/^1/, ''))
}

export const isCompletePhone = (phone: string) => /^\(\d{3}\) \d{3}-\d{4}$/.test(phone)
