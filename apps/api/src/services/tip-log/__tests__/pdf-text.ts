/** What a PDF says, read from its own character tables: the text somebody can copy out of it */
import { inflateSync } from 'node:zlib'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, type PDFPage } from 'pdf-lib'

const utf16 = (hex: string) =>
  String.fromCharCode(...(hex.match(/[0-9a-f]{4}/gi) ?? []).map((unit) => parseInt(unit, 16)))

const contentOf = (stream: PDFRawStream) =>
  (stream.dict.get(PDFName.of('Filter'))
    ? inflateSync(stream.contents)
    : Buffer.from(stream.contents)
  ).toString('latin1')

/** Glyph number -> letters; several for glyphs like "ff" */
function readCharacterTable(table: string): Map<number, string> {
  const lists = [...table.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)].map(([, list]) => list)
  const pairs = [...lists.join('\n').matchAll(/<([0-9a-f]+)>\s*<([0-9a-f ]+)>/gi)]
  return new Map(pairs.map(([, glyph, letters]) => [parseInt(glyph, 16), utf16(letters)]))
}

function readPage(page: PDFPage): string {
  const { context } = page.doc
  const tables = new Map<string, Map<number, string>>()
  const fonts = page.node.Resources()?.lookup(PDFName.of('Font'), PDFDict)
  for (const [name] of fonts?.entries() ?? []) {
    const table = fonts?.lookup(name, PDFDict).lookup(PDFName.of('ToUnicode'))
    if (table instanceof PDFRawStream) {
      tables.set(name.asString().slice(1), readCharacterTable(contentOf(table)))
    }
  }
  const contents = page.node.Contents()
  const streams = contents instanceof PDFArray ? contents.asArray() : [contents]
  const code = streams
    .map((item) => (item ? context.lookup(item) : undefined))
    .map((stream) => (stream instanceof PDFRawStream ? contentOf(stream) : ''))
    .join('\n')

  let letters = new Map<number, string>()
  // One text block for each line and style; marks such as a dot below are placed on their own
  const lines = [...code.matchAll(/\bBT\b([\s\S]*?)\bET\b/g)].map(([, block]) => {
    let line = ''
    for (const [, font, shown] of block.matchAll(/\/(\S+) [\d.]+ Tf|\[([^\]]*)\] TJ/g)) {
      if (font) letters = tables.get(font) ?? new Map()
      const glyphs = [...(shown ?? '').matchAll(/<([0-9a-f]+)>/gi)].flatMap(
        ([, hex]) => hex.match(/.{4}/g) ?? []
      )
      line += glyphs.map((glyph) => letters.get(parseInt(glyph, 16)) ?? '\uFFFD').join('')
    }
    return line
  })
  return lines.join('\n')
}

export async function readPdf(pdf: Uint8Array): Promise<{ pages: number; text: string }> {
  const pages = (await PDFDocument.load(pdf)).getPages()
  return { pages: pages.length, text: pages.map(readPage).join('\n').normalize('NFC') }
}
