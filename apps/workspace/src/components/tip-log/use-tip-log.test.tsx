// @vitest-environment happy-dom
import { act, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { tipLogApi, type TipStaffLog } from '../../lib/tip-log-api'
import { useTipLog, useTipLogChanges } from './use-tip-log'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const logOf = (month: string, isPaused = false) =>
  ({ id: 'log1', clientId: 'c1', month: { month }, isPaused }) as TipStaffLog

interface ScreenState {
  shown: ReturnType<typeof useTipLog>
  changes: ReturnType<typeof useTipLogChanges>
}
let screen: ScreenState
const keep = (state: ScreenState) => {
  screen = state
}
function Screen({ onRender }: { onRender: (state: ScreenState) => void }) {
  const shown = useTipLog('c1')
  const changes = useTipLogChanges(shown.query.data?.tipLog ?? logOf('2026-12'), shown.store)
  useEffect(() => onRender({ shown, changes }))
  return null
}

let root: ReturnType<typeof createRoot>
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 20))))

beforeEach(async () => {
  root = createRoot(document.createElement('div'))
  vi.spyOn(tipLogApi, 'getForClient').mockResolvedValue({ tipLog: logOf('2026-12'), setup: null })
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <Screen onRender={keep} />
      </QueryClientProvider>
    )
  )
  await settle()
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.restoreAllMocks()
})

it('still opens the other month when a change is saved while that month is loading', async () => {
  let isPaused = false
  vi.mocked(tipLogApi.getForClient)
    // The first try never answers: the change below cancels it
    .mockImplementationOnce(() => new Promise(() => undefined))
    .mockImplementation(async (_, month) => ({
      tipLog: logOf(month ?? '2026-12', isPaused),
      setup: null,
    }))
  await act(async () => screen.shown.setMonth('2026-11'))
  expect(screen.shown.query.isPlaceholderData).toBe(true)

  await act(async () =>
    screen.changes.start({
      key: 'pause',
      run: async (_, month) => {
        isPaused = true
        return logOf(month, true)
      },
    })
  )
  await settle()
  expect(screen.shown.query.isPlaceholderData).toBe(false)
  expect(screen.shown.query.data?.tipLog).toMatchObject({
    month: { month: '2026-11' },
    isPaused: true,
  })
})

it('shows the answer of a change without loading the month again', async () => {
  const calls = vi.mocked(tipLogApi.getForClient).mock.calls.length
  await act(async () =>
    screen.changes.start({ key: 'pause', run: async () => logOf('2026-12', true) })
  )
  await settle()
  expect(screen.shown.query.data?.tipLog?.isPaused).toBe(true)
  expect(tipLogApi.getForClient).toHaveBeenCalledTimes(calls)
})
