/**
 * The whole year as a PDF for the tax return, in English and Vietnamese: the months,
 * the signature, how complete the log is, and every single day.
 */
import { Document, Image, Page, renderToBuffer, Text, View } from '@react-pdf/renderer'
import { formatMonth, groupDays, TIP_YEAR_STATEMENT, type DayRange } from '@ella/shared/tip-log'
import { pdfText, registerPdfFonts } from '../../lib/pdf-fonts'
import type { TipExportContent } from './tip-export-content'
import { MonthPages } from './tip-export-pdf-months'
import {
  AMOUNT_HEADERS,
  Amounts,
  amounts,
  PageNumber,
  shortDay,
  styles,
} from './tip-export-pdf-parts'
import { dayInEnglish, dayInVietnamese, keepWhole } from './tip-pdf-text'

const rangeText = ({ from, to }: DayRange) =>
  from === to ? shortDay(from) : `${shortDay(from)} - ${shortDay(to)}`

function Months({ totals, year }: Pick<TipExportContent, 'totals' | 'year'>) {
  return (
    <View style={{ width: '100%', marginTop: 14 }}>
      <View style={[styles.row, styles.head]}>
        <Text style={styles.grow}>{pdfText('Month / Tháng')}</Text>
        <Amounts values={AMOUNT_HEADERS} />
      </View>
      {totals.months.map((item) => {
        const month = `${year}-${String(item.month).padStart(2, '0')}`
        return (
          <View key={item.month} style={[styles.row, styles.line]}>
            <Text style={styles.grow}>
              {pdfText(`${formatMonth(month, 'en')} / ${formatMonth(month, 'vi')}`)}
            </Text>
            <Amounts values={amounts(item)} />
          </View>
        )
      })}
      <View style={[styles.row, { paddingVertical: 5, fontSize: 11 }, styles.bold]}>
        <Text style={styles.grow}>{pdfText(`Year total / Tổng năm ${year}`)}</Text>
        <Amounts values={amounts(totals)} />
      </View>
    </View>
  )
}

function Signature({ signature }: Pick<TipExportContent, 'signature'>) {
  return (
    <View style={styles.signatureBox} wrap={false}>
      <Text>{pdfText(TIP_YEAR_STATEMENT.en)}</Text>
      <Text style={styles.small}>{pdfText(TIP_YEAR_STATEMENT.vi)}</Text>
      {signature ? (
        <>
          {signature.drawing ? (
            <Image src={{ data: signature.drawing, format: 'png' }} style={styles.drawing} />
          ) : (
            <Text style={[styles.small, { marginVertical: 8 }]}>
              {pdfText(
                'The drawn signature is stored but could not be loaded. / Chữ ký đã lưu nhưng chưa tải được.'
              )}
            </Text>
          )}
          <Text style={styles.bold} hyphenationCallback={keepWhole}>
            {pdfText(signature.signedName) || '-'}
          </Text>
          <Text>
            {pdfText(
              `Signed on ${dayInEnglish(signature.signedOn)} / Đã ký ngày ${dayInVietnamese(signature.signedOn)}`
            )}
          </Text>
        </>
      ) : (
        <Text style={[styles.bold, { marginTop: 8 }]}>{pdfText('Not signed / Chưa ký')}</Text>
      )}
    </View>
  )
}

function Completeness({ logging, startsOn, missingDays }: TipExportContent) {
  const { loggedDays, onTimeDays } = logging
  const missing = missingDays.length
  return (
    <View style={{ width: '100%' }}>
      <Text style={styles.heading}>{pdfText('How it was kept / Cách ghi sổ')}</Text>
      <Text>
        {`${onTimeDays} of ${loggedDays} days were written down within two days of the work day.`}
      </Text>
      <Text style={styles.small}>
        {pdfText(
          `${onTimeDays} trong ${loggedDays} ngày được ghi trong vòng hai ngày sau ngày làm.`
        )}
      </Text>
      {startsOn ? (
        <>
          <Text style={{ marginTop: 4 }}>
            {`This log starts on ${dayInEnglish(startsOn)}. Earlier days are not in it.`}
          </Text>
          <Text style={styles.small}>
            {pdfText(
              `Sổ này bắt đầu từ ngày ${dayInVietnamese(startsOn)}, không có các ngày trước đó.`
            )}
          </Text>
        </>
      ) : null}
      <Text style={{ marginTop: 4 }}>
        {missing === 0
          ? startsOn
            ? 'Since then no day is missing.'
            : 'No day is missing.'
          : `${missing} ${missing === 1 ? 'day has' : 'days have'} neither tips nor a day off: ${groupDays(
              missingDays
            )
              .map(rangeText)
              .join(', ')}.`}
      </Text>
      <Text style={styles.small}>
        {pdfText(
          missing === 0
            ? startsOn
              ? 'Từ đó không thiếu ngày nào.'
              : 'Không thiếu ngày nào.'
            : `${missing} ngày không có tip cũng không ghi nghỉ (các ngày ở trên).`
        )}
      </Text>
    </View>
  )
}

const twoDigits = (value: number) => String(value).padStart(2, '0')

function TipLogDocument(content: TipExportContent) {
  const { displayName, year, days, totals, hasSeveralSalons, madeAt } = content
  const salons = [...new Set(days.map(({ salon }) => salon))]
  const time = `${twoDigits(madeAt.hour)}:${twoDigits(madeAt.minute)}`
  return (
    <Document title={`Tip log ${year}`}>
      <Page size="LETTER" style={styles.page}>
        <Text style={styles.title}>{pdfText(`Tip log ${year} / Sổ tip ${year}`)}</Text>
        <Text style={styles.name} hyphenationCallback={keepWhole}>
          {pdfText(displayName) || '-'}
        </Text>
        <Text style={styles.small} hyphenationCallback={keepWhole}>
          {pdfText(`Salon / Tiệm: ${salons.join(', ')}`)}
        </Text>
        <Text style={styles.small}>
          {pdfText(
            `Made on ${dayInEnglish(madeAt.date)} at ${time} / Làm ngày ${dayInVietnamese(madeAt.date)} lúc ${time}`
          )}
        </Text>

        <Months totals={totals} year={year} />
        <Signature signature={content.signature} />
        <Completeness {...content} />
        <PageNumber />
      </Page>
      <MonthPages days={days} totals={totals} year={year} hasSeveralSalons={hasSeveralSalons} />
    </Document>
  )
}

export function renderTipYearPdf(content: TipExportContent): Promise<Buffer> {
  registerPdfFonts()
  return renderToBuffer(<TipLogDocument {...content} />)
}
