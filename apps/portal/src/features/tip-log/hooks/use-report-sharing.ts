/**
 * Making the PDF of one report and handing it to another app. A share only counts
 * after the tech chose an app; the numbers in that PDF are sent along, so that old
 * ones never count.
 */
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { canShareFile, downloadFrom, shareFile } from '../lib/share-file'
import { describeFailure, tipApi, type TipReport, type TipReportTarget } from '../lib/tip-api'
import type { TipPageState } from './use-tip-page'

/** What to tell the tech after the last try */
export type SharingNotice = 'closed' | 'changed' | 'notDownloaded'

/** There is no such report any more: its numbers or the link changed, or all its tips are gone */
const isRefused = (error: unknown) => describeFailure(error).type !== 'unanswered'

export function useReportSharing(token: string, report: TipReport, page: TipPageState) {
  const { workplaceId, period, version, fileName } = report
  const target: TipReportTarget = { workplaceId, period, version }
  const [isBusy, setIsBusy] = useState(false)
  const [notice, setNotice] = useState<SharingNotice | null>(null)
  /** The browser said it can share files, and then did not: offer the download from now on */
  const [hasShareFailed, setHasShareFailed] = useState(false)
  /** Shared, but the answer that it was noted is missing. Stays until there is one. */
  const [unrecorded, setUnrecorded] = useState<TipReportTarget | null>(null)

  // Ready before the tap: phones open the share window only right after one
  const pdf = useQuery({
    queryKey: ['tip-report', token, workplaceId, period, version],
    queryFn: async () => {
      const blob = await tipApi.getReportPdf(token, target)
      return new File([blob], fileName, { type: 'application/pdf' })
    },
    staleTime: Infinity,
    networkMode: 'always',
    retry: (failures, error) => failures < 2 && describeFailure(error).type === 'unanswered',
  })
  const isOutdated = pdf.isError && isRefused(pdf.error)
  const { reload } = page
  // The page has older numbers than the API: the new ones bring a new version
  useEffect(() => {
    if (isOutdated) reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each outdated version
  }, [isOutdated, version])

  async function record(shared: TipReportTarget): Promise<'noted' | 'refused' | 'unanswered'> {
    setIsBusy(true)
    setNotice(null)
    try {
      await page.recordShare(shared)
      setUnrecorded(null)
      return 'noted'
    } catch (error) {
      if (!isRefused(error)) return 'unanswered'
      setUnrecorded(null)
      return 'refused'
    } finally {
      setIsBusy(false)
    }
  }

  async function recordShared(shared: TipReportTarget) {
    const result = await record(shared)
    if (result === 'refused') setNotice('changed')
    if (result === 'unanswered') setUnrecorded(shared)
  }

  async function share(file: File) {
    setIsBusy(true)
    setNotice(null)
    const result = await shareFile(file)
    setIsBusy(false)
    if (result === 'opened') await recordShared(target)
    else if (result === 'closed') setNotice('closed')
    else setHasShareFailed(true)
  }

  // Noted first: the answer shows that the API is there and still has these numbers
  async function download() {
    const result = await record(target)
    if (result === 'noted') downloadFrom(tipApi.reportDownloadUrl(token, target))
    else setNotice(result === 'refused' ? 'changed' : 'notDownloaded')
  }

  const file = pdf.data
  const isPreparing = pdf.isFetching || (isOutdated && page.isLoading)
  return {
    isPreparing,
    hasNoPdf: pdf.isError && !isPreparing,
    prepareAgain: () => {
      if (isOutdated) reload()
      void pdf.refetch()
    },
    /** Undefined when this browser cannot share files */
    share: file && !hasShareFailed && canShareFile(file) ? () => void share(file) : undefined,
    download: () => void download(),
    isBusy,
    notice,
    /** Only while an earlier share could not be noted */
    recordAgain: unrecorded ? () => void recordShared(unrecorded) : undefined,
  }
}
