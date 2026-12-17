import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import i18n from '../../../lib/i18n'
import type { TipPageState } from '../hooks/use-tip-page'
import type { TipPageData, TipReport } from '../lib/tip-api'
import { SalonReportPreview } from './salon-report-preview'
import { SalonReportSection } from './salon-report-section'

const sums = { cash: '820.10', card: '610.25', total: '1430.35' }
const report: TipReport = {
  ...sums,
  workplaceId: 'a',
  period: '2027-01',
  isOver: true,
  through: '2027-01-31',
  yearToDate: { cash: '1820.10', card: '12610.25', total: '14430.35' },
  status: 'NOT_SHARED',
  sharedOn: null,
  version: 'v1',
  fileName: 'tip-report-2027-01-lan.pdf',
}
const page = { reload: vi.fn() } as unknown as TipPageState
const show = (reports: TipReport[], names: (string | null)[] = ['Queen Nails']) =>
  renderToStaticMarkup(
    <SalonReportSection
      token="tok"
      page={page}
      data={
        {
          displayName: 'Lan',
          today: '2027-02-10',
          reports,
          workplaces: names.map((name, index) => ({ id: 'abc'[index], name, isActive: true })),
        } as unknown as TipPageData
      }
    />
  )

describe('the report section', () => {
  beforeAll(() => i18n.changeLanguage('en'))

  it('is not there before the first tips', () => {
    expect(show([])).toBe('')
  })

  it('never claims that the salon received anything', () => {
    const html = show([{ ...report, status: 'SHARED', sharedOn: '2027-02-01' }])
    expect(html).toContain('Opened to share on')
    expect(html).toContain('Ella does not know whether the salon got it.')
    expect(html).not.toMatch(/\bsent\b|received/i)
  })

  it('asks to send again after a change', () => {
    const html = show([{ ...report, status: 'CHANGED', sharedOn: '2027-02-01' }])
    expect(html).toContain('Numbers changed, send again.')
    expect(html).toContain('1 month to share')
  })

  it('lets the tech choose a salon only when there are several', () => {
    expect(show([report]).match(/<select/g)).toHaveLength(1)
    const html = show([report, { ...report, workplaceId: 'b' }], ['Queen Nails', null])
    expect(html.match(/<select/g)).toHaveLength(2)
    expect(html).toContain('Salon 2')
  })

  it('asks for the name of the salon first', () => {
    const html = show([report], [null])
    expect(html).toContain('This salon has no name yet')
    expect(html).not.toContain('See the report')
  })

  it('previews exactly what the PDF says', () => {
    const preview = (shown: TipReport) =>
      renderToStaticMarkup(
        <QueryClientProvider client={new QueryClient()}>
          <SalonReportPreview
            token="tok"
            page={page}
            report={shown}
            displayName="Lan"
            salonName="Queen Nails"
            periodName="January 2027"
          />
        </QueryClientProvider>
      )
    const html = preview(report)
    for (const text of ['Lan', 'Queen Nails', 'January 2027', '$820.10', '$610.25', '$1,430.35']) {
      expect(html).toContain(text)
    }
    expect(html).toContain('$14,430.35')
    expect(html).not.toContain('not over')
    expect(preview({ ...report, isOver: false, through: '2027-01-17' })).toContain('not over')
    expect(preview({ ...report, period: '2026' })).not.toContain('Year to date')
  })
})
