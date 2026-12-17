/** The drawing of a signature, made safe before it is stored and printed */
import sharp from 'sharp'

const PNG_DATA_URL_PREFIX = 'data:image/png;base64,'
/** A phone with the sharpest screen draws about 1300 x 600 */
const MAX_PIXELS = 4_000_000
const MAX_WIDTH = 1200
const MAX_HEIGHT = 600

/**
 * Draws the picture again, so that nothing but pixels of a sensible size remains.
 * Null when it is no PNG, or nothing is drawn on it.
 */
export async function readSignatureImage(dataUrl: string): Promise<Buffer | null> {
  if (!dataUrl.startsWith(PNG_DATA_URL_PREFIX)) return null
  const bytes = Buffer.from(dataUrl.slice(PNG_DATA_URL_PREFIX.length), 'base64')
  try {
    const image = sharp(bytes, { limitInputPixels: MAX_PIXELS })
    if ((await image.metadata()).format !== 'png') return null
    const drawing = await image
      .flatten({ background: '#ffffff' })
      .resize({ width: MAX_WIDTH, height: MAX_HEIGHT, fit: 'inside', withoutEnlargement: true })
      .toColourspace('srgb')
      .png()
      .toBuffer()
    const { channels } = await sharp(drawing).stats()
    const isEmpty = channels.every(({ min, max }) => min === max)
    return isEmpty ? null : drawing
  } catch {
    return null
  }
}
