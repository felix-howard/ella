import { afterEach, describe, expect, it, vi } from 'vitest'
import { dismissWelcome, isWelcomeDismissed } from './welcome-dismissed'

const TOKEN = 'A'.repeat(43)
const OTHER_TECH = `B${'A'.repeat(42)}`

function stubStorage(storage: Record<string, string>) {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => (key in storage ? storage[key] : null),
    setItem: (key: string, value: string) => {
      storage[key] = value
    },
  })
}

afterEach(() => vi.unstubAllGlobals())

describe('welcome question on this phone', () => {
  it('remembers a decline for its own link only', () => {
    stubStorage({})
    expect(isWelcomeDismissed(TOKEN)).toBe(false)
    dismissWelcome(TOKEN)
    expect(isWelcomeDismissed(TOKEN)).toBe(true)
    expect(isWelcomeDismissed(OTHER_TECH)).toBe(false)
  })

  it('keeps the page usable when the phone blocks storage', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    })
    expect(() => dismissWelcome(TOKEN)).not.toThrow()
    expect(isWelcomeDismissed(TOKEN)).toBe(false)
  })
})
