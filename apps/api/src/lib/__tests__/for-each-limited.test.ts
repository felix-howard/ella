import { describe, expect, it } from 'vitest'
import { forEachLimited } from '../for-each-limited'

describe('forEachLimited', () => {
  it('handles every item once and never more than the limit at a time', async () => {
    const done: number[] = []
    let running = 0
    let most = 0
    await forEachLimited([1, 2, 3, 4, 5, 6, 7], 3, async (item) => {
      most = Math.max(most, ++running)
      await new Promise((resolve) => setTimeout(resolve, 2))
      running--
      done.push(item)
    })
    expect(done.sort()).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(most).toBe(3)
  })

  it('starts nothing more after a rejection', async () => {
    const started: number[] = []
    const run = forEachLimited([1, 2, 3, 4, 5, 6, 7, 8], 3, async (item) => {
      started.push(item)
      await new Promise((resolve) => setTimeout(resolve, item === 1 ? 1 : 10))
      if (item === 1) throw new Error('broken')
    })
    await expect(run).rejects.toThrow('broken')
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(started).toEqual([1, 2, 3])
  })

  it('accepts an empty list', async () => {
    await expect(forEachLimited([], 3, () => Promise.reject(new Error()))).resolves.toBeUndefined()
  })
})
