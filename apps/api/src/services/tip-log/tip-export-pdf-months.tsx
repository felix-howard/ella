/** Every single day in the PDF of a year, month by month */
import { Page, Text, View } from '@react-pdf/renderer'
import { formatMonth } from '@ella/shared/tip-log'
import { pdfText } from '../../lib/pdf-fonts'
import { dayNote, type TipExportContent, type TipExportDay } from './tip-export-content'
import {
  AMOUNT_HEADERS,
  Amounts,
  amounts,
  PageNumber,
  shortDay,
  styles,
} from './tip-export-pdf-parts'
import { keepWhole } from './tip-pdf-text'
import type { TipTotals } from './tip-totals'

/** In two lines, so that more room is left for notes */
const DAY_AMOUNT_HEADERS = AMOUNT_HEADERS.map((header) => header.replace(' / ', '\n'))

function DayLine({ day, hasSalon }: { day: TipExportDay; hasSalon: boolean }) {
  return (
    <View style={[styles.row, styles.line]} wrap={false}>
      <Text style={styles.date}>{shortDay(day.date)}</Text>
      <Amounts values={amounts(day)} isOfDay />
      {hasSalon ? (
        <Text style={styles.salon} hyphenationCallback={keepWhole}>
          {pdfText(day.salon)}
        </Text>
      ) : null}
      <Text style={styles.grow} hyphenationCallback={keepWhole}>
        {/* One line for a note with several: the font has no line breaks */}
        {pdfText(dayNote(day).replace(/\s+/g, ' '))}
      </Text>
    </View>
  )
}

/**
 * The PDF library gets slow, and after some pages loses its place and fails, when it has
 * to break one long list into pages. So every month starts a page of its own, and a month
 * with many salons or long notes is cut into parts of about two pages.
 */
const MAX_PART_HEIGHT = 1250

/** Roughly, in points: letters per line are those of wide text */
function dayHeight(day: TipExportDay, hasSalon: boolean): number {
  const noteLines = Math.ceil([...dayNote(day)].length / (hasSalon ? 26 : 42))
  const salonLines = hasSalon ? Math.ceil([...day.salon].length / 14) : 1
  return 7 + 12.2 * Math.max(1, noteLines, salonLines)
}

function splitDays(days: TipExportDay[], hasSalon: boolean): TipExportDay[][] {
  const parts: TipExportDay[][] = []
  let height = Infinity
  for (const day of days) {
    height += dayHeight(day, hasSalon)
    if (height > MAX_PART_HEIGHT) {
      parts.push([])
      height = dayHeight(day, hasSalon)
    }
    parts[parts.length - 1].push(day)
  }
  return parts
}

interface MonthPageProps {
  month: string
  days: TipExportDay[]
  /** Only at the end of the month */
  totals: Pick<TipTotals, 'cash' | 'card' | 'total'> | null
  hasSalon: boolean
}

function MonthPage({ month, days, totals, hasSalon }: MonthPageProps) {
  return (
    <Page size="LETTER" style={styles.page}>
      <Text style={styles.monthTitle} fixed>
        {pdfText(`${formatMonth(month, 'en')} / ${formatMonth(month, 'vi')}`)}
      </Text>
      <View style={[styles.row, styles.head]} fixed>
        <Text style={styles.date}>{`Date\n${pdfText('Ngày')}`}</Text>
        <Amounts values={DAY_AMOUNT_HEADERS} isOfDay />
        {hasSalon ? <Text style={styles.salon}>{`Salon\n${pdfText('Tiệm')}`}</Text> : null}
        <Text style={styles.grow}>{`Notes\n${pdfText('Ghi chú')}`}</Text>
      </View>
      {days.map((day, index) => (
        <DayLine key={index} day={day} hasSalon={hasSalon} />
      ))}
      {totals ? (
        <View style={[styles.row, styles.bold, { paddingVertical: 5 }]} wrap={false}>
          <Text style={styles.date}>{pdfText('Total')}</Text>
          <Amounts values={amounts(totals)} isOfDay />
        </View>
      ) : null}
      <PageNumber />
    </Page>
  )
}

export function MonthPages({
  days,
  totals,
  year,
  hasSeveralSalons: hasSalon,
}: Pick<TipExportContent, 'days' | 'totals' | 'year' | 'hasSeveralSalons'>) {
  return totals.months.flatMap((item) => {
    const month = `${year}-${String(item.month).padStart(2, '0')}`
    const parts = splitDays(
      days.filter(({ date }) => date.startsWith(month)),
      hasSalon
    )
    return parts.map((part, index) => (
      <MonthPage
        key={`${month} ${index}`}
        month={month}
        days={part}
        totals={index === parts.length - 1 ? item : null}
        hasSalon={hasSalon}
      />
    ))
  })
}
