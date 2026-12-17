/**
 * Drawing a PDF of a whole year keeps this server busy for a second or more, in which it
 * answers nothing else. So there is one at a time, with room for other requests between
 * two of them, and only a few may wait.
 */
import { setImmediate as nextTurn } from 'node:timers/promises'

export const MAX_WAITING_PDFS = 8

let waiting = 0
let last: Promise<unknown> = Promise.resolve()

/** Null when too many are waiting already */
export function drawInTurn(draw: () => Promise<Buffer>): Promise<Buffer> | null {
  if (waiting >= MAX_WAITING_PDFS) return null
  waiting += 1
  const result = last.then(async () => {
    try {
      await nextTurn()
      return await draw()
    } finally {
      waiting -= 1
    }
  })
  last = result.catch(() => {})
  return result
}
