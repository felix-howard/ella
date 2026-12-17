// @vitest-environment happy-dom
import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { tipLogApi, type TipStaffLog } from '../../lib/tip-log-api'
import { TipLogOverviewCard } from './tip-log-overview-card'
import { TipYearCard } from './tip-year-card'
import type { TipLogChange } from './use-tip-log'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const role = vi.hoisted(() => ({ canManageClients: false }))
vi.mock('../../hooks/use-org-role', () => ({ useOrgRole: () => role }))
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}))

const amounts = { cash: '0.00', card: '0.00', total: '0.00' }
const logWith = (changed: Partial<TipStaffLog>) =>
  ({
    id: 'log1',
    displayName: 'Lan',
    phone: '+17135550140',
    isClientPhoneDifferent: false,
    language: 'VI',
    timezone: 'America/Chicago',
    status: 'ACTIVE',
    isPaused: false,
    reminders: { state: 'ON', time: '20:30' },
    consentAt: '2026-12-01T15:00:00.000Z',
    link: 'https://example.test/tips/x',
    invitation: null,
    canSendTexts: true,
    firstMonth: '2026-11',
    lastMonth: '2026-12',
    editableFrom: '2025-01-01',
    lockedYears: [],
    month: { ...amounts, month: '2026-12', missingDays: [] },
    signatures: [],
    yearRecord: { current: null, former: [], hasDays: false, fileName: 'tip-log-2026-lan' },
    year: { ...amounts, year: 2026, months: [{ ...amounts, month: 12 }] },
    ...changed,
  }) as TipStaffLog

let root: ReturnType<typeof createRoot>
const start = vi.fn<(change: TipLogChange) => void>()
const changes = { start, isPending: false, pendingKey: undefined }
async function show(node: ReactNode) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () =>
    root.render(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>)
  )
}
const button = (text: string) =>
  [...document.querySelectorAll('button')].filter((x) => x.textContent === text).at(-1)

afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
  start.mockReset()
  role.canManageClients = false
})

describe('texts to the tech', () => {
  const overview = (changed: Partial<TipStaffLog>) =>
    show(<TipLogOverviewCard tipLog={logWith(changed)} changes={changes} />)

  it('offers to send only when the office may text this phone', async () => {
    await overview({})
    expect(button('tipLog.action.sendLink')?.disabled).toBe(false)
    expect(button('tipLog.action.pause')).toBeDefined()
  })

  it.each([
    { status: 'STOPPED' },
    { status: 'PAUSED', isPaused: true },
    { canSendTexts: false },
  ] as const)('does not offer it for %j', async (changed) => {
    await overview(changed)
    expect(button('tipLog.action.sendLink')).toBeUndefined()
    expect(button('tipLog.action.copyLink')).toBeDefined()
  })

  it('waits with the same link until it may be sent again', async () => {
    const sentAt = '2026-12-17T15:00:00.000Z'
    const retryAt = '2026-12-18T15:00:00.000Z'
    await overview({ invitation: { sentAt, retryAt, status: 'SENT' } })
    expect(button('tipLog.action.sendLink')?.disabled).toBe(true)
  })

  it('can resume a log that was paused before the tech said STOP', async () => {
    await overview({ status: 'STOPPED', isPaused: true })
    expect(document.body.textContent).toContain('tipLog.notice.stopped')
    expect(document.body.textContent).toContain('tipLog.notice.paused')
    await act(async () => button('tipLog.action.resume')!.click())
    expect(start.mock.lastCall![0].run).toBe(tipLogApi.resume)
  })
})

describe('closing a year', () => {
  const yearCard = (lockedYears: number[]) =>
    show(
      <TipYearCard tipLog={logWith({ lockedYears })} changes={changes} onMonthChange={vi.fn()} />
    )

  it('asks first, then closes the shown year', async () => {
    const setYearLock = vi.spyOn(tipLogApi, 'setYearLock').mockResolvedValue(logWith({}))
    await yearCard([])
    await act(async () => button('tipLog.year.lock')!.click())
    expect(start).not.toHaveBeenCalled()
    await act(async () => button('tipLog.year.lock')!.click())
    await start.mock.lastCall![0].run('log1', '2026-12')
    expect(setYearLock).toHaveBeenCalledWith('log1', 2026, true, '2026-12')
  })

  it('lets only administrators and managers open it again', async () => {
    await yearCard([2026])
    expect(button('tipLog.year.unlock')).toBeUndefined()
    await act(async () => root.unmount())
    role.canManageClients = true
    await yearCard([2026])
    expect(button('tipLog.year.unlock')).toBeDefined()
  })
})
