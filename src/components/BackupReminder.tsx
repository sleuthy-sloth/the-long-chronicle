// BackupReminder — a gentle, dismissible banner on the dashboard, never
// a blocking modal, in keeping with the app's quiet ethos. Shows only
// when the active chronicle has content and its last backup is missing
// or at least 30 days old (see src/lib/backupReminder.ts), and stays
// snoozed for 7 days after "Remind me later".
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../db/database'
import { useAppStore } from '../state/store'
import { daysSinceLastExport } from '../lib/export'
import {
  dismissUntil,
  readDismissedUntil,
  shouldShowBackupReminder,
  writeDismissedUntil,
} from '../lib/backupReminder'

export interface BackupReminderProps {
  /** Override for the active chronicle id (defaults to the store's). */
  chronicleId?: string | null
  /** Override for the last-backup timestamp (defaults to the store's fallback). */
  lastExportAt?: string | null
  /**
   * Whether the chronicle has at least one journal entry or memory.
   * When omitted, the counts are read from Dexie (cheap count queries).
   * The dashboard passes its already-loaded counts when it has them.
   */
  hasContent?: boolean
}

export default function BackupReminder({ chronicleId: chronicleIdProp, lastExportAt: lastExportAtProp, hasContent: hasContentProp }: BackupReminderProps) {
  const activeChronicle = useAppStore((s) => s.activeChronicle)
  const settingsLastExport = useAppStore((s) => s.settings.lastExportAt)
  const [dismissedUntilIso, setDismissedUntilIso] = useState<string | null>(() => readDismissedUntil())
  const [queriedHasContent, setQueriedHasContent] = useState<boolean | null>(null)

  const chronicleId = chronicleIdProp ?? activeChronicle?.id ?? null
  const lastExportAt = lastExportAtProp !== undefined ? lastExportAtProp : (activeChronicle?.lastExportAt ?? settingsLastExport ?? null)

  // Only query Dexie when the caller did not already tell us whether
  // there is content worth backing up.
  useEffect(() => {
    if (hasContentProp !== undefined || !chronicleId) {
      setQueriedHasContent(null)
      return
    }
    let cancelled = false
    void Promise.all([
      db.journalEntries.where('chronicleId').equals(chronicleId).count(),
      db.memories.where('chronicleId').equals(chronicleId).count(),
    ]).then(([entries, memories]) => {
      if (!cancelled) setQueriedHasContent(entries + memories > 0)
    }).catch(() => {
      if (!cancelled) setQueriedHasContent(false)
    })
    return () => {
      cancelled = true
    }
  }, [chronicleId, hasContentProp])

  if (!chronicleId) return null

  const hasContent = hasContentProp ?? queriedHasContent
  // Content still loading: say nothing rather than flashing a banner
  // that might immediately disappear.
  if (hasContent === null || hasContent === undefined) return null

  const show = shouldShowBackupReminder({
    lastExportAt,
    dismissedUntilIso,
    hasContent,
    nowMs: Date.now(),
  })
  if (!show) return null

  const daysSince = daysSinceLastExport(lastExportAt)
  const message =
    daysSince === null
      ? "You haven't backed up this chronicle yet — your chronicle lives only in this browser."
      : `It's been ${daysSince} ${daysSince === 1 ? 'day' : 'days'} since your last backup — your chronicle lives only in this browser.`

  const handleDismiss = () => {
    const until = dismissUntil(Date.now())
    writeDismissedUntil(until)
    setDismissedUntilIso(until)
  }

  return (
    <div role="status" className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gold/50 bg-gold/10 p-4">
      <p className="text-sm text-ink dark:text-parchment">{message}</p>
      <div className="flex flex-wrap gap-2">
        <Link
          to="/settings"
          className="rounded bg-oxblood px-3 py-2 text-sm font-semibold text-white"
        >
          Back up now
        </Link>
        <button
          type="button"
          onClick={handleDismiss}
          className="rounded border border-ink/30 px-3 py-2 text-sm dark:border-parchment/30"
        >
          Remind me later
        </button>
      </div>
    </div>
  )
}
