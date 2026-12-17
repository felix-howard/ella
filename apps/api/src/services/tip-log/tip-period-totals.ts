/** Sums of a tip log over a period, added up by the database */
import { Prisma } from '@ella/db'
import { prisma } from '../../lib/db'
import { workDateToDb, type WorkDate } from './tip-dates'
import type { TipTotals } from './tip-totals'

/** All workplaces together; `from` and `to` are both included */
export async function loadPeriodTotals(
  log: { organizationId: string; tipLogId: string },
  from: WorkDate,
  to: WorkDate
): Promise<TipTotals> {
  const { _sum } = await prisma.tipEntry.aggregate({
    where: {
      organizationId: log.organizationId,
      tipLogId: log.tipLogId,
      workDate: { gte: workDateToDb(from), lte: workDateToDb(to) },
    },
    _sum: { cashAmount: true, cardAmount: true },
  })
  const cash = _sum.cashAmount ?? new Prisma.Decimal(0)
  const card = _sum.cardAmount ?? new Prisma.Decimal(0)
  return { cash, card, total: cash.plus(card) }
}
