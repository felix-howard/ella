/** Loading and changing the tip log of one client */
import { useState } from 'react'
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { tipLogApi, type TipStaffLog } from '../../lib/tip-log-api'
import { toast } from '../../stores/toast-store'
import { tipLogErrorText } from './tip-log-errors'

export const TIP_LOG_LIST_KEY = ['tip-logs']
const logKey = (clientId: string) => ['tip-log', clientId]
const historyKey = (logId: string) => ['tip-log-history', logId]

const MIN_REFETCH_MS = 60_000

type ClientTipLog = Awaited<ReturnType<typeof tipLogApi.getForClient>>

/** Shows the answer of a change at once and reads other months again */
async function storeTipLog(queryClient: QueryClient, clientId: string, tipLog: TipStaffLog) {
  // An answer that is still on its way is older than this one
  await queryClient.cancelQueries({ queryKey: logKey(clientId) })
  queryClient.setQueriesData<ClientTipLog>({ queryKey: logKey(clientId) }, (shown) => {
    const isSameMonth = !shown?.tipLog || shown.tipLog.month.month === tipLog.month.month
    return shown && isSameMonth ? { tipLog, setup: null } : shown
  })
  // Other months are older than this change now, and loading one may have been cancelled above
  void queryClient.invalidateQueries({
    queryKey: logKey(clientId),
    predicate: ({ state }) =>
      (state.data as ClientTipLog | undefined)?.tipLog?.month.month !== tipLog.month.month,
  })
  void queryClient.invalidateQueries({ queryKey: historyKey(tipLog.id) })
  void queryClient.invalidateQueries({ queryKey: TIP_LOG_LIST_KEY })
}

export function useTipLog(clientId: string) {
  /** Undefined: the month the tech is in */
  const [month, setMonth] = useState<string>()
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: [...logKey(clientId), month],
    queryFn: () => tipLogApi.getForClient(clientId, month),
    placeholderData: keepPreviousData,
    // Read again when the link may be sent again, so that the button works then
    refetchInterval: ({ state }) => {
      const retryAt = state.data?.tipLog?.invitation?.retryAt
      return retryAt ? Math.max(new Date(retryAt).getTime() - Date.now(), MIN_REFETCH_MS) : false
    },
  })
  const store = (tipLog: TipStaffLog) => storeTipLog(queryClient, clientId, tipLog)
  return { query, setMonth, store }
}

export interface TipLogChange {
  /** Names the button that shows progress */
  key: string
  run: (logId: string, month: string) => Promise<TipStaffLog>
  onDone?: (tipLog: TipStaffLog) => void
  /** Return true when the problem is shown elsewhere */
  onProblem?: (error: unknown) => boolean
}

export interface TipLogChanges {
  start: (change: TipLogChange) => void
  isPending: boolean
  pendingKey: string | undefined
}

/** One change at a time, so that an older answer can never replace a newer one */
export function useTipLogChanges(
  tipLog: TipStaffLog,
  store: (tipLog: TipStaffLog) => Promise<void>
): TipLogChanges {
  const queryClient = useQueryClient()
  const mutation = useMutation({
    mutationFn: ({ run }: TipLogChange) => run(tipLog.id, tipLog.month.month),
    onSuccess: async (changed, { onDone }) => {
      await store(changed)
      onDone?.(changed)
    },
    onError: (error, { onProblem }) => {
      // Somebody else may have changed the log, or the answer got lost after saving
      void queryClient.invalidateQueries({ queryKey: logKey(tipLog.clientId) })
      if (!onProblem?.(error)) toast.error(tipLogErrorText(error))
    },
  })
  return {
    start: (change) => {
      if (!mutation.isPending) mutation.mutate(change)
    },
    isPending: mutation.isPending,
    pendingKey: mutation.isPending ? mutation.variables.key : undefined,
  }
}

export function useTipHistory(logId: string, month: string, isOpen: boolean) {
  return useQuery({
    queryKey: [...historyKey(logId), month],
    queryFn: () => tipLogApi.history(logId, month),
    enabled: isOpen,
  })
}
