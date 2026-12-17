/** Noto Sans for PDFs made on the server: the built-in PDF fonts have no Vietnamese letters */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { Font } from '@react-pdf/renderer'

export const PDF_FONT_FAMILY = 'Noto Sans'

/** The API starts in its own folder; tools may start in the root of the repository */
const FONT_FOLDERS = ['src/assets/fonts', 'dist/assets/fonts', 'apps/api/src/assets/fonts']

function fontPath(file: string): string {
  const paths = FONT_FOLDERS.map((folder) => join(process.cwd(), folder, file))
  const path = paths.find((candidate) => existsSync(candidate))
  if (!path) throw new Error(`PDF font ${file} is missing`)
  return path
}

let isRegistered = false

/** Call before a PDF in `PDF_FONT_FAMILY` is made. Safe to repeat. */
export function registerPdfFonts(): void {
  if (isRegistered) return
  Font.register({
    family: PDF_FONT_FAMILY,
    fonts: [
      { src: fontPath('NotoSans-Regular.ttf'), fontWeight: 400 },
      { src: fontPath('NotoSans-Bold.ttf'), fontWeight: 700 },
    ],
  })
  isRegistered = true
}

/** Both fonts have all letters of these ranges. Others would come out as a wrong one, for example emoji. */
const NOT_IN_FONT =
  /[^\u0020-\u007E\u00A0-\u036F\u0384-\u038A\u038C\u038E-\u03A1\u03A3-\u03E1\u0400-\u052F\u1E00-\u1EFF\u2010-\u2027\u2030-\u203A\u2044\u20A0-\u20BF]/gu

/**
 * Text with ẹ ị ọ ụ (and the rare ǹ ḿ ṃ ṅ ṣ) written as a letter plus a separate mark. The font draws these
 * as two glyphs, and the PDF library then drops one character from the end of the text
 * for each of them ("Dịch Vụ Thuế" became "Dịch Vụ Th"). It looks the same on paper.
 */
export const pdfText = (text: string): string =>
  text
    .normalize('NFC')
    // 1⅓ must not become 11/3
    .replace(/(?<=\d)(?=[\u2150-\u215F\u2189])/g, ' ')
    // Wide and other special forms have a plain one
    .replace(NOT_IN_FONT, (letter) => letter.normalize('NFKC'))
    .replace(NOT_IN_FONT, '')
    .replace(/[ẹịọụǹḿṃṅṣ]/g, (letter) => letter.normalize('NFD'))
    .replace(/ {2,}/g, ' ')
    .trim()
