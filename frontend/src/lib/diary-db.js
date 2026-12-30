// Where the old months of the diary live: IndexedDB, one JSON text per month (lib/cold-diary.js).
// Everything here rejects when the database is not available; the store decides what that means.

const DB_NAME = 'hipertrofit-diary'
const STORE = 'months'

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined' || !indexedDB) { reject(new Error('IndexedDB unavailable')); return }
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE) }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(new Error('IndexedDB blocked'))
  })
}

async function run(mode, fn) {
  const db = await openDb()
  try {
    return await new Promise((resolve, reject) => {
      // Strict: "done" means on the disk, since the only other copy is dropped right after.
      const tx = db.transaction(STORE, mode, { durability: 'strict' })
      const out = fn(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(out)
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('IndexedDB aborted'))
    })
  } finally { db.close() }
}

/** month → JSON of those asked for; one the database does not have is simply not in it. */
export async function readMonths(months) {
  const out = new Map()
  await run('readonly', st => {
    for (const m of months) { const r = st.get(m); r.onsuccess = () => { if (typeof r.result === 'string') out.set(m, r.result) } }
  })
  return out
}
/** All of them or none. */
export const writeMonths = months => run('readwrite', st => { for (const [m, json] of months) st.put(json, m) })
export const clearMonths = () => run('readwrite', st => { st.clear() })
