// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const files = vi.hoisted(() => ({ saveFile: vi.fn() }))
vi.mock('../../lib/save-file', () => files)

import i18n from '../../lib/i18n'
import { ApiError } from '../../lib/api-client'
import { tipLogApi, type TipStaffLog, type TipYearSignature } from '../../lib/tip-log-api'
import { toast } from '../../stores/toast-store'
import { TipYearRecord } from './tip-year-record'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const unsigned: TipYearSignature = {
  year: 2027,
  isYearOver: true,
  signedName: null,
  signedOn: null,
  isOutdated: false,
}
type YearRecord = TipStaffLog['yearRecord']
let root: ReturnType<typeof createRoot>
async function show(record: Partial<YearRecord> = {}, signatures = [unsigned]) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  const tipLog = {
    id: 'log1',
    year: { year: 2027 },
    signatures,
    yearRecord: {
      current: null,
      former: [],
      hasDays: true,
      fileName: 'tip-log-2027-lan',
      ...record,
    },
  } as unknown as TipStaffLog
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <TipYearRecord tipLog={tipLog} />
      </QueryClientProvider>
    )
  )
  return container
}
const press = (text: string) =>
  act(async () =>
    [...document.querySelectorAll('button')].find((item) => item.textContent === text)!.click()
  )

describe('the record of a year', () => {
  beforeAll(() => i18n.changeLanguage('en'))
  beforeEach(() => files.saveFile.mockReset())
  afterEach(async () => {
    await act(async () => root.unmount())
    document.body.replaceChildren()
    vi.restoreAllMocks()
  })

  it('shows who signed and when', async () => {
    const current = { signedName: 'Lan Nguyen', signedOn: '2028-01-03' }
    expect((await show({ current })).textContent).toContain(
      'Signed by Lan Nguyen on Monday, January 3, 2028.'
    )
  })

  it.each([
    [true, 'The tech can sign on the tip page.'],
    [false, 'The tech can sign from December 31'],
  ])('says what is open when the year being over is %s', async (isYearOver, text) => {
    expect((await show({}, [{ ...unsigned, isYearOver }])).textContent).toContain(text)
  })

  it('says why an earlier signature no longer counts', async () => {
    const former = [
      {
        signedName: 'Lan Nguyen',
        signedOn: '2028-01-03',
        clearedOn: '2028-01-05',
        clearedSource: 'STAFF' as const,
        clearedByName: 'Maria',
      },
    ]
    const { textContent } = await show({ former })
    expect(textContent).toContain('the tech has to sign again')
    expect(textContent).toContain('a day was changed on Wednesday, January 5, 2028 by Maria.')
    // A year too old to be signed again
    await act(async () => root.unmount())
    const old = (await show({ former }, [])).textContent
    expect(old).toContain('so the signature no longer counts')
    expect(old).not.toContain('sign again')
  })

  it('says nothing about signing for years without it', async () => {
    expect((await show({}, [])).textContent).toBe('ExcelPDF')
  })

  it('offers no file of an empty year', async () => {
    expect((await show({ hasDays: false }, [])).textContent).toBe('')
  })

  it('saves the file of the shown year', async () => {
    const blob = new Blob(['x'])
    const yearFile = vi.spyOn(tipLogApi, 'yearFile').mockResolvedValue(blob)
    await show()
    await press('Excel')
    expect(yearFile).toHaveBeenCalledWith('log1', 2027, 'xlsx')
    expect(files.saveFile).toHaveBeenCalledWith(blob, 'tip-log-2027-lan.xlsx')
  })

  it('says it when the year became empty meanwhile', async () => {
    vi.spyOn(tipLogApi, 'yearFile').mockRejectedValue(new ApiError(400, 'NOTHING_LOGGED', ''))
    const error = vi.spyOn(toast, 'error')
    await show()
    await press('PDF')
    expect(error).toHaveBeenCalledWith('Nothing is logged in this year any more.')
    expect(files.saveFile).not.toHaveBeenCalled()
  })
})
