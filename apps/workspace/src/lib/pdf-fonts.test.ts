import { describe, expect, it } from 'vitest'
import { pdfText } from './pdf-fonts'

describe('pdfText', () => {
  it('splits the four letters the PDF library cannot count, and only those', () => {
    expect(pdfText('Dịch Vụ, Mẹ Ngọc')).toBe('Di\u0323ch Vu\u0323, Me\u0323 Ngo\u0323c')
    expect(pdfText('Nguyễn Thế Được Việt')).toBe('Nguyễn Thế Được Việt')
  })

  it('reads the same as the original text', () => {
    const text = 'Ví dụ: 45 30'
    expect(pdfText(text).normalize('NFC')).toBe(text)
    expect(pdfText(text.normalize('NFD'))).toBe(pdfText(text))
  })
})
