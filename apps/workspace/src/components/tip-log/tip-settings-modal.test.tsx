// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { tipLogApi, type TipStaffLog } from '../../lib/tip-log-api'
import { TipSettingsModal } from './tip-settings-modal'
import type { TipLogChange } from './use-tip-log'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}))

const logWith = (time: string) =>
  ({
    displayName: 'Lan',
    phone: '+17135550140',
    language: 'VI',
    timezone: 'America/Chicago',
    reminders: { state: 'ON', time },
  }) as TipStaffLog

const root = createRoot(document.body.appendChild(document.createElement('div')))
const start = vi.fn<(change: TipLogChange) => void>()
const changes = { start, isPending: false, pendingKey: undefined }
const show = (tipLog: TipStaffLog) =>
  act(async () =>
    root.render(<TipSettingsModal tipLog={tipLog} changes={changes} onClose={vi.fn()} />)
  )

afterEach(async () => {
  await act(async () => root.unmount())
  vi.restoreAllMocks()
})

it('sends only what was changed here, not what the tech changed meanwhile', async () => {
  const update = vi.spyOn(tipLogApi, 'updateSettings').mockResolvedValue(logWith('19:00'))
  await show(logWith('20:30'))
  await show(logWith('19:00'))
  const name = document.querySelector<HTMLInputElement>('[role=dialog] input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(name, 'Lan Ng')
    name.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const save = document.querySelector<HTMLButtonElement>('button[type=submit]')!
  await act(async () => save.click())
  await start.mock.lastCall![0].run('log1', '2026-12')
  expect(update).toHaveBeenCalledWith('log1', { displayName: 'Lan Ng' }, '2026-12')
})
