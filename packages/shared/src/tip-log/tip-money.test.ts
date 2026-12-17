import { describe, expect, it } from 'vitest'
import {
  amountToCents,
  amountToInput,
  centsToAmount,
  formatAmount,
  formatMoney,
  parseAmount,
} from './tip-money'

describe('typed amounts', () => {
  it.each([
    ['45', 4500],
    ['45.5', 4550],
    ['45.50', 4550],
    ['45.', 4500],
    ['.5', 50],
    ['0', 0],
    ['0045', 4500],
    [' $45 ', 4500],
    ['$ 45', 4500],
    ['1,200', 120000],
    ['1,200.50', 120050],
    ['9999.99', 999999],
    // Vietnamese number keys
    ['45,50', 4550],
    ['45,5', 4550],
    ['0,29', 29],
  ])('reads %s', (input, cents) => {
    expect(parseAmount(input)).toBe(cents)
  })

  it.each([
    '',
    ' ',
    '.',
    ',',
    '$',
    '-5',
    '45 30',
    '4$5',
    '45$',
    '45 - 30x',
    'abc',
    '1.200',
    '45.505',
    '12345',
    '12,345',
    '1,2,3',
    '4e3',
  ])('does not guess %j', (input) => {
    expect(parseAmount(input)).toBeNull()
  })

  it('never loses a cent on the way', () => {
    for (let cents = 0; cents <= 999_999; cents += 7) {
      const amount = centsToAmount(cents)
      if (amountToCents(amount) !== cents || parseAmount(amount) !== cents) {
        throw new Error(`${cents} became ${amount}`)
      }
    }
  })

  it('formats amounts', () => {
    expect(formatMoney('1234567.50')).toBe('$1,234,567.50')
    expect(formatAmount('0.00')).toBe('0.00')
    expect([amountToInput('45.00'), amountToInput('45.50'), amountToInput('0.00')]).toEqual([
      '45',
      '45.50',
      '0',
    ])
  })
})
