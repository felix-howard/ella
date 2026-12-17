// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const files = vi.hoisted(() => ({
  canShareFile: vi.fn(),
  shareFile: vi.fn(),
  downloadFrom: vi.fn(),
}))
vi.mock('../lib/share-file', () => files)
vi.mock('../../../lib/i18n', () => ({ default: { t: (key: string) => key } }))

import { ApiError } from '../../../lib/api-client'
import { tipApi, type TipReport } from '../lib/tip-api'
import { useReportSharing } from './use-report-sharing'
import type { TipPageState } from './use-tip-page'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const target = { workplaceId: 'a', period: '2027-01', version: 'v1' }
const report = { ...target, fileName: 'tip-report.pdf' } as TipReport
const refused = (code = 'TIP_REPORT_CHANGED', status = 409) => new ApiError(status, code, '')
const offline = new ApiError(0, 'NETWORK_ERROR', '')

const recordShare = vi.fn()
const reload = vi.fn()
const page = { recordShare, reload, isLoading: false } as unknown as TipPageState
const getReportPdf = vi.spyOn(tipApi, 'getReportPdf')

describe('sharing a report', () => {
  let root: ReturnType<typeof createRoot>
  let queryClient: QueryClient
  let sharing: ReturnType<typeof useReportSharing>

  const keep = (current: typeof sharing) => (sharing = current)
  function Probe({ shown }: { shown: TipReport }) {
    keep(useReportSharing('tok', shown, page))
    return null
  }
  const show = async (shown = report) => {
    await act(async () =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <Probe shown={shown} />
        </QueryClientProvider>
      )
    )
    await vi.waitFor(() => act(async () => expect(sharing.isPreparing).toBe(false)))
  }

  beforeEach(() => {
    vi.resetAllMocks()
    queryClient = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })
    root = createRoot(document.createElement('div'))
    getReportPdf.mockResolvedValue(new Blob(['%PDF']))
    recordShare.mockResolvedValue(undefined)
    files.canShareFile.mockReturnValue(true)
    files.shareFile.mockResolvedValue('opened')
  })
  afterEach(() => act(async () => root.unmount()))

  it('hands over the prepared file inside the tap, and notes it afterwards', async () => {
    await show()
    await act(async () => {
      sharing.share?.()
      // Before anything else is waited for
      expect(files.shareFile).toHaveBeenCalledTimes(1)
      expect(recordShare).not.toHaveBeenCalled()
    })
    const [file] = files.shareFile.mock.calls[0] as [File]
    expect([file.name, file.type]).toEqual(['tip-report.pdf', 'application/pdf'])
    expect(recordShare.mock.calls).toEqual([[target]])
    expect(sharing.notice).toBeNull()
  })

  it('notes nothing when the window was closed', async () => {
    files.shareFile.mockResolvedValue('closed')
    await show()
    await act(async () => sharing.share?.())
    expect(sharing.notice).toBe('closed')
    expect(recordShare).not.toHaveBeenCalled()
  })

  it('notes the version of the shared file, also when newer numbers came meanwhile', async () => {
    let choose: (result: string) => void = () => {}
    files.shareFile.mockReturnValue(new Promise((resolve) => (choose = resolve)))
    await show()
    await act(async () => sharing.share?.())
    await show({ ...report, version: 'v2' })
    recordShare.mockRejectedValue(refused())
    await act(async () => choose('opened'))
    expect(recordShare.mock.calls).toEqual([[target]])
    expect(sharing.notice).toBe('changed')
    expect(sharing.recordAgain).toBeUndefined()
  })

  it('can note the same share again when the answer is missing', async () => {
    recordShare.mockRejectedValueOnce(offline)
    await show()
    await act(async () => sharing.share?.())
    expect(sharing.recordAgain).toBeDefined()
    await show({ ...report, version: 'v2' })
    await act(async () => sharing.recordAgain?.())
    expect(recordShare.mock.calls).toEqual([[target], [target]])
    expect(sharing.notice).toBeNull()
    expect(files.shareFile).toHaveBeenCalledTimes(1)
  })

  it.each(['closed', 'failed'])('can still note a share after a second one %s', async (second) => {
    recordShare.mockRejectedValueOnce(offline)
    await show()
    await act(async () => sharing.share?.())
    files.shareFile.mockResolvedValue(second)
    await act(async () => sharing.share?.())
    expect(sharing.recordAgain).toBeDefined()
    await act(async () => sharing.recordAgain?.())
    expect(recordShare.mock.calls).toEqual([[target], [target]])
    expect(sharing.recordAgain).toBeUndefined()
  })

  it('says that a download failed, next to an earlier share that is not noted', async () => {
    recordShare.mockRejectedValue(offline)
    await show()
    await act(async () => sharing.share?.())
    files.shareFile.mockResolvedValue('failed')
    await act(async () => sharing.share?.())
    await act(async () => sharing.download())
    expect(sharing.notice).toBe('notDownloaded')
    expect(sharing.recordAgain).toBeDefined()
    expect(files.downloadFrom).not.toHaveBeenCalled()
  })

  it('offers the download when the browser shares no files, or failed to', async () => {
    files.shareFile.mockResolvedValue('failed')
    await show()
    await act(async () => sharing.share?.())
    expect(sharing.share).toBeUndefined()
    expect(recordShare).not.toHaveBeenCalled()
    files.canShareFile.mockReturnValue(false)
    await show()
    expect(sharing.share).toBeUndefined()
  })

  it('leaves the page for a download only after the API has noted it', async () => {
    recordShare.mockRejectedValueOnce(offline).mockRejectedValueOnce(refused())
    await show()
    for (const notice of ['notDownloaded', 'changed']) {
      await act(async () => sharing.download())
      expect(sharing.notice).toBe(notice)
      // Noting it without a file would be wrong
      expect(sharing.recordAgain).toBeUndefined()
    }
    expect(files.downloadFrom).not.toHaveBeenCalled()
    await act(async () => sharing.download())
    expect(files.downloadFrom.mock.calls).toEqual([[tipApi.reportDownloadUrl('tok', report)]])
  })

  it.each([
    ['TIP_REPORT_CHANGED', 409],
    ['TIP_REPORT_NOT_FOUND', 400],
    ['TIP_LINK_NOT_FOUND', 404],
  ])('reads the page again when the report is refused with %s', async (code, status) => {
    getReportPdf.mockRejectedValue(refused(code, status))
    await show()
    expect(reload).toHaveBeenCalledTimes(1)
    expect(getReportPdf).toHaveBeenCalledTimes(1)
    expect(sharing.hasNoPdf).toBe(true)
    getReportPdf.mockResolvedValue(new Blob(['%PDF']))
    await show({ ...report, version: 'v2' })
    expect(sharing.hasNoPdf).toBe(false)
    expect(sharing.share).toBeDefined()
  })

  it('tries again by itself when there was no answer', async () => {
    getReportPdf.mockRejectedValueOnce(offline)
    await show()
    expect(getReportPdf).toHaveBeenCalledTimes(2)
    expect(sharing.share).toBeDefined()
  })
})
