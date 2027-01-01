import { useEffect } from 'react'
import { useStore } from '../store/useStore.js'
import { LANGS, getLang, useLang } from '../lib/i18n.js'

// Launch screen: the still logo with the app name under it, over everything until boot() is
// done and the language is in place (its pack loads apart: without it the first screen would
// show in English for a moment). It goes as soon as both are, with no minimum time. The markup
// and styles are in index.html, outside #root, so they are on screen before the bundle loads and
// React mounting doesn't replace them — this only decides when it goes.
// MAX_MS counts from navigation start, which is also when the splash first painted.
const MAX_MS = 4000    // a slow server never keeps the app behind the splash past this
const FADE_MS = 350

export default function Splash() {
  useLang()   // redraws when a language comes in
  const lang = useStore(s => s.S.lang)
  const ready = useStore(s => s.ready) && getLang() === (LANGS[lang] ? lang : 'en')
  useEffect(() => {
    const el = document.getElementById('splash')
    if (!el) return
    const t = setTimeout(() => {
      el.classList.add('out')
      setTimeout(() => el.remove(), FADE_MS)
    }, ready ? 0 : Math.max(0, MAX_MS - performance.now()))
    return () => clearTimeout(t)
  }, [ready])
  return null
}
