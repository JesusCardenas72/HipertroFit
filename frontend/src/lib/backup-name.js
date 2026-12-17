// The name every backup file gets, wherever it lands (Drive sync, the auto-backup folder, a
// manual export): a five-digit running number, the date, and a fixed tail —
//
//   00001.2026-12-17-hipertrofit.bckup.json
//
// The number is what orders them: the newest copy is the highest number, whatever the dates
// say (two devices can write on the same day). It sorts as text too, since it is zero-padded.
// The same pattern lives in drive-sync/Code.gs (the Apps Script that writes them into Drive) and
// in BackupFolderPlugin.java (which refuses to delete anything else) — keep the three in step.

export const SEQ_DIGITS = 5
export const BACKUP_TAIL = '-hipertrofit.bckup.json'
export const BACKUP_NAME_RE = /^(\d{5})\.(\d{4}-\d{2}-\d{2})-hipertrofit\.bckup\.json$/

/** 7, '2026-12-17' → '00007.2026-12-17-hipertrofit.bckup.json' */
export function backupName(seq, iso) {
  const n = Math.max(1, Math.floor(Number(seq) || 1))
  return String(n).padStart(SEQ_DIGITS, '0') + '.' + iso + BACKUP_TAIL
}

/** { seq, date } for a name written by backupName(), null for anything else. */
export function parseBackupName(name) {
  const m = typeof name === 'string' ? BACKUP_NAME_RE.exec(name) : null
  return m ? { seq: Number(m[1]), date: m[2] } : null
}

/** The highest running number among `names` (0 when none of them is ours). */
export function maxSeq(names) {
  let max = 0
  for (const n of names || []) {
    const p = parseBackupName(n)
    if (p && p.seq > max) max = p.seq
  }
  return max
}

/** The name the next copy written next to `names` gets. */
export function nextBackupName(names, iso) {
  return backupName(maxSeq(names) + 1, iso)
}

/**
 * Which of `names` to delete so only the `keep` newest of ours remain. Files that are not ours
 * (the user's own, a sync app's "(1)" duplicates, the old dated names) are never touched.
 */
export function backupsToPrune(names, keep) {
  const ours = [...new Set((names || []).filter(n => parseBackupName(n)))]
    .sort((a, b) => parseBackupName(a).seq - parseBackupName(b).seq)
  return ours.slice(0, Math.max(0, ours.length - keep))
}
