// A photo of the nutrition table, for the values of a food that no catalogue has. Only in the
// Android app (NutritionLabelPlugin.java): the phone's camera app takes the picture and Google Play
// services reads it on the phone, so it works offline, needs no camera permission and sends the
// picture nowhere. Browsers and iOS have no text reader to offer; there the values are typed.
import { lazyAndroidPlugin } from './mobile.js'
import { readLabel } from './nutrition-label.js'

const native = lazyAndroidPlugin('NutritionLabel')

/** Whether this device can do it; has the reader downloaded in the meantime, if it is missing. */
export async function canReadLabel(box = native) {
  const p = (await box())?.plugin
  if (!p) return false
  p.prepare().catch(() => {})
  return true
}

/**
 * Takes the picture and reads it: { label } (lib/nutrition-label.js) or { problem }: 'downloading'
 * (Play services is still fetching the reader), 'unread' (no table in the picture) or 'failed'.
 * Null when the user came back without a picture.
 */
export async function photographLabel(box = native) {
  const p = (await box())?.plugin
  if (!p) return { problem: 'failed' }
  try {
    const { words } = await p.capture()
    if (!words) return null
    const label = readLabel(words)
    return label ? { label } : { problem: 'unread' }
  } catch (e) {
    return { problem: e?.code === 'DOWNLOADING' ? 'downloading' : 'failed' }
  }
}
