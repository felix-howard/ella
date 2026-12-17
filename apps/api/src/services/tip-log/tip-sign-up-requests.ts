/**
 * Techs who texted TIP but could not be enrolled without staff: the number belongs
 * to nobody, to several clients, or to a client whose log is on another phone.
 */
import { prisma } from '../../lib/db'
import { canHaveTipLog, storedPhoneForms } from './tip-sign-up'

/** They can always text TIP again */
const SHOWN_FOR_MS = 60 * 24 * 60 * 60 * 1000
const MAX_REQUESTS = 50

export interface TipSignUpRequest {
  id: string
  /** E.164, unmasked: the route decides what the viewer may see */
  phone: string
  requestedAt: Date
  /** `isIdentified` is false for the record of an unknown caller, which needs a name first */
  clients: { id: string; name: string; hasTipLog: boolean; isIdentified: boolean }[]
}

export async function loadTipSignUpRequests(
  organizationId: string,
  now: Date = new Date()
): Promise<TipSignUpRequest[]> {
  const requests = await prisma.tipSmsMessage.findMany({
    where: {
      organizationId,
      direction: 'INBOUND',
      createdAt: { gte: new Date(now.getTime() - SHOWN_FOR_MS) },
      result: { path: ['outcome'], equals: 'JOIN_NEEDS_REVIEW' },
    },
    distinct: ['phone'],
    orderBy: { createdAt: 'desc' },
    select: { id: true, phone: true, createdAt: true },
  })
  if (requests.length === 0) return []

  const phones = requests.map(({ phone }) => phone)
  const withPhone = { organizationId, phone: { in: phones.flatMap(storedPhoneForms) } }
  const [tipLogs, optOuts, clients, identified] = await Promise.all([
    prisma.tipLog.findMany({
      where: { organizationId, phone: { in: phones } },
      select: { phone: true },
    }),
    prisma.tipPhoneOptOut.findMany({
      where: { organizationId, phone: { in: phones } },
      select: { phone: true },
    }),
    prisma.client.findMany({
      where: { ...withPhone, clientType: 'INDIVIDUAL' },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: { id: true, name: true, phone: true, tipLog: { select: { id: true } } },
    }),
    prisma.client.findMany({ where: { ...withPhone, ...canHaveTipLog }, select: { id: true } }),
  ])
  const identifiedIds = new Set(identified.map(({ id }) => id))
  // Done, or not wanted any more
  const settled = new Set([...tipLogs, ...optOuts].map(({ phone }) => phone))

  return requests
    .filter(({ phone }) => !settled.has(phone))
    .slice(0, MAX_REQUESTS)
    .map(({ id, phone, createdAt }) => ({
      id,
      phone,
      requestedAt: createdAt,
      clients: clients
        .filter((client) => storedPhoneForms(phone).includes(client.phone))
        .map((client) => ({
          id: client.id,
          name: client.name,
          hasTipLog: client.tipLog !== null,
          isIdentified: identifiedIds.has(client.id),
        })),
    }))
}
