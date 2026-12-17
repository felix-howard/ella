import { describe, expect, it } from 'vitest'
import { parseTipLogListSearch } from './-tip-log-list-search'

describe('parseTipLogListSearch', () => {
  it('keeps a valid search, filter and page', () => {
    expect(parseTipLogListSearch({ q: ' Lân ', status: 'QUIET', page: '3' })).toEqual({
      q: 'Lân',
      status: 'QUIET',
      page: 3,
    })
  })

  it('accepts digits that the router turned into a number', () => {
    expect(parseTipLogListSearch({ q: 147 }).q).toBe('147')
  })

  it.each([
    { q: ['x'], status: 'DELETED', page: 0 },
    { q: {}, status: 1, page: 1.5 },
    { q: '  ', page: 'abc' },
    { page: 1 },
  ])('drops what is not valid: %j', (search) => {
    expect(parseTipLogListSearch(search)).toEqual({
      q: undefined,
      status: undefined,
      page: undefined,
    })
  })
})
