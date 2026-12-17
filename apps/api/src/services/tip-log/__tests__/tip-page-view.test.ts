import { beforeEach, describe, expect, it, vi } from 'vitest'

const findFirst = vi.hoisted(() => vi.fn())
vi.mock('../../../lib/db', () => ({ prisma: { tipLog: { findFirst } } }))

import { findTipLogByToken } from '../tip-page-view'

describe('looking up a personal link', () => {
  beforeEach(() => {
    findFirst.mockReset()
  })

  it('never repeats the link in an error, because errors are logged', async () => {
    findFirst.mockRejectedValue(new Error('Invalid findFirst(): accessToken "secret-link"'))
    const error: Error = await findTipLogByToken('secret-link').then(
      () => new Error('no error'),
      (reason) => reason
    )
    expect(error.message).toContain('lookup failed')
    expect(`${error.message} ${error.stack} ${String(error.cause)}`).not.toContain('secret-link')
  })
})
