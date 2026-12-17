/** Search, filter and page of the tip log list, as kept in the address */
import type { TipLogStatus } from '../../lib/tip-log-api'

export const TIP_LOG_STATUSES = [
  'ACTIVE',
  'QUIET',
  'INVITED',
  'PAUSED',
  'STOPPED',
] as const satisfies readonly TipLogStatus[]

export interface TipLogListSearch {
  q?: string
  status?: TipLogStatus
  page?: number
}

const MAX_SEARCH_LENGTH = 100
const MAX_PAGE = 10_000

/** Drops whatever is not valid, instead of showing an error for an old or edited address */
export function parseTipLogListSearch(search: Record<string, unknown>): TipLogListSearch {
  // The router turns a search for "0147" into a number
  const q = ['string', 'number'].includes(typeof search.q)
    ? String(search.q).trim().slice(0, MAX_SEARCH_LENGTH)
    : ''
  const page = Number(search.page)
  return {
    q: q || undefined,
    status: TIP_LOG_STATUSES.find((status) => status === search.status),
    page: Number.isInteger(page) && page > 1 && page <= MAX_PAGE ? page : undefined,
  }
}
