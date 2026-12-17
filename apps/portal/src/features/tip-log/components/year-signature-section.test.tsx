// @vitest-environment happy-dom
import { act, useImperativeHandle, type Ref } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const pad = vi.hoisted(() => ({ isEmpty: false }))
vi.mock('react-signature-canvas', () => ({
  default: function Pad({ ref }: { ref: Ref<unknown> }) {
    useImperativeHandle(ref, () => ({
      getCanvas: () => document.createElement('canvas'),
      isEmpty: () => pad.isEmpty,
      clear: () => {},
      toDataURL: () => 'data:image/png;base64,AAAA',
    }))
    return null
  },
}))
const files = vi.hoisted(() => ({ downloadFrom: vi.fn() }))
vi.mock('../lib/share-file', () => files)

import i18n from '../../../lib/i18n'
import { ApiError } from '../../../lib/api-client'
import type { TipPageState } from '../hooks/use-tip-page'
import { useYearToSign } from '../hooks/use-year-to-sign'
import { tipApi, type TipPageData, type TipYearReview, type TipYearSignature } from '../lib/tip-api'
import { YearDownloads } from './year-downloads'
import { YearSignatureSection, YearToSignNotice } from './year-signature-section'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const sums = { cash: '820.10', card: '610.25', total: '1430.35' }
const review: TipYearReview = {
  ...sums,
  year: 2027,
  months: Array.from({ length: 12 }, (_, index) => ({ ...sums, month: index + 1 })),
  startsOn: null,
  missingDays: ['2027-03-01', '2027-03-02'],
  loggedDays: 300,
  version: 'v1',
}
const open: TipYearSignature = {
  year: 2027,
  isYearOver: true,
  signedName: null,
  signedOn: null,
  isOutdated: false,
}
const signYear = vi.fn<TipPageState['signYear']>()
const reload = vi.fn()
const getYear = vi.spyOn(tipApi, 'getYear')

let root: ReturnType<typeof createRoot>
let queryClient: QueryClient
let container: HTMLElement

function Page({ data, updatedAt }: { data: TipPageData; updatedAt: number }) {
  const signing = useYearToSign(data)
  return (
    <>
      <YearToSignNotice data={data} onOpen={signing.open} />
      <YearSignatureSection
        token="tok"
        data={data}
        page={{ signYear, reload, updatedAt } as unknown as TipPageState}
        openYear={signing.openYear}
        onOpenYear={signing.setOpenYear}
      />
    </>
  )
}
const show = async (
  signature: Partial<TipYearSignature> = {},
  logDate = '2028-01-04',
  updatedAt = 1
) => {
  const data = {
    today: logDate,
    logDate,
    lockedYears: [],
    signatures: [{ ...open, ...signature }],
  } as unknown as TipPageData
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <Page data={data} updatedAt={updatedAt} />
      </QueryClientProvider>
    )
  )
  await settle()
}
/** Answers of the query client arrive with a timer */
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 5)))
const button = (text: string) =>
  [...container.querySelectorAll('button')].find((item) => item.textContent?.includes(text))
async function press(text: string) {
  await act(async () => button(text)!.click())
  await settle()
}
const checkbox = () => container.querySelector<HTMLInputElement>('input[type=checkbox]')!
async function typeName(name: string) {
  const input = container.querySelector<HTMLInputElement>('input:not([type=checkbox])')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, name)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

beforeAll(() => i18n.changeLanguage('en'))
beforeEach(() => {
  vi.resetAllMocks()
  queryClient = new QueryClient()
  pad.isEmpty = false
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    }
  )
  getYear.mockResolvedValue(review)
  signYear.mockResolvedValue(undefined)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  window.location.hash = ''
  vi.unstubAllGlobals()
})

describe('signing a year', () => {
  it('shows the numbers, what is missing and the statement before anything is signed', async () => {
    await show()
    await press('Check and sign 2027')
    expect(container.textContent).toContain('$1,430.35')
    expect(container.textContent).toContain('2 days are not logged:')
    expect(container.textContent).toContain('Mon, Mar 1 – Tue, Mar 2')
    expect(container.textContent).toContain(
      'I confirm the amounts in this log are true and complete.'
    )
    expect(container.textContent).toContain(
      'Tôi xác nhận các số liệu trong sổ này là đúng sự thật.'
    )
  })

  it('never says that nothing is missing without saying since when', async () => {
    getYear.mockResolvedValue({ ...review, missingDays: [], startsOn: '2027-07-20' })
    await show()
    await press('Check and sign 2027')
    expect(container.textContent).toContain('This log starts on Tuesday, July 20, 2027.')
    expect(container.textContent).toContain('Since then no day is missing.')
  })

  it('says it at once when the year can no longer be signed', async () => {
    getYear.mockRejectedValue(new ApiError(400, 'INVALID_YEAR', ''))
    await show()
    await press('Check and sign 2027')
    expect(getYear).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[role=alert]')?.textContent).toContain('could not be signed')
  })

  it('asks for the tick, the name and the drawing, then signs what was on screen', async () => {
    pad.isEmpty = true
    await show()
    await press('Check and sign 2027')
    await press('Sign 2027')
    expect(container.textContent).toContain('tick the box')
    await act(async () => checkbox().click())
    await press('Sign 2027')
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Type your full name.')
    await typeName('  Lan Nguyen ')
    await press('Sign 2027')
    expect(container.textContent).toContain('Sign in the box with your finger.')
    expect(signYear).not.toHaveBeenCalled()

    pad.isEmpty = false
    await press('Sign 2027')
    expect(signYear).toHaveBeenCalledWith(2027, {
      version: 'v1',
      signedName: 'Lan Nguyen',
      signaturePngDataUrl: 'data:image/png;base64,AAAA',
      hasStoppedWorking: false,
    })
    expect(container.textContent).toContain('Thank you. 2027 is signed.')
  })

  it('keeps the drawing when the numbers cannot be read again', async () => {
    await show()
    await press('Check and sign 2027')
    const nameField = container.querySelector('input:not([type=checkbox])')
    getYear.mockRejectedValue(new ApiError(400, 'X', ''))
    await show({}, '2028-01-04', Date.now() + 60_000)
    expect(getYear).toHaveBeenCalledTimes(2)
    expect(container.querySelector('input:not([type=checkbox])')).toBe(nameField)
  })

  it('takes the tick away when a day was changed meanwhile', async () => {
    await show()
    await press('Check and sign 2027')
    await act(async () => checkbox().click())
    await typeName('Lan Nguyen')
    signYear.mockRejectedValue(new ApiError(409, 'TIP_YEAR_CHANGED', ''))
    getYear.mockResolvedValue({ ...review, total: '1500.00', version: 'v2' })
    await press('Sign 2027')
    expect(reload).toHaveBeenCalled()
    expect(container.textContent).toContain('A day was just changed')
    expect(container.textContent).toContain('$1,500.00')
    expect(checkbox().checked).toBe(false)
  })

  it('signs the running year only for who says that they stopped working', async () => {
    await show({ isYearOver: false }, '2027-08-10')
    expect(button('Check and sign')).toBeUndefined()
    await press('I stopped working in 2027')
    expect(container.textContent).toContain('Sign now only if no more tips will come in 2027.')
    await act(async () => checkbox().click())
    await typeName('Lan Nguyen')
    await press('Sign 2027')
    expect(signYear.mock.lastCall![1].hasStoppedWorking).toBe(true)
  })

  it('opens the year from the link in the January text', async () => {
    window.location.hash = '#y'
    await show()
    expect(checkbox()).not.toBeNull()
  })

  it('shows who signed and when, and asks for nothing more', async () => {
    await show({ signedName: 'Lan Nguyen', signedOn: '2028-01-03' })
    expect(container.textContent).toContain('Signed by Lan Nguyen on Monday, January 3, 2028.')
    expect(container.querySelectorAll('button')).toHaveLength(0)
  })

  it('says at the top that a change made the signature void', async () => {
    await show({ isOutdated: true })
    expect(container.textContent!.match(/changed after you signed/g)).toHaveLength(2)
  })
})

describe('downloading a year', () => {
  const getPage = vi.spyOn(tipApi, 'getPage')
  const showDownloads = () =>
    act(async () => root.render(<YearDownloads token="tok" month="2027-12" />))

  it('makes sure that there is a file before the browser leaves for it', async () => {
    getPage.mockResolvedValue({ year: { total: '1.00' } } as TipPageData)
    await showDownloads()
    await press('Excel')
    expect(getPage).toHaveBeenCalledWith('tok', '2027-12')
    expect(files.downloadFrom.mock.lastCall![0]).toMatch(/\/tok\/years\/2027\/xlsx$/)
  })

  it.each([
    ['the connection is lost', () => Promise.reject(new ApiError(0, 'NETWORK_ERROR', ''))],
    ['all days are gone', async () => ({ year: { total: '0.00' } }) as TipPageData],
  ])('stays on the page when %s', async (_case, answer) => {
    getPage.mockImplementation(answer)
    await showDownloads()
    await press('PDF')
    expect(files.downloadFrom).not.toHaveBeenCalled()
    expect(container.textContent).toContain('The file was not downloaded.')
  })
})
