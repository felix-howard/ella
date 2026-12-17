/** Everything the Excel and the PDF of one year say, so that both say the same */
import type { Prisma } from '@ella/db'
import type { WorkDate } from './tip-dates'
import type { OnTimeLogging, TipYearTotals } from './tip-totals'

export interface TipExportDay {
  date: WorkDate
  cash: Prisma.Decimal
  card: Prisma.Decimal
  total: Prisma.Decimal
  isDayOff: boolean
  note: string | null
  /** In Vietnamese and English when the salon has no name yet */
  salon: string
}

export interface TipExportContent {
  displayName: string
  year: number
  /** In the order of the days */
  days: TipExportDay[]
  /** Only then every day says at which salon it was */
  hasSeveralSalons: boolean
  totals: TipYearTotals
  /** Null also when a day was changed after signing */
  signature: {
    signedName: string
    signedOn: WorkDate
    /** Null when the drawing cannot be read right now */
    drawing: Buffer | null
  } | null
  logging: OnTimeLogging
  /** When the log starts later than January 1 */
  startsOn: WorkDate | null
  missingDays: WorkDate[]
  /** Wall clock of the tech */
  madeAt: { date: WorkDate; hour: number; minute: number }
}

const DAY_OFF_LABEL = 'Nghỉ / Day off'

/** What the note column says about a day */
export const dayNote = ({ isDayOff, note }: Pick<TipExportDay, 'isDayOff' | 'note'>): string =>
  [isDayOff ? DAY_OFF_LABEL : '', note ?? ''].filter(Boolean).join(': ')
