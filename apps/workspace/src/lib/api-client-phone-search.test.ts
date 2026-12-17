import { afterEach, expect, it, vi } from 'vitest'
import { api } from './api-client'

afterEach(() => vi.unstubAllGlobals())

it('finds a returning client by phone only among people, not companies', async () => {
  const fetchMock = vi.fn(async () => Response.json({ data: [{ id: 'person1' }] }))
  vi.stubGlobal('fetch', fetchMock)
  expect(await api.clients.searchByPhone('(713) 555-0147')).toEqual({ id: 'person1' })
  const url = new URL(String((fetchMock.mock.calls[0] as unknown[])[0]), 'http://localhost')
  expect(Object.fromEntries(url.searchParams)).toEqual({
    search: '7135550147',
    phone: '7135550147',
    limit: '1',
    clientType: 'INDIVIDUAL',
  })
})
