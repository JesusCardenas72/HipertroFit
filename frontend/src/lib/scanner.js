// Reading a barcode with the camera. Two ways, and neither adds a package:
//  - the Android app: Google Play services' own scanner screen (BarcodeScannerPlugin.java), which
//    needs no camera permission because the app never sees the picture;
//  - a browser with BarcodeDetector (Chrome on Android and Mac): the camera inside our sheet.
// Safari and the iOS app have neither; there the number is typed.
import { MOBILE, lazyAndroidPlugin } from './mobile.js'
import { validCode } from './barcode.js'

const FORMATS = ['ean_13', 'ean_8', 'upc_a']
const native = lazyAndroidPlugin('BarcodeScanner')

/**
 * The Android app's scanner. { code } — null when the user backed out — or { problem }:
 * 'downloading' (Play services is still fetching the module) or 'failed'. Null off Android.
 */
export async function scanNative(box = native) {
  const p = (await box())?.plugin
  if (!p) return null
  try { return { code: (await p.scan()).code || null } } catch (e) {
    return { problem: e?.code === 'DOWNLOADING' ? 'downloading' : 'failed' }
  }
}

/** Whether this browser can read barcodes itself. */
export async function canScanWeb(g = globalThis) {
  if (MOBILE || !g.BarcodeDetector || !g.navigator?.mediaDevices?.getUserMedia) return false
  try { return (await g.BarcodeDetector.getSupportedFormats()).includes('ean_13') } catch { return false }
}

/**
 * Shows the camera in `video` and calls onCode with the first valid barcode. Returns a function
 * that stops it, usable at once: also while the browser is still asking for permission.
 */
export function scanWeb(video, onCode, onProblem, g = globalThis) {
  let stream = null, tm = null, off = false
  const stop = () => {
    off = true
    clearTimeout(tm)
    stream?.getTracks().forEach(x => x.stop())
    stream = null
  }
  ;(async () => {
    try {
      const supported = await g.BarcodeDetector.getSupportedFormats()
      const detector = new g.BarcodeDetector({ formats: FORMATS.filter(f => supported.includes(f)) })
      const s = await g.navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false })
      if (off) { s.getTracks().forEach(x => x.stop()); return }
      stream = s
      video.srcObject = s
      await video.play()
      const look = async () => {
        if (off) return
        // A frame that cannot be read is skipped: the next one comes in a moment.
        const found = await detector.detect(video).catch(() => [])
        if (off) return
        const hit = found.find(x => validCode(x.rawValue))
        if (hit) { stop(); onCode(hit.rawValue); return }
        tm = setTimeout(look, 150)
      }
      look()
    } catch (e) {
      if (off) return
      stop()
      onProblem(e?.name === 'NotAllowedError' ? 'denied' : 'failed')
    }
  })()
  return stop
}
