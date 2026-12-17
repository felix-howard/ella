import { describe, expect, it } from 'vitest'
import { drawInTurn, MAX_WAITING_PDFS } from '../tip-pdf-queue'

describe('PDFs of a year', () => {
  it('are drawn one at a time, refused when too many wait, and a failed one holds up nobody', async () => {
    let drawing = 0
    const draw = async () => {
      drawing += 1
      expect(drawing).toBe(1)
      await new Promise((done) => setTimeout(done, 2))
      drawing -= 1
      return Buffer.from('%PDF')
    }
    const failed = drawInTurn(() => Promise.reject(new Error('broken')))
    const others = Array.from({ length: MAX_WAITING_PDFS - 1 }, () => drawInTurn(draw))
    expect(drawInTurn(draw)).toBeNull()
    await expect(failed).rejects.toThrow('broken')
    expect(await Promise.all(others)).toHaveLength(MAX_WAITING_PDFS - 1)
    expect((await drawInTurn(draw))?.toString()).toBe('%PDF')
  })
})
