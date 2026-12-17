/** Looks and small pieces shared by the pages of the PDF of a year */
import { StyleSheet, Text, View } from '@react-pdf/renderer'
import { formatMoney } from '@ella/shared/tip-log'
import { PDF_FONT_FAMILY, pdfText } from '../../lib/pdf-fonts'
import type { TipTotals } from './tip-totals'

const BORDER = '#e2e8f0'
const MUTED = '#475569'

export const styles = StyleSheet.create({
  page: {
    paddingTop: 44,
    paddingBottom: 52,
    paddingHorizontal: 48,
    fontFamily: PDF_FONT_FAMILY,
    fontSize: 9,
    lineHeight: 1.35,
    color: '#0f172a',
  },
  title: { fontSize: 20, fontWeight: 700, lineHeight: 1.25 },
  name: { fontSize: 13, fontWeight: 700, lineHeight: 1.35, marginTop: 4, marginBottom: 2 },
  small: { fontSize: 8, color: MUTED },
  monthTitle: { fontSize: 13, fontWeight: 700, lineHeight: 1.35, marginBottom: 6 },
  heading: { fontSize: 11, fontWeight: 700, marginTop: 16, marginBottom: 4 },
  row: { width: '100%', flexDirection: 'row', gap: 8 },
  head: { paddingBottom: 4, borderBottomWidth: 1.5, borderBottomColor: '#0f172a', fontWeight: 700 },
  line: { paddingVertical: 3, borderBottomWidth: 0.5, borderBottomColor: BORDER },
  bold: { fontWeight: 700 },
  grow: { flex: 1 },
  amount: { width: 78, textAlign: 'right' },
  date: { width: 52 },
  dayAmount: { width: 60, textAlign: 'right' },
  salon: { width: 90 },
  signatureBox: {
    width: '100%',
    marginTop: 8,
    padding: 10,
    borderWidth: 1,
    borderColor: '#94a3b8',
    borderRadius: 4,
  },
  drawing: { width: 190, height: 64, objectFit: 'contain', objectPositionX: 0 },
  pageNumber: {
    position: 'absolute',
    // From the top of a page of 792 points: counted from the bottom it ends up outside
    top: 756,
    left: 48,
    right: 48,
    fontSize: 8,
    color: MUTED,
    textAlign: 'right',
  },
})

export const amounts = ({ cash, card, total }: Pick<TipTotals, 'cash' | 'card' | 'total'>) =>
  [cash, card, total].map((amount) => formatMoney(amount.toFixed(2)))

export function Amounts({ values, isOfDay = false }: { values: string[]; isOfDay?: boolean }) {
  const style = isOfDay ? styles.dayAmount : styles.amount
  return values.map((value, index) => (
    <Text key={index} style={index === 2 ? [style, styles.bold] : style}>
      {value}
    </Text>
  ))
}

export const AMOUNT_HEADERS = ['Cash / Tiền mặt', 'Card / Thẻ', 'Total / Tổng'].map(pdfText)

export const shortDay = (date: string) =>
  `${Number(date.slice(5, 7))}/${Number(date.slice(8))}/${date.slice(0, 4)}`

export const PageNumber = () => (
  <View style={styles.pageNumber} fixed>
    <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
  </View>
)
