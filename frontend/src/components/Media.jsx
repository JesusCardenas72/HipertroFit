import { useEffect, useState } from 'react'
import { imgSrc, gifSrc } from '../lib/exercises.js'
import { cutoutBackground } from '../lib/thumb-cutout.js'
import { useStore } from '../store/useStore.js'
import { t, exerciseNameFor } from '../lib/i18n.js'
import Icon from './Icon.jsx'
import { muscleGlyphOf } from '../lib/glyphs.js'

// Big autoplaying animation; tap toggles to the still frame. `compact` shrinks it (superset cards).
// A custom exercise shows the picture you gave it: a still image only (no play toggle), or an
// animated GIF with its first frame as the still. Without one, nothing renders.
// `minimizable` (workout view) adds a persistent minimize/expand control so the animation stops
// eating the screen; the chosen size is saved to settings and carries across exercises and
// future workouts (issue #12). Settings can also turn workout media off entirely
// (gifSize 'off') — then nothing renders here and the exercise card closes up, exactly like
// a custom exercise without media. Any other/legacy value behaves as 'full'.
export default function Media({ ex, id, compact, minimizable }) {
  const [playing, setPlaying] = useState(true)
  const gifSize = useStore(s => s.S.gifSize)
  const update = useStore(s => s.update)
  // Pictures that did not load (no signal at the gym, no media server): the animation gives way to
  // the still, and without either the muscle it trains takes their place.
  const [failed, setFailed] = useState([])
  if (!ex.gif && !ex.img) return null
  const gif = ex.gif ? gifSrc(ex) : null, still = ex.img ? imgSrc(ex) : null
  const animated = !!gif && !failed.includes(gif)
  const src = [animated && playing ? gif : still, still, gif].find(x => x && !failed.includes(x))
  if (minimizable && gifSize === 'off') return null
  const mini = minimizable && gifSize === 'mini'
  // The workout toggle steps through the same three sizes the Settings selector offers —
  // full → mini → off (hidden) → full — one press at a time. When off, this renders nothing
  // and the way back is the "Expand" chip beside the exercise number (see Workout.jsx).
  const toggleSize = e => { e.stopPropagation(); update(s => { s.gifSize = mini ? 'off' : 'mini' }) }
  return (
    <div className={'exmedia' + (compact ? ' compact' : '') + (mini ? ' mini' : '')} id={id} onClick={() => animated && setPlaying(p => !p)}>
      {src ? <img decoding="async" draggable={false} src={src} alt={exerciseNameFor(ex)} onError={() => setFailed(f => [...f, src])} />
        : <div className="exmedia-x" role="img" aria-label={exerciseNameFor(ex)}><Icon name={muscleGlyphOf(ex) || 'dumbbell'} /></div>}
      {minimizable && (
        <button className="giftoggle" onClick={toggleSize}>
          <Icon name={mini ? 'eyeSlash' : 'minimize'} />{mini ? t('Hide') : t('Minimize')}
        </button>
      )}
      {!mini && animated && (
        <span className="gifhint">
          <Icon name={playing ? 'pause' : 'play'} />{playing ? t('tap to pause') : t('tap to play')}
        </span>
      )}
    </div>
  )
}

// Without a picture of its own an exercise shows the muscle it trains. `muscle` (exercise
// lists) adds that muscle as a badge on the picture's corner, so a routine reads by muscle.
// Thumbnails have a white studio background; each picture is cut out once (see lib/thumb-cutout.js)
// and the result kept for the session. If the browser will not read the pixels, the original shows;
// if the picture does not load, the muscle does.
const cutouts = new Map()
function cutoutOf(src) {
  if (!cutouts.has(src)) cutouts.set(src, new Promise(resolve => {
    const img = new Image()
    img.onload = () => {
      try {
        const c = document.createElement('canvas')
        c.width = img.naturalWidth; c.height = img.naturalHeight
        const ctx = c.getContext('2d', { willReadFrequently: true })
        ctx.drawImage(img, 0, 0)
        const data = ctx.getImageData(0, 0, c.width, c.height)
        cutoutBackground(data.data, c.width, c.height)
        ctx.putImageData(data, 0, 0)
        resolve(c.toDataURL('image/png'))
      } catch { resolve(src) }   // tainted canvas or no 2D context: keep the original
    }
    // Not kept: the next time it is shown it is asked for again.
    img.onerror = () => { cutouts.delete(src); resolve(null) }
    img.src = src
  }))
  return cutouts.get(src)
}

export function Thumb({ ex, muscle }) {
  const src = ex.img ? imgSrc(ex) : null
  const [cut, setCut] = useState(null)
  const [lost, setLost] = useState(false)
  useEffect(() => {
    setCut(null); setLost(false)
    if (!src) return
    let live = true
    cutoutOf(src).then(url => { if (live) { setCut(url); setLost(!url) } })
    return () => { live = false }
  }, [src])
  const glyph = muscleGlyphOf(ex)
  if (!src || lost) return <div className="thumb thumb-x"><Icon name={glyph || 'dumbbell'} /></div>
  // Hidden until its cut-out is ready, so the white box never flashes.
  const img = <img className="thumb" loading="lazy" decoding="async" draggable={false} src={cut || src} alt=""
    style={cut ? undefined : { opacity: 0 }} />
  if (!muscle || !glyph) return img
  return <span className="thumb-wrap">{img}<Icon name={glyph} className="thumb-mus" /></span>
}
