import { describe, expect, it } from 'vitest'
import qrcode from 'qrcode-generator'
import { qrPath, tipSignUpLink } from './tip-qr'

describe('tipSignUpLink', () => {
  it('opens a text TIP in the form both iPhone and Android understand', () => {
    expect(tipSignUpLink('+18785550100')).toBe('sms:+18785550100?&body=TIP')
  })
})

describe('qrPath', () => {
  it('draws exactly the dark squares of the code, with the white border around them', () => {
    const text = tipSignUpLink('+18785550100')
    const code = qrcode(0, 'M')
    code.addData(text)
    code.make()
    const count = code.getModuleCount()

    const { path, size } = qrPath(text)
    expect(size).toBe(count + 8)

    const drawn = new Set<string>()
    for (const [, x, y, width] of path.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
      for (let i = 0; i < Number(width); i += 1) drawn.add(`${Number(x) + i},${y}`)
    }
    const dark = new Set<string>()
    for (let row = 0; row < count; row += 1) {
      for (let column = 0; column < count; column += 1) {
        if (code.isDark(row, column)) dark.add(`${column + 4},${row + 4}`)
      }
    }
    expect(drawn).toEqual(dark)
  })
})
