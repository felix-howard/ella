/** The file of one year for the tax return, as Excel or PDF, with the numbers of now */
import type { TipLog } from '@ella/db'
import { prisma } from '../../lib/db'
import { fetchImageBuffer } from '../storage'
import { localDateTime, localToday, workDateFromDb } from './tip-dates'
import type { TipExportContent } from './tip-export-content'
import { renderTipYearPdf } from './tip-export-pdf'
import { makeTipYearXlsx } from './tip-export-xlsx'
import { tipFileName } from './tip-file-name'
import { drawInTurn } from './tip-pdf-queue'
import { loadTipYear } from './tip-year-service'

export type TipYearFileFormat = 'xlsx' | 'pdf'

export type TipYearFile =
  | { status: 'OK'; file: Buffer; fileName: string; format: TipYearFileFormat }
  | { status: 'NOTHING_LOGGED' }
  /** Too many PDFs are being made right now */
  | { status: 'BUSY' }

/** Without the ending of the format */
export const tipYearFileName = (displayName: string, year: number) =>
  tipFileName(`tip-log-${year}`, displayName)

/** A file without the drawing is better than none: name and date are in it all the same */
async function loadDrawing(key: string): Promise<Buffer | null> {
  try {
    return (await fetchImageBuffer(key))?.buffer ?? null
  } catch {
    return null
  }
}

export async function makeTipYearFile(
  log: TipLog,
  { year, format }: { year: number; format: TipYearFileFormat },
  now: Date = new Date()
): Promise<TipYearFile> {
  const [record, workplaces] = await Promise.all([
    loadTipYear(log, year, now),
    prisma.tipWorkplace.findMany({
      where: { tipLogId: log.id },
      // The same order as on the page, so that "Salon 2" is the same one
      orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, name: true },
    }),
  ])
  const { entries, totals, logging, startsOn, missingDays, signature } = record
  if (entries.length === 0) return { status: 'NOTHING_LOGGED' }

  const salonNames = new Map(
    workplaces.map(({ id, name }, index) => [id, name ?? `Tiệm ${index + 1} / Salon ${index + 1}`])
  )
  const content: TipExportContent = {
    displayName: log.displayName,
    year,
    days: entries.map((entry) => ({
      date: workDateFromDb(entry.workDate),
      cash: entry.cashAmount,
      card: entry.cardAmount,
      total: entry.cashAmount.plus(entry.cardAmount),
      isDayOff: entry.isDayOff,
      note: entry.note,
      salon: salonNames.get(entry.workplaceId) ?? '-',
    })),
    hasSeveralSalons: new Set(entries.map(({ workplaceId }) => workplaceId)).size > 1,
    totals,
    signature: signature && {
      signedName: signature.signedName,
      signedOn: localToday(signature.signedAt, log.timezone),
      // Excel files of this kind hold no pictures
      drawing: format === 'pdf' ? await loadDrawing(signature.signaturePngKey) : null,
    },
    logging,
    startsOn,
    missingDays,
    madeAt: localDateTime(now, log.timezone),
  }
  const file =
    format === 'pdf' ? await drawInTurn(() => renderTipYearPdf(content)) : makeTipYearXlsx(content)
  if (!file) return { status: 'BUSY' }
  return {
    status: 'OK',
    file,
    fileName: `${tipYearFileName(log.displayName, year)}.${format}`,
    format,
  }
}
