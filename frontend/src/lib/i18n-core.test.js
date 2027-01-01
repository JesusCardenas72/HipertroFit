import { afterEach, expect, it } from 'vitest'
import { setLang, t } from './i18n.js'

afterEach(() => setLang('en'))

it('picks the plural form from the count, written as a number or as text', async () => {
  await setLang('es')
  expect(t('{0} sets', 1)).toBe('1 serie')
  expect(t('{0} sets', '1')).toBe('1 serie')
  expect(t('{0} sets', '+1')).toBe('+1 serie')
  expect(t('{0} sets', 3)).toBe('3 series')
  expect(t('{0} sets', '1,5')).toBe('1,5 series')
  expect(t('{0} sets', '1/20')).toBe('1/20 series')
  expect(t('{0} sets short of the minimum', 1)).toBe('Falta 1 serie para el mínimo')
})
