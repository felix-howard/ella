import { afterEach, describe, expect, it, vi } from 'vitest'
import { canShareFile, shareFile } from './share-file'

const file = new File(['%PDF'], 'tip-report.pdf', { type: 'application/pdf' })
const phone = (navigator: object) => vi.stubGlobal('navigator', navigator)

afterEach(() => vi.unstubAllGlobals())

describe('sharing a file', () => {
  it('needs a browser that takes this file, not only links', () => {
    phone({ share: vi.fn(), canShare: () => true })
    expect(canShareFile(file)).toBe(true)
    phone({ share: vi.fn(), canShare: () => false })
    expect(canShareFile(file)).toBe(false)
    phone({ share: vi.fn() })
    expect(canShareFile(file)).toBe(false)
    phone({})
    expect(canShareFile(file)).toBe(false)
  })

  it('hands over the file at once, inside the tap', () => {
    const share = vi.fn().mockResolvedValue(undefined)
    phone({ share })
    void shareFile(file)
    expect(share).toHaveBeenCalledWith({ files: [file], title: 'tip-report.pdf' })
  })

  it('tells a closed window from a failure', async () => {
    phone({ share: vi.fn().mockResolvedValue(undefined) })
    expect(await shareFile(file)).toBe('opened')
    phone({ share: vi.fn().mockRejectedValue(new DOMException('', 'AbortError')) })
    expect(await shareFile(file)).toBe('closed')
    phone({ share: vi.fn().mockRejectedValue(new DOMException('', 'NotAllowedError')) })
    expect(await shareFile(file)).toBe('failed')
  })
})
