import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../lib/i18n', () => ({ default: { t: (key: string) => key } }))

import { describeFailure, isDeadLink, tipApi } from './tip-api'

const DAY = { cashAmount: '45.00', cardAmount: '30.00', isDayOff: false, note: null }
const TARGET = { date: '2027-01-05', workplaceId: 'w1', expected: DAY }

function answer(status: number, body: object) {
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('tip page API', () => {
  it('sends what the page showed, and no amounts for a day off', async () => {
    const fetch = answer(200, { data: { displayName: 'Lan' } })
    const dayOff = { ...DAY, isDayOff: true, note: 'Sick' }
    expect(await tipApi.saveDay('tok', '2027-01', TARGET, dayOff)).toEqual({ displayName: 'Lan' })
    const [url, options] = fetch.mock.calls[0]
    expect(url).toMatch(/\/public\/tips\/tok\/entries\/2027-01-05\?month=2027-01$/)
    expect(JSON.parse(options.body)).toEqual({
      workplaceId: 'w1',
      expected: DAY,
      isDayOff: true,
      note: 'Sick',
    })
  })

  it('sends the amounts of a working day, and no month when none is shown', async () => {
    const fetch = answer(200, { data: { displayName: 'Lan' } })
    const values = { cashAmount: '50.00', cardAmount: '0.00', isDayOff: false, note: null }
    await tipApi.saveDay('tok', null, TARGET, values)
    const [url, options] = fetch.mock.calls[0]
    expect(url).toMatch(/\/public\/tips\/tok\/entries\/2027-01-05$/)
    expect(options.method).toBe('PUT')
    expect(JSON.parse(options.body)).toEqual({
      workplaceId: 'w1',
      expected: DAY,
      isDayOff: false,
      cashAmount: '50.00',
      cardAmount: '0.00',
      note: null,
    })
  })

  describe('reports for a salon', () => {
    const report = { workplaceId: 'w1', period: '2027-01', version: 'v1' }

    it('gets the PDF of the version on screen, without naming this page elsewhere', async () => {
      const fetch = vi.fn().mockResolvedValue(new Response('%PDF'))
      vi.stubGlobal('fetch', fetch)
      expect(await (await tipApi.getReportPdf('tok', report)).text()).toBe('%PDF')
      const [url, options] = fetch.mock.calls[0]
      expect(url).toMatch(/\/public\/tips\/tok\/reports\/2027-01\/pdf\?workplaceId=w1&version=v1$/)
      expect(options.referrerPolicy).toBe('no-referrer')
    })

    it('says when the numbers changed, also instead of a file', async () => {
      answer(409, { error: 'TIP_REPORT_CHANGED' })
      const failure = await tipApi.getReportPdf('tok', report).catch(describeFailure)
      expect(failure).toEqual({ type: 'refused', code: 'TIP_REPORT_CHANGED' })
    })

    it('remembers a share even when the phone switches to another app', async () => {
      const fetch = answer(200, { data: { displayName: 'Lan' } })
      await tipApi.recordShare('tok', '2027-02', report)
      const [url, options] = fetch.mock.calls[0]
      expect(url).toMatch(/\/tips\/tok\/reports\/2027-01\/shares\?month=2027-02$/)
      expect(options).toMatchObject({ method: 'POST', keepalive: true })
      expect(JSON.parse(options.body)).toEqual({ workplaceId: 'w1', version: 'v1' })
    })

    it('links to a download with the numbers of now', () => {
      expect(tipApi.reportDownloadUrl('tok', report)).toMatch(
        /^https?:.*\/public\/tips\/tok\/reports\/2027-01\/pdf\?workplaceId=w1$/
      )
    })
  })

  it('recognizes a day that was changed meanwhile, also when it is empty now', async () => {
    const failure = async (current: typeof DAY | null) => {
      answer(409, { error: 'TIP_DAY_CHANGED', details: { current } })
      return tipApi.deleteDay('tok', null, TARGET).catch(describeFailure)
    }
    expect(await failure(DAY)).toEqual({ type: 'changed', current: DAY })
    expect(await failure(null)).toEqual({ type: 'changed', current: null })
  })

  it('tells a refusal from a missing answer, which is worth sending again', async () => {
    const failure = async (status: number, error: string) => {
      answer(status, { error })
      return tipApi.deleteDay('tok', null, TARGET).catch(describeFailure)
    }
    expect(await failure(423, 'YEAR_LOCKED')).toEqual({ type: 'refused', code: 'YEAR_LOCKED' })
    expect(await failure(429, 'RATE_LIMITED')).toEqual({ type: 'unanswered' })
    expect(await failure(502, 'BAD_GATEWAY')).toEqual({ type: 'unanswered' })
    expect(describeFailure(new TypeError('Failed to fetch'))).toEqual({ type: 'unanswered' })
  })

  it('recognizes a dead link', async () => {
    answer(404, { error: 'TIP_LINK_NOT_FOUND' })
    expect(await tipApi.getPage('tok', null).catch(isDeadLink)).toBe(true)
    answer(500, {})
    expect(await tipApi.getPage('tok', null).catch(isDeadLink)).toBe(false)
  })

  it('gives up on a connection that never answers', async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'fetch',
      (_url: string, { signal }: RequestInit) =>
        new Promise((_resolve, reject) =>
          signal?.addEventListener('abort', () => reject(new Error('aborted')))
        )
    )
    const result = tipApi.getPage('tok', null).catch((error) => error.code)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(await result).toBe('NETWORK_ERROR')
  })
})
