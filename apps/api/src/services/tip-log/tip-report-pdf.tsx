/**
 * The one-page report for a salon, in English and Vietnamese. It says who, where,
 * when and how much. Never add notes, single days, other salons, a phone or a
 * tax number: the tech hands this page to somebody else.
 */
import { Document, Page, renderToBuffer, StyleSheet, Text, View } from '@react-pdf/renderer'
import { formatMoney, formatMonth } from '@ella/shared/tip-log'
import { PDF_FONT_FAMILY, pdfText, registerPdfFonts } from '../../lib/pdf-fonts'
import { monthOf, monthRange, yearOf, type WorkDate } from './tip-dates'
import { isYearPeriod, type TipReport } from './tip-report-periods'

const styles = StyleSheet.create({
  page: {
    paddingVertical: 56,
    paddingHorizontal: 60,
    fontFamily: PDF_FONT_FAMILY,
    fontSize: 12,
    lineHeight: 1.4,
    color: '#0f172a',
  },
  title: { fontSize: 26, fontWeight: 700, lineHeight: 1.25 },
  secondTitle: { fontSize: 16, color: '#475569', marginBottom: 24 },
  row: { width: '100%', flexDirection: 'row', gap: 16 },
  fact: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#e2e8f0' },
  factLabel: { width: 130 },
  factBody: { flex: 1 },
  factValue: { fontSize: 14, fontWeight: 700 },
  small: { fontSize: 10, color: '#475569' },
  table: { width: '100%', marginTop: 28 },
  head: { paddingBottom: 6, borderBottomWidth: 2, borderBottomColor: '#0f172a' },
  line: { paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: '#e2e8f0' },
  label: { flex: 1 },
  amount: { width: 130, textAlign: 'right' },
  amountText: { fontSize: 14 },
  bold: { fontWeight: 700 },
  footer: { marginTop: 32, fontSize: 10, color: '#475569' },
})

const LONGEST_WHOLE_WORD = 24
/**
 * English rules for splitting words break Vietnamese ones in the wrong place. Only a
 * word that cannot fit in a line is split.
 */
const keepWhole = (word: string) =>
  word.length <= LONGEST_WHOLE_WORD ? [word] : (word.match(/.{1,12}/gsu) ?? [word])

/** "Jan 31, 2027" */
const dayInEnglish = (date: WorkDate) =>
  new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`)
  )
/** "31 tháng 1, 2027": no doubt about which number is the month */
const dayInVietnamese = (date: WorkDate) =>
  `${Number(date.slice(8))} tháng ${monthOf(date)}, ${yearOf(date)}`

export interface TipReportContent {
  displayName: string
  workplaceName: string
  report: Pick<TipReport, 'period' | 'through' | 'totals' | 'yearToDate'>
  /** The day it is for the tech */
  madeOn: WorkDate
}

function Fact({ en, vi, value, hint }: { en: string; vi: string; value: string; hint?: string }) {
  return (
    <View style={[styles.row, styles.fact]}>
      <View style={styles.factLabel}>
        <Text>{en}</Text>
        <Text style={styles.small}>{pdfText(vi)}</Text>
      </View>
      <View style={styles.factBody}>
        <Text style={styles.factValue} hyphenationCallback={keepWhole}>
          {pdfText(value) || '-'}
        </Text>
        {hint ? (
          <Text style={styles.small} hyphenationCallback={keepWhole}>
            {pdfText(hint)}
          </Text>
        ) : null}
      </View>
    </View>
  )
}

const LINES = [
  { key: 'cash', en: 'Cash tips', vi: 'Tip tiền mặt' },
  { key: 'card', en: 'Card tips', vi: 'Tip thẻ' },
  { key: 'total', en: 'Total tips', vi: 'Tổng tip' },
] as const

function TipReportDocument({ displayName, workplaceName, report, madeOn }: TipReportContent) {
  const { period, through, totals, yearToDate } = report
  const isYear = isYearPeriod(period)
  // A month that is still running can be shared too; the salon must see that it is not complete
  const isRunning =
    !isYear && through < monthRange(yearOf(`${period}-01`), monthOf(`${period}-01`)).to
  const columns = [
    isYear
      ? { en: 'Whole year', vi: 'Cả năm', sums: totals }
      : { en: 'Month', vi: 'Trong tháng', sums: totals },
    ...(isYear ? [] : [{ en: 'Year to date', vi: 'Từ đầu năm', sums: yearToDate }]),
  ]

  return (
    <Document title={`Tip report ${period}`}>
      <Page size="LETTER" style={styles.page}>
        <Text style={styles.title}>Tip report</Text>
        <Text style={styles.secondTitle}>{pdfText('Báo cáo tiền tip')}</Text>

        <Fact en="Name" vi="Tên" value={displayName} />
        <Fact en="Salon" vi="Tiệm" value={workplaceName} />
        <Fact
          en="Period"
          vi="Thời gian"
          value={
            isYear
              ? `Year ${period} / Năm ${period}`
              : `${formatMonth(period, 'en')} / ${formatMonth(period, 'vi')}`
          }
          hint={
            isRunning
              ? `Up to ${dayInEnglish(through)} / Đến ngày ${dayInVietnamese(through)}`
              : undefined
          }
        />

        <View style={styles.table}>
          <View style={[styles.row, styles.head]}>
            <View style={styles.label} />
            {columns.map(({ en, vi }) => (
              <View key={en} style={styles.amount}>
                <Text>{en}</Text>
                <Text style={styles.small}>{pdfText(vi)}</Text>
              </View>
            ))}
          </View>
          {LINES.map(({ key, en, vi }) => {
            const weight = key === 'total' ? styles.bold : {}
            return (
              <View key={key} style={[styles.row, styles.line]}>
                <View style={styles.label}>
                  <Text style={weight}>{en}</Text>
                  <Text style={styles.small}>{pdfText(vi)}</Text>
                </View>
                {columns.map((column) => (
                  <View key={column.en} style={styles.amount}>
                    <Text style={[styles.amountText, weight]}>
                      {formatMoney(column.sums[key].toFixed(2))}
                    </Text>
                  </View>
                ))}
              </View>
            )
          })}
        </View>

        <View style={styles.footer}>
          <Text hyphenationCallback={keepWhole}>
            {`From the daily tip log of the person named above. Made on ${dayInEnglish(madeOn)}.`}
          </Text>
          <Text hyphenationCallback={keepWhole}>
            {pdfText(
              `Lấy từ sổ tip ghi mỗi ngày của người có tên ở trên. Làm ngày ${dayInVietnamese(madeOn)}.`
            )}
          </Text>
        </View>
      </Page>
    </Document>
  )
}

export function renderTipReportPdf(content: TipReportContent): Promise<Buffer> {
  registerPdfFonts()
  return renderToBuffer(<TipReportDocument {...content} />)
}
