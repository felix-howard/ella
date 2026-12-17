/** First guess of a tech's timezone from the state of the tax office. Staff can correct it. */

const ZONE_STATES: Readonly<Record<string, string>> = {
  'America/New_York': 'CT DC DE FL GA KY MA MD ME NC NH NJ NY OH PA RI SC VA VT WV',
  'America/Detroit': 'MI',
  'America/Indiana/Indianapolis': 'IN',
  'America/Chicago': 'AL AR IA IL KS LA MN MO MS ND NE OK SD TN TX WI',
  'America/Denver': 'CO MT NM UT WY',
  'America/Boise': 'ID',
  'America/Phoenix': 'AZ',
  'America/Los_Angeles': 'CA NV OR WA',
  'America/Anchorage': 'AK',
  'Pacific/Honolulu': 'HI',
  'America/Puerto_Rico': 'PR',
}

const DEFAULT_TIMEZONE = 'America/Chicago'

const STATE_TIMEZONES = new Map(
  Object.entries(ZONE_STATES).flatMap(([timezone, states]) =>
    states.split(' ').map((state) => [state, timezone] as const)
  )
)

/** The zone most people in that state live in; Central time when the state is unknown */
export function timezoneForState(state: string | null | undefined): string {
  return STATE_TIMEZONES.get(state?.trim().toUpperCase() ?? '') ?? DEFAULT_TIMEZONE
}
