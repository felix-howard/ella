/**
 * Finding a returning client by phone on a real Postgres. Runs only with
 * TIP_LOG_TEST_DATABASE_URL; how to set that up is explained in
 * services/tip-log/__tests__/tip-log-database.test.ts.
 */
import { randomInt, randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const databaseUrl = process.env.TIP_LOG_TEST_DATABASE_URL

vi.mock('../../../lib/db', async () => {
  const url = process.env.TIP_LOG_TEST_DATABASE_URL
  if (!url) return { prisma: {} }
  if (!['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
    throw new Error('TIP_LOG_TEST_DATABASE_URL must point at this computer')
  }
  const { PrismaClient } = await import('@ella/db')
  return { prisma: new PrismaClient({ datasourceUrl: url }) }
})

import { prisma } from '../../../lib/db'
import type { AuthUser } from '../../../services/auth'
import { clientsRoute } from '../index'

describe.skipIf(!databaseUrl)('clients by phone on Postgres', () => {
  const personPhone = String(randomInt(2_000_000_000, 5_999_999_999))
  const companyPhone = String(randomInt(6_000_000_000, 9_999_999_999))
  let user: AuthUser
  const app = new Hono<{ Variables: { user: AuthUser } }>()
  app.use('*', async (c, next) => {
    c.set('user', user)
    await next()
  })
  app.route('/clients', clientsRoute)

  const namesFor = async (query: string) => {
    const answer = await app.request(`/clients?${query}`)
    expect(answer.status).toBe(200)
    const { data } = (await answer.json()) as { data: { firstName: string }[] }
    return data.map((client) => client.firstName).sort()
  }

  beforeAll(async () => {
    const organization = await prisma.organization.create({
      data: { clerkOrgId: randomUUID(), name: 'Ella Tax' },
    })
    user = {
      id: randomUUID(),
      staffId: 'admin',
      email: 'admin@example.test',
      name: 'Admin',
      role: 'ADMIN',
      organizationId: organization.id,
      clerkOrgId: 'clerk',
      orgRole: 'org:admin',
    } as AuthUser
    const group = await prisma.clientGroup.create({
      data: { name: 'An and the salon', organizationId: organization.id },
    })
    const shared = { organizationId: organization.id, clientGroupId: group.id }
    const add = (name: string, phone: string, clientType: 'INDIVIDUAL' | 'BUSINESS') =>
      prisma.client.create({
        data: { ...shared, name, firstName: name, phone: `+1${phone}`, clientType },
      })
    await add('An', personPhone, 'INDIVIDUAL')
    await add('Salon', companyPhone, 'BUSINESS')
  })
  afterAll(() => prisma.$disconnect())

  it('finds the owner by their own phone, not by the phone of the company', async () => {
    const lookup = (phone: string) =>
      namesFor(`search=${phone}&phone=${phone}&clientType=INDIVIDUAL&limit=1`)
    expect(await lookup(personPhone)).toEqual(['An'])
    expect(await lookup(companyPhone)).toEqual([])
  })

  it('still lists the whole group in an ordinary search', async () => {
    expect(await namesFor(`search=${companyPhone}`)).toEqual(['An', 'Salon'])
  })

  it('refuses a phone that is not 10 digits', async () => {
    expect((await app.request('/clients?phone=555')).status).toBe(400)
  })
})
