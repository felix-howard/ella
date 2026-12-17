import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../lib/i18n', () => ({ default: { t: (key: string) => key } }))

import { tipApi, type TipEntry, type TipPageData } from './tip-api'
import { tipPageCache } from './tip-page-cache'

const entry = (date: string, cashAmount: string) => ({ date, cashAmount }) as TipEntry
const pageOf = (displayName: string, entries: TipEntry[] = []) =>
  ({ displayName, logDate: '2027-03-20', entries }) as TipPageData

/** A request that is answered when the test says so */
function pending() {
  let answer: (page: TipPageData) => void = () => {}
  const promise = new Promise<TipPageData>((resolve) => (answer = resolve))
  return { promise, answer }
}

describe('months of the tip page', () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const cache = tipPageCache(queryClient, 'tok')
  const getPage = vi.spyOn(tipApi, 'getPage')
  const shown = (month: string | null) =>
    queryClient.getQueryData<TipPageData>(cache.query(month).queryKey)?.displayName

  beforeEach(() => {
    vi.useFakeTimers()
    queryClient.clear()
    getPage.mockReset()
  })
  afterEach(() => vi.useRealTimers())

  it('keeps a known month while a change is saved at the moment it is opened', async () => {
    getPage.mockResolvedValueOnce(pageOf('February'))
    await cache.load('2027-02')
    await vi.advanceTimersByTimeAsync(11_000)

    const change = pending()
    const changed = cache.change(null, () => change.promise)
    await vi.advanceTimersByTimeAsync(0)
    getPage.mockReturnValueOnce(pending().promise)
    const opened = cache.load('2027-02')
    await vi.advanceTimersByTimeAsync(0)
    change.answer(pageOf('March, saved'))
    await changed
    await opened
    expect(shown(null)).toBe('March, saved')
    expect(shown('2027-02')).toBe('February')

    // Its totals may be old by now, so it is read again
    getPage.mockResolvedValueOnce(pageOf('February, new'))
    await cache.load('2027-02')
    expect(shown('2027-02')).toBe('February, new')
  })

  it('shows the saved day to log now on every month, also before it is read again', async () => {
    const february = entry('2027-02-10', '10.00')
    getPage.mockResolvedValueOnce(pageOf('February', [february, entry('2027-03-20', '5.00')]))
    await cache.load('2027-02')
    const entries = () =>
      queryClient.getQueryData<TipPageData>(cache.query('2027-02').queryKey)?.entries

    const saved = [entry('2027-03-19', '7.00'), entry('2027-03-20', '45.00')]
    await cache.change(null, async () => pageOf('March', saved))
    expect(entries()).toEqual([february, entry('2027-03-20', '45.00')])
    await cache.change(null, async () => pageOf('March'))
    expect(entries()).toEqual([february])

    getPage.mockResolvedValueOnce(pageOf('February, new'))
    await cache.load('2027-02')
    expect(shown('2027-02')).toBe('February, new')
  })

  it('keeps the reports for the salon and the signatures the same on every month', async () => {
    const withReport = (name: string, status: string) =>
      ({
        ...pageOf(name),
        reports: [{ status }],
        signatures: [{ signedName: status }],
      }) as TipPageData
    getPage.mockResolvedValueOnce(withReport('February', 'NOT_SHARED'))
    await cache.load('2027-02')
    await cache.change(null, async () => withReport('March', 'SHARED'))
    const february = queryClient.getQueryData<TipPageData>(cache.query('2027-02').queryKey)
    expect(february?.reports).toEqual([{ status: 'SHARED' }])
    expect(february?.signatures).toEqual([{ signedName: 'SHARED' }])
  })

  it('reads a new month again when a change stopped the first read', async () => {
    getPage.mockReturnValueOnce(pending().promise).mockResolvedValueOnce(pageOf('January'))
    const opened = cache.load('2027-01')
    await cache.change(null, async () => pageOf('March'))
    await opened
    expect(shown('2027-01')).toBe('January')
  })

  it('never shows the answer of a read that is older than the change', async () => {
    const read = pending()
    getPage.mockReturnValueOnce(read.promise)
    const change = pending()
    const changed = cache.change('2027-03', () => change.promise)
    await vi.advanceTimersByTimeAsync(0)
    const reading = queryClient.fetchQuery(cache.query('2027-03')).catch(() => {})
    change.answer(pageOf('new'))
    await changed
    read.answer(pageOf('old'))
    await reading
    expect(shown('2027-03')).toBe('new')
  })

  it('reads everything again after a failed change, because it may have been saved', async () => {
    getPage.mockResolvedValue(pageOf('before'))
    await cache.load('2027-03')
    await expect(cache.change('2027-03', () => Promise.reject(new Error('lost')))).rejects.toThrow()
    getPage.mockResolvedValue(pageOf('after'))
    await cache.load('2027-03')
    expect(shown('2027-03')).toBe('after')
  })
})
