import { expect, it } from 'vitest'
import { calc, isSum } from './calc.js'

it('works out what is written in a number field', () => {
  expect(calc('250/8')).toBe(31.25)
  expect(calc('250 ÷ 8')).toBe(31.25)
  expect(calc('250 g : 8')).toBe(31.25)
  expect(calc('250gr/8')).toBe(31.25)
  expect(calc('8 x 100 / 250')).toBe(3.2)
  expect(calc('2+3×4−1')).toBe(13)
  expect(calc('(250-10)/8')).toBe(30)
  expect(calc('100/8/2')).toBe(6.25)
  expect(calc('31,5')).toBe(31.5)
  expect(calc('-(2-5)')).toBe(3)
})

it('says nothing while it is half written or makes no sense', () => {
  for (const s of ['', null, '250/', '/8', '(250/8', '250)', '25 0', '1.2.3', '250/0', 'abc', '2**3', '250/8;alert(1)', '()']) expect(calc(s)).toBe(null)
})

it('tells a sum from a number', () => {
  expect(isSum('250/8')).toBe(true)
  expect(isSum('31,25')).toBe(false)
  expect(isSum('')).toBe(false)
})
