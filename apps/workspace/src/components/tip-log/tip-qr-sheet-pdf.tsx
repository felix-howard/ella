/** One page in Vietnamese and English for the wall of a salon, or to send as a file */
import { Document, Page, Path, StyleSheet, Svg, Text, View } from '@react-pdf/renderer'
import i18n from '../../lib/i18n'
import { formatPhone } from '../../lib/formatters'
import { PDF_FONT_FAMILY, pdfText } from '../../lib/pdf-fonts'
import { qrPath, tipSignUpLink } from './tip-qr'

const styles = StyleSheet.create({
  page: {
    paddingVertical: 44,
    paddingHorizontal: 52,
    fontFamily: PDF_FONT_FAMILY,
    color: '#0f172a',
    alignItems: 'center',
  },
  office: { fontSize: 13, color: '#475569', marginBottom: 14 },
  title: { fontSize: 32, fontWeight: 'bold', textAlign: 'center', lineHeight: 1.25 },
  secondTitle: { fontSize: 19, color: '#475569', textAlign: 'center', marginTop: 2 },
  code: { width: 260, height: 260, marginTop: 12 },
  phone: { fontSize: 26, fontWeight: 'bold', marginTop: 2 },
  columns: { width: '100%', flexDirection: 'row', gap: 28, marginTop: 20 },
  column: { flex: 1 },
  language: { fontSize: 11, fontWeight: 'bold', color: '#047857', marginBottom: 6 },
  step: { flexDirection: 'row', gap: 6, marginBottom: 5, fontSize: 12, lineHeight: 1.4 },
  stepNumber: { fontWeight: 'bold' },
  stepText: { flex: 1 },
  small: { fontSize: 8.5, color: '#64748b', marginTop: 6, lineHeight: 1.4 },
})

/** English rules for splitting words break Vietnamese ones in the wrong place */
const keepWhole = (word: string) => [word]

interface TipQrSheetProps {
  officeName: string
  tipPhoneNumber: string
}

export function TipQrSheet({ officeName, tipPhoneNumber }: TipQrSheetProps) {
  const vi = i18n.getFixedT('vi')
  const en = i18n.getFixedT('en')
  const phone = formatPhone(tipPhoneNumber)
  const { path, size } = qrPath(tipSignUpLink(tipPhoneNumber))
  const languages = [
    { name: vi('tipLog.language.VI'), t: vi },
    { name: en('tipLog.language.EN'), t: en },
  ]
  return (
    <Document title={`${officeName} - TIP`}>
      <Page size="LETTER" style={styles.page}>
        <Text style={styles.office}>{pdfText(officeName)}</Text>
        <Text style={styles.title}>{pdfText(vi('tipLog.sheet.title'))}</Text>
        <Text style={styles.secondTitle}>{pdfText(en('tipLog.sheet.title'))}</Text>
        <Svg viewBox={`0 0 ${size} ${size}`} style={styles.code}>
          <Path d={path} fill="#000000" />
        </Svg>
        <Text style={styles.phone}>{phone}</Text>
        <View style={styles.columns}>
          {languages.map(({ name, t }) => (
            <View key={name} style={styles.column}>
              <Text style={styles.language}>{pdfText(name)}</Text>
              {[1, 2, 3].map((step) => (
                <View key={step} style={styles.step}>
                  <Text style={styles.stepNumber}>{step}.</Text>
                  <Text style={styles.stepText} hyphenationCallback={keepWhole}>
                    {pdfText(t(`tipLog.sheet.step${step}`, { phone }))}
                  </Text>
                </View>
              ))}
              <Text style={styles.small} hyphenationCallback={keepWhole}>
                {pdfText(t('tipLog.sheet.smallPrint'))}
              </Text>
            </View>
          ))}
        </View>
      </Page>
    </Document>
  )
}
