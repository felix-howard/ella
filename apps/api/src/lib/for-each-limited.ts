/**
 * Runs `work` for every item, at most `limit` at a time. After a rejection no
 * further item is started, so `work` should handle its own errors when the
 * others must go on.
 */
export async function forEachLimited<T>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<void>
): Promise<void> {
  let next = 0
  let isStopped = false
  const worker = async () => {
    while (!isStopped && next < items.length) {
      try {
        await work(items[next++])
      } catch (error) {
        isStopped = true
        throw error
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
}
