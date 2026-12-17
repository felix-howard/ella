// @vitest-environment happy-dom
import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { tipLogApi, type TipSignUpRequest } from '../../lib/tip-log-api'
import { TipSignUpRequestsCard } from './tip-sign-up-requests-card'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const role = vi.hoisted(() => ({ canViewPhone: true }))
vi.mock('../../hooks/use-org-role', () => ({ useOrgRole: () => role }))
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}))

let root: ReturnType<typeof createRoot>
async function show(clients: TipSignUpRequest['clients']) {
  vi.spyOn(tipLogApi, 'signUps').mockResolvedValue([
    { id: 'r1', phone: '+17135550201', requestedAt: '2026-12-17T15:00:00.000Z', clients },
  ])
  root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <TipSignUpRequestsCard />
      </QueryClientProvider>
    )
  )
  await act(async () => void (await new Promise((done) => setTimeout(done, 20))))
}
const links = () =>
  [...document.querySelectorAll('a')].map((link) => [link.getAttribute('href'), link.textContent])

afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
  vi.restoreAllMocks()
  role.canViewPhone = true
})

it('lets those who see the full phone add an unknown person', async () => {
  await show([])
  expect(links()).toEqual([['/clients/new', 'tipLog.signUps.addClient']])
})

it('sends everybody else to an administrator', async () => {
  role.canViewPhone = false
  await show([])
  expect(links()).toEqual([])
  expect(document.body.textContent).toContain('tipLog.signUps.askAdmin')
})

it('says that an unknown caller needs a name first', async () => {
  await show([
    { id: 'c1', name: 'New Caller', hasTipLog: false, isIdentified: false },
    { id: 'c2', name: 'An', hasTipLog: false, isIdentified: true },
  ])
  expect(links()).toEqual([
    ['/clients/$clientId', 'New Caller (tipLog.signUps.nameFirst)'],
    ['/clients/$clientId', 'An'],
  ])
})
