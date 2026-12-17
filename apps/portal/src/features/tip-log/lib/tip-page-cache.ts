/**
 * The months of one tip page that were already read. A read that started before a
 * change must not bring back the old numbers, and no change may empty the page on
 * screen: what is typed there would be gone.
 */
import { CancelledError, type QueryClient } from '@tanstack/react-query'
import { tipApi, type TipEntry, type TipPageData } from './tip-api'

const FRESH_FOR_MS = 10_000

/** The day to log now, the reports and signatures are the same on the page of every month */
function withSharedPartOf(page: TipPageData, other: TipPageData): TipPageData {
  const isLogDay = ({ date }: TipEntry) => date === page.logDate
  const entries = [
    ...other.entries.filter((entry) => !isLogDay(entry)),
    ...page.entries.filter(isLogDay),
  ]
  return { ...other, entries, reports: page.reports, signatures: page.signatures }
}

export function tipPageCache(queryClient: QueryClient, token: string) {
  const allMonths = ['tip-page', token]

  /** `month` null is the month of the day to log now */
  const query = (month: string | null) => ({
    queryKey: [...allMonths, month],
    queryFn: () => tipApi.getPage(token, month),
    staleTime: FRESH_FOR_MS,
    // Offline must fail and say so, not wait silently for a connection
    networkMode: 'always' as const,
  })
  const stopReads = () => queryClient.cancelQueries({ queryKey: allMonths })

  async function load(month: string): Promise<void> {
    try {
      await queryClient.fetchQuery(query(month))
    } catch (error) {
      // A change stopped this read: read again
      if (error instanceof CancelledError) return load(month)
      throw error
    }
  }

  return {
    query,
    /** Makes a month ready to be shown */
    load,

    /** Runs one change, which answers with the fresh page of `month` */
    async change(month: string | null, run: () => Promise<TipPageData>): Promise<void> {
      await stopReads()
      try {
        const page = await run()
        // The same for reads that started while the change was on its way
        await stopReads()
        queryClient.setQueriesData<TipPageData>({ queryKey: allMonths }, (other) =>
          other?.logDate === page.logDate ? withSharedPartOf(page, other) : other
        )
        queryClient.setQueryData(query(month).queryKey, page)
        // The other months are read again when they are shown; until then their
        // old copy stays, because the page may be switching to one right now
        void queryClient.invalidateQueries({
          queryKey: allMonths,
          predicate: ({ queryKey }) => queryKey[2] !== month,
        })
      } catch (error) {
        void queryClient.invalidateQueries({ queryKey: allMonths })
        throw error
      }
    },
  }
}
