// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../lib/i18n'
import { ApiError } from '../../lib/api-client'
import { tipLogApi, type TipSalonReport, type TipStaffLog } from '../../lib/tip-log-api'
import { toast } from '../../stores/toast-store'
import { TipReportsCard } from './tip-reports-card'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const report = (changed: Partial<TipSalonReport>): TipSalonReport => ({
  workplaceId: 'a',
  period: '2027-01',
  isOver: true,
  cash: '820.10',
  card: '610.25',
  total: '1430.35',
  status: 'NOT_SHARED',
  sharedOn: null,
  fileName: 'tip-report-2027-01-lan.pdf',
  ...changed,
})
const logWith = (changed: Partial<TipStaffLog>) =>
  ({
    id: 'log1',
    today: '2027-02-10',
    year: { year: 2027 },
    workplaces: [{ id: 'a', name: 'Queen Nails', isActive: true }],
    reports: [report({})],
    salonReports: { lastSharedMonth: null, openMonths: ['2027-01'] },
    ...changed,
  }) as TipStaffLog

let root: ReturnType<typeof createRoot>
async function show(tipLog: TipStaffLog) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <TipReportsCard tipLog={tipLog} />
      </QueryClientProvider>
    )
  )
  return container
}
const buttons = () => [...document.querySelectorAll('button')]

describe('reports for the salon, as staff see them', () => {
  beforeAll(() => i18n.changeLanguage('en'))
  beforeEach(() => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x') }))
    URL.revokeObjectURL = vi.fn()
  })
  afterEach(async () => {
    await act(async () => root.unmount())
    document.body.replaceChildren()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('shows the last month shared, what is open, and the year on screen', async () => {
    const container = await show(
      logWith({
        reports: [
          report({ period: '2027-02', isOver: false, total: '7.77' }),
          report({ status: 'CHANGED', sharedOn: '2027-02-01' }),
          report({ period: '2026-12', total: '999.99' }),
        ],
        salonReports: { lastSharedMonth: '2027-01', openMonths: ['2027-01', '2026-12'] },
      })
    )
    const text = container.textContent
    expect(text).toContain('January 2027, December 2026')
    expect(text).toContain('Month is not over')
    expect(text).toContain('Numbers changed after it was opened to share on')
    expect(text).toContain('$1,430.35')
    expect(text).not.toContain('$999.99')
    expect(buttons()).toHaveLength(2)
  })

  it('downloads the PDF and explains a refusal', async () => {
    const pdf = vi.spyOn(tipLogApi, 'reportPdf').mockResolvedValue(new Blob(['%PDF']))
    const saved = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const failed = vi.spyOn(toast, 'error').mockImplementation(() => '')
    await show(logWith({}))
    await act(async () => buttons()[0].click())
    expect(pdf).toHaveBeenCalledWith('log1', expect.objectContaining({ period: '2027-01' }))
    expect((saved.mock.contexts[0] as HTMLAnchorElement).download).toBe(
      'tip-report-2027-01-lan.pdf'
    )
    pdf.mockRejectedValue(new ApiError(400, 'TIP_REPORT_NOT_FOUND', ''))
    await act(async () => buttons()[0].click())
    await vi.waitFor(() =>
      expect(failed).toHaveBeenCalledWith(i18n.t('tipLog.error.TIP_REPORT_NOT_FOUND'))
    )
  })

  it('offers no PDF for a salon without a name', async () => {
    const container = await show(logWith({ workplaces: [{ id: 'a', name: null, isActive: true }] }))
    expect(buttons()[0].disabled).toBe(true)
    expect(container.textContent).toContain('A report needs the salon name')
  })
})
