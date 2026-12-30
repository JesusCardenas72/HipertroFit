// Sums written where a number goes: "250/8" for what one of eight tortillas weighs. Pure, and a
// small parser on purpose: what is typed is never run as code.

const SAME = [[/[xX×·]/g, '*'], [/[÷:]/g, '/'], [/[−–]/g, '-'], [/,/g, '.'], [/(?<=[\d.)\s])gr?(?![a-z])/gi, ' ']]

/** The result of `text` (+ − × ÷ and brackets, comma or point), or null while it makes no sense. */
export function calc(text) {
  const s = SAME.reduce((o, [re, to]) => o.replace(re, to), String(text ?? ''))
  const tokens = s.match(/\d+\.?\d*|\.\d+|[-+*/()]|\S/g) || []
  let i = 0
  const atom = () => {
    const x = tokens[i++]
    if (x === '-') return -atom()
    if (x === '(') { const v = sum(); return tokens[i++] === ')' ? v : NaN }
    return /^[\d.]+$/.test(x || '') ? parseFloat(x) : NaN
  }
  const product = () => {
    let v = atom()
    while (tokens[i] === '*' || tokens[i] === '/') v = tokens[i++] === '*' ? v * atom() : v / atom()
    return v
  }
  const sum = () => {
    let v = product()
    while (tokens[i] === '+' || tokens[i] === '-') v = tokens[i++] === '+' ? v + product() : v - product()
    return v
  }
  const v = sum()
  return i === tokens.length && Number.isFinite(v) ? v : null
}

/** Whether it is more than a plain number, so its result is worth showing. */
export const isSum = text => /[-+*/xX×·÷:−–(]/.test(String(text ?? ''))
