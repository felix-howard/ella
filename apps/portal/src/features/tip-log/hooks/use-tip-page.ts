/**
 * Data of the tip page. Each change answers with the fresh page, which replaces
 * what is on screen in one go: totals never disagree with the days.
 */
import { useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { TipDayValues } from '@ella/shared/tip-log'
import { ApiError } from '../../../lib/api-client'
import {
  describeFailure,
  isDeadLink,
  tipApi,
  type TipDayTarget,
  type TipPageData,
  type TipReportTarget,
  type TipSettings,
  type TipYearSigning,
} from '../lib/tip-api'
import { tipPageCache } from '../lib/tip-page-cache'

const MAX_READ_RETRIES = 2

/** Gets the month on screen */
type Change = (month: string | null) => Promise<TipPageData>

/** A wrong link or a refused request gives the same answer again; a lost connection may not */
export const canRetryRead = (failures: number, error: unknown) =>
  failures < MAX_READ_RETRIES &&
  !(error instanceof ApiError && error.status >= 400 && error.status < 500)

/** The months that can be opened move on at New Year, also for a page left open */
const isMonthOver = (error: unknown) => {
  const failure = describeFailure(error)
  return failure.type === 'refused' && failure.code === 'INVALID_MONTH'
}

export function useTipPage(token: string) {
  const queryClient = useQueryClient()
  // null follows the day to log now, so a page left open moves on to the next month
  const [month, setMonth] = useState<string | null>(null)
  const [loadingMonth, setLoadingMonth] = useState<string | null>(null)
  const [failedMonth, setFailedMonth] = useState<string | null>(null)

  const cache = tipPageCache(queryClient, token)
  const query = useQuery({
    ...cache.query(month),
    retry: canRetryRead,
    placeholderData: keepPreviousData,
  })
  if (month !== null && isMonthOver(query.error)) setMonth(null)

  const mutation = useMutation({
    networkMode: 'always',
    // One change at a time, so that an older answer never replaces a newer one
    scope: { id: `tip-page-${token}` },
    mutationFn: (change: Change) => cache.change(month, () => change(month)),
  })

  /** Keeps the page on screen until the other month has arrived; false when it did not */
  async function showMonth(next: string): Promise<boolean> {
    setLoadingMonth(next)
    setFailedMonth(null)
    try {
      await cache.load(next)
      setMonth(next)
      return true
    } catch (error) {
      setFailedMonth(next)
      if (isDeadLink(error) || isMonthOver(error)) void query.refetch()
      return false
    } finally {
      setLoadingMonth(null)
    }
  }

  const change = (run: Change): Promise<void> => mutation.mutateAsync(run)

  return {
    data: query.data,
    isLinkDead: isDeadLink(query.error),
    loadError: query.error,
    isLoading: query.isFetching,
    updatedAt: query.dataUpdatedAt,
    reload: () => void query.refetch(),

    showMonth,
    loadingMonth,
    failedMonth,

    saveDay: (target: TipDayTarget, values: TipDayValues) =>
      change((shown) => tipApi.saveDay(token, shown, target, values)),
    deleteDay: (target: TipDayTarget) => change((shown) => tipApi.deleteDay(token, shown, target)),
    updateSettings: (settings: TipSettings) =>
      change((shown) => tipApi.updateSettings(token, shown, settings)),
    acceptReminders: () => change((shown) => tipApi.acceptReminders(token, shown)),
    recordShare: (target: TipReportTarget) =>
      change((shown) => tipApi.recordShare(token, shown, target)),
    signYear: (year: number, signing: TipYearSigning) =>
      change((shown) => tipApi.signYear(token, shown, year, signing)),
    nameWorkplace: (workplaceId: string, name: string) =>
      change((shown) => tipApi.nameWorkplace(token, shown, workplaceId, name)),
  }
}

export type TipPageState = ReturnType<typeof useTipPage>
