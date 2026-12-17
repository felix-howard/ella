import { Font } from '@react-pdf/renderer'

// Self-hosted fonts for Vietnamese diacritic support
const FONT_BASE = '/fonts'

Font.register({
  family: 'Noto Sans',
  fonts: [
    {
      src: `${FONT_BASE}/NotoSans-Regular.ttf`,
      fontWeight: 400,
    },
    {
      src: `${FONT_BASE}/NotoSans-Bold.ttf`,
      fontWeight: 700,
    },
  ],
})

export const PDF_FONT_FAMILY = 'Noto Sans'

/**
 * Text with ẹ ị ọ ụ written as a letter plus a separate dot. The font draws these four
 * as two glyphs, and the PDF library then drops one character from the end of the text
 * for each of them ("Dịch Vụ Thuế" became "Dịch Vụ Th"). It looks the same on paper.
 */
export const pdfText = (text: string): string =>
  text.normalize('NFC').replace(/[ẹịọụ]/g, (letter) => letter.normalize('NFD'))
