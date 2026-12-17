/** Looking at a year and signing exactly that version of it */
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { describeFailure, tipApi } from '../lib/tip-api'
import { canRetryRead, type TipPageState } from './use-tip-page'

export type SigningProblem =
  /** A day was changed meanwhile: look at the new numbers and confirm again */
  'changed' | 'INVALID_SIGNATURE' | 'INVALID_SIGNED_NAME' | 'refused' | 'unanswered'

export interface SigningInput {
  signedName: string
  signaturePngDataUrl: string
  hasStoppedWorking: boolean
}

const OWN_MESSAGES = ['INVALID_SIGNATURE', 'INVALID_SIGNED_NAME'] as const

function problemOf(error: unknown): SigningProblem {
  const failure = describeFailure(error)
  if (failure.type !== 'refused') return 'unanswered'
  if (failure.code === 'TIP_YEAR_CHANGED') return 'changed'
  return OWN_MESSAGES.find((code) => code === failure.code) ?? 'refused'
}

export function useYearSigning(token: string, year: number, page: TipPageState) {
  const [isSigning, setIsSigning] = useState(false)
  const [problem, setProblem] = useState<SigningProblem | null>(null)

  const query = useQuery({
    queryKey: ['tip-year', token, year],
    queryFn: () => tipApi.getYear(token, year),
    networkMode: 'always',
    retry: canRetryRead,
  })
  const { data: review, dataUpdatedAt, refetch } = query
  // Read again after every change of the page, so that both show the same numbers. When
  // that fails, the old ones stay: the server signs nothing but the days of now.
  const isOlderThanPage = dataUpdatedAt > 0 && dataUpdatedAt < page.updatedAt
  useEffect(() => {
    if (isOlderThanPage) void refetch()
  }, [isOlderThanPage, page.updatedAt, refetch])

  const sign = async (input: SigningInput): Promise<boolean> => {
    if (!review) return false
    setIsSigning(true)
    setProblem(null)
    try {
      await page.signYear(year, { ...input, version: review.version })
      return true
    } catch (error) {
      const found = problemOf(error)
      setProblem(found)
      // The rest of the page shows the old numbers too
      if (found === 'changed') page.reload()
      void refetch()
      return false
    } finally {
      setIsSigning(false)
    }
  }

  return {
    review,
    isLoading: query.isFetching,
    loadProblem: query.isError && !review ? describeFailure(query.error).type : null,
    loadAgain: () => void refetch(),
    sign,
    isSigning,
    problem,
  }
}
