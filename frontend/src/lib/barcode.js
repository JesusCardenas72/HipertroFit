// Product barcodes: which numbers are one, and which food a scanned one is. Pure — reading the
// code with the camera is lib/scanner.js.
import { productByCode } from './food-pack.js'

/** Whether the last digit is the right one: every EAN / UPC carries a check against misreadings. */
export function validCode(code) {
  if (!/^(\d{8}|\d{12,14})$/.test(code || '')) return false
  const sum = [...code].reverse().reduce((s, d, i) => s + d * (i % 2 ? 3 : 1), 0)
  return sum % 10 === 0
}

/** One spelling per product: a UPC-A is the EAN-13 that starts with a zero, an EAN-14 of a single
 *  unit is the EAN-13 with one more. */
export const canonCode = code => {
  const s = String(code || '').replace(/\D/g, '')
  return s.length === 12 ? '0' + s : s.length === 14 && s[0] === '0' ? s.slice(1) : s
}
export const sameCode = (a, b) => !!a && !!b && canonCode(a) === canonCode(b)

/** Codes a shop prints itself for what it weighs (EAN-13 from 20 to 29): they carry the weight or
 *  the price, so the next packet of the same thing has another one. */
export const isStoreCode = code => /^2\d{12}$/.test(canonCode(code))

/**
 * The food with this code: { food, from } or { missing, name, b } or { error }.
 * The user's own foods go first (their correction of a product wins), then the catalogue on the
 * device, and only then Open Food Facts. `pack` gives the catalogue (it may fail), `online` asks
 * for one product (lib/off.js productOnline).
 */
export async function findByCode(raw, { own = [], pack, online }) {
  const code = canonCode(raw)
  const mine = own.find(f => sameCode(f.ean, code))
  if (mine) return { food: mine, from: 'own' }
  const p = await pack().catch(() => null)
  const hit = p && productByCode(p, code)
  if (hit) return { food: hit, from: 'pack' }
  try {
    const r = await online(code)
    if (r?.food) return { food: r.food, from: 'online' }
    // Listed without usable values: at least its name need not be typed.
    return { missing: true, name: r?.name || '', b: r?.b || '' }
  } catch (e) { return { error: e.code || 'offline' } }
}
