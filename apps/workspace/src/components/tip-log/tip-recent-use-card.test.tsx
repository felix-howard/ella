// @vitest-environment happy-dom
import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import i18n from '../../lib/i18n'
import type { TipLogListRow } from '../../lib/tip-log-api'
import { TipLogTable } from './tip-log-table'
import { TipRecentUseCard } from './tip-recent-use-card'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}))

let root: ReturnType<typeof createRoot>
async function show(node: ReactNode) {
  const container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  await act(async () => root.render(node))
  return container
}

describe('how the tip log works out', () => {
  beforeAll(() => i18n.changeLanguage('en'))
  afterEach(async () => {
    await act(async () => root.unmount())
    document.body.replaceChildren()
  })

  it('never rounds a share up', async () => {
    const use = { loggedDays: 699, expectedDays: 1000, texts: 200, understoodTexts: 199 }
    const { textContent } = await show(<TipRecentUseCard recentUse={use} />)
    expect(textContent).toContain('69% of the days logged')
    expect(textContent).toContain('699 of 1000 days')
    expect(textContent).toContain('99% of the texts understood')
    expect(textContent).toContain('199 of 200 texts')
  })

  it('shows only what there is something to say about', async () => {
    const none = { loggedDays: 0, expectedDays: 0, texts: 0, understoodTexts: 0 }
    const container = await show(<TipRecentUseCard recentUse={none} />)
    expect(container.textContent).toBe('')
    await act(async () =>
      root.render(<TipRecentUseCard recentUse={{ ...none, expectedDays: 5 }} />)
    )
    expect(container.textContent).toContain('0% of the days logged')
    expect(container.textContent).not.toContain('texts')
  })

  it('shows the same for each tech in the list', async () => {
    const amounts = { cash: '0.00', card: '0.00', total: '0.00' }
    const row = (id: string, recentUse: TipLogListRow['recentUse']): TipLogListRow => ({
      id,
      clientId: id,
      displayName: id,
      phone: '+17135550140',
      status: 'ACTIVE',
      reminders: 'ON',
      lastEntryDate: null,
      month: { ...amounts, month: '2027-01', missingDays: 0 },
      year: { ...amounts, year: 2027 },
      salonReports: { lastSharedMonth: null, openMonths: 0 },
      recentUse,
    })
    const container = await show(
      <TipLogTable
        isOutdated={false}
        rows={[
          row('a', { loggedDays: 9, expectedDays: 14, texts: 11, understoodTexts: 9 }),
          row('b', { loggedDays: 3, expectedDays: 3, texts: 4, understoodTexts: 4 }),
          row('c', null),
        ]}
      />
    )
    const header = [...container.querySelectorAll('th')].findIndex(
      ({ textContent }) => textContent === 'Last 14 days'
    )
    const cells = [...container.querySelectorAll('tbody tr')].map(
      (line) => line.children[header].textContent
    )
    expect(cells).toEqual(['9 of 14 days2 of 11 texts unclear', '3 of 3 days', '–'])
  })
})
