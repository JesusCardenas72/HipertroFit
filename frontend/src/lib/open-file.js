// Files opened with the app from another one: a download tapped, "Open with" or "Share" in a chat or
// in Quick Share. Android only (OpenFilePlugin.java); elsewhere the file is picked by hand.
import { lazyAndroidPlugin } from './mobile.js'

let plugin = null

/** Calls `onFile` with { text } or { error: 'too-big' | 'unreadable' } for the file the app was
 *  opened with, if any, and for each one after. The native side hands each file over once. */
export async function watchOpenFile(onFile) {
  plugin ||= lazyAndroidPlugin('OpenFile')
  const p = (await plugin())?.plugin
  if (!p) return () => {}
  const take = async () => {
    try {
      const r = await p.take()
      if (r?.error || typeof r?.text === 'string') onFile(r)
    } catch { /* older APK without the plugin */ }
  }
  try {
    const h = await p.addListener('file', take)
    take()
    return () => h.remove()
  } catch { return () => {} }
}
