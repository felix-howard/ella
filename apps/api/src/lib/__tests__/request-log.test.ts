import { Hono } from 'hono'
import { logger } from 'hono/logger'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { hideLinkTokens, printRequestLog } from '../request-log'

const TOKEN = 'kJ3_x-9aZkJ3_x-9aZkJ3_x-9aZkJ3_x-9aZkJ3_x-9'

afterEach(() => vi.restoreAllMocks())

describe('request log', () => {
  it.each([
    [`<-- GET /public/tips/${TOKEN}`, '<-- GET /public/tips/[hidden]'],
    [`--> GET /public/tips/${TOKEN} 200 5ms`, '--> GET /public/tips/[hidden] 200 5ms'],
    [
      `--> PUT /public/tips/${TOKEN}/entries/2027-01-05?month=2027-01 409 5ms`,
      '--> PUT /public/tips/[hidden]/entries/2027-01-05?month=2027-01 409 5ms',
    ],
    [`<-- GET /PUBLIC/Tips/${TOKEN}?month=2027-01`, '<-- GET /PUBLIC/Tips/[hidden]?month=2027-01'],
    ['<-- GET /clients/cm123?page=2', '<-- GET /clients/cm123?page=2'],
  ])('%s', (line, expected) => {
    expect(hideLinkTokens(line)).toBe(expected)
  })

  it('keeps the link out of everything the logger prints', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const app = new Hono()
    app.use('*', logger(printRequestLog))
    app.get('/public/tips/:token', (c) => c.text('ok'))
    await app.request(`/public/tips/${TOKEN}`)
    expect(log).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(log.mock.calls)).not.toContain(TOKEN)
  })
})
