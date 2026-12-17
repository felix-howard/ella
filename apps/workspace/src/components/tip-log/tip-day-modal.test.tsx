// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/api-client'
import { tipLogApi, type TipStaffEntry, type TipStaffLog } from '../../lib/tip-log-api'
import { TipDayModal } from './tip-day-modal'
import type { TipDayRow } from './tip-day-rows'
import type { TipLogChange } from './use-tip-log'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}))

const entry: TipStaffEntry = {
  date: '2026-12-16',
  workplaceId: 'w1',
  isDayOff: false,
  cashAmount: '45.00',
  cardAmount: '30.00',
  total: '75.00',
  note: null,
  source: 'SMS',
  isLate: false,
  firstLoggedAt: '2026-12-17T01:00:00.000Z',
}
const tipLog = {
  id: 'log1',
  entries: [entry],
  workplaces: [
    { id: 'w1', name: 'Queen Nails', isActive: true },
    { id: 'w2', name: 'Diamond Nails', isActive: true },
  ],
  month: { month: '2026-12', missingDays: ['2026-12-15'] },
  today: '2026-12-17',
  logDate: '2026-12-17',
  editableFrom: '2025-01-01',
  lockedYears: [],
  signatures: [],
} as unknown as TipStaffLog

let root: ReturnType<typeof createRoot>
const start = vi.fn<(change: TipLogChange) => void>()
const onClose = vi.fn()

async function open(day: TipDayRow | null, log = tipLog) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  const changes = { start, isPending: false, pendingKey: undefined }
  await act(async () =>
    root.render(<TipDayModal tipLog={log} day={day} changes={changes} onClose={onClose} />)
  )
}

const field = (label: string) => {
  const found = [...document.querySelectorAll('label')].find((x) =>
    x.textContent?.startsWith(label)
  )
  return document.getElementById(found!.htmlFor) as HTMLInputElement
}
async function type(label: string, value: string) {
  const input = field(label)
  const prototype = input.tagName === 'SELECT' ? HTMLSelectElement : HTMLInputElement
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(
      new Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })
    )
  })
}
async function press(text: string) {
  const button = [...document.querySelectorAll('button')].find((x) => x.textContent === text)!
  await act(async () => button.click())
}
/** Runs the change that was started and returns what is sent to the server */
async function sent(method: 'saveDay' | 'deleteDay') {
  const spy = vi.spyOn(tipLogApi, method).mockResolvedValue(tipLog)
  await start.mock.lastCall![0].run('log1', '2026-12')
  return spy.mock.lastCall
}

afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
  vi.restoreAllMocks()
  start.mockReset()
  onClose.mockReset()
})

describe('TipDayModal', () => {
  it('neither saves nor deletes without a reason', async () => {
    await open({ date: entry.date, entry })
    await press('common.save')
    expect(document.querySelector('[role=alert]')?.textContent).toBe('tipLog.error.INVALID_REASON')
    await press('tipLog.day.delete')
    expect(start).not.toHaveBeenCalled()
  })

  it('sends the corrected amounts together with the day that was shown', async () => {
    await open({ date: entry.date, entry })
    await type('tipLog.amount.cash', '1,200.5')
    await type('tipLog.day.reason', 'Typo')
    await press('common.save')
    const [logId, date, { target, values }] = (await sent('saveDay')) as Parameters<
      typeof tipLogApi.saveDay
    >
    expect([logId, date]).toEqual(['log1', '2026-12-16'])
    expect(target).toEqual({
      workplaceId: 'w1',
      reason: 'Typo',
      expected: { isDayOff: false, cashAmount: '45.00', cardAmount: '30.00', note: null },
    })
    expect(values).toEqual({
      isDayOff: false,
      cashAmount: '1200.50',
      cardAmount: '30.00',
      note: null,
    })
  })

  it('keeps the lines of a note', async () => {
    const note = 'late shift\nparty'
    await open({ date: entry.date, entry: { ...entry, note } })
    expect(field('tipLog.day.note').value).toBe(note)
    await type('tipLog.day.reason', 'Typo')
    await press('common.save')
    const call = (await sent('saveDay')) as Parameters<typeof tipLogApi.saveDay>
    expect(call[2].values.note).toBe(note)
  })

  it('does not save amounts it cannot read', async () => {
    await open(null)
    await type('tipLog.amount.cash', '45 dollars')
    await type('tipLog.day.reason', 'Called')
    await press('common.save')
    expect(document.querySelector('[role=alert]')).not.toBeNull()
    expect(start).not.toHaveBeenCalled()
  })

  it('warns when the year of the chosen day is signed', async () => {
    const signatures = [{ year: 2026, signedName: 'Lan Nguyen' }]
    await open(null, { ...tipLog, signatures } as TipStaffLog)
    expect(document.body.textContent).toContain('tipLog.day.signedYear')
    await type('tipLog.day.date', '2025-12-16')
    expect(document.body.textContent).not.toContain('tipLog.day.signedYear')
  })

  it('warns before a day that is already logged is replaced', async () => {
    await open(null)
    expect(document.body.textContent).not.toContain('tipLog.day.alreadyLogged')
    await type('tipLog.day.date', '2026-12-16')
    expect(document.body.textContent).toContain('tipLog.day.alreadyLogged')
    // The same day at the other salon is still free
    await type('tipLog.day.salon', 'w2')
    expect(document.body.textContent).not.toContain('tipLog.day.alreadyLogged')
  })

  it('shows what somebody else saved meanwhile, and replaces exactly that on the next try', async () => {
    await open({ date: entry.date, entry })
    await type('tipLog.day.reason', 'Typo')
    await press('common.save')
    const other = { isDayOff: false, cashAmount: '99.00', cardAmount: '30.00', note: null }
    const error = new ApiError(409, 'TIP_DAY_CHANGED', '', { details: { current: other } } as never)
    await act(async () => void start.mock.lastCall![0].onProblem!(error))
    expect(document.body.textContent).toContain('tipLog.day.alreadyLogged')
    expect(onClose).not.toHaveBeenCalled()

    await press('common.save')
    const call = (await sent('saveDay')) as Parameters<typeof tipLogApi.saveDay>
    expect(call[2].target.expected).toEqual(other)
    expect(call[2].values.cashAmount).toBe('45.00')
  })
})
