// Backup reminder — pure logic for the quiet "back up your chronicle"
// nudge on the dashboard. No Dexie, no DOM here: callers pass in
// lastExportAt / hasContent and the current time, so this stays
// node-testable. The 30-day threshold matches the "stale backup" line
// already used in DataTools; the snooze is 7 days by default.
import { daysSinceLastExport } from './export'

/** Days without a backup before the reminder appears. */
export const BACKUP_REMINDER_DAYS = 30

/** Default snooze length, in days, for "Remind me later". */
export const BACKUP_REMINDER_SNOOZE_DAYS = 7

/** localStorage key holding the ISO timestamp until which the reminder is snoozed. */
export const BACKUP_REMINDER_DISMISS_KEY = 'lc:backup-reminder-dismissed-until'

export interface BackupReminderInput {
  /** ISO timestamp of the last backup, or null when there has never been one. */
  lastExportAt: string | null | undefined
  /** ISO timestamp until which the reminder is snoozed, or null when never dismissed. */
  dismissedUntilIso?: string | null
  /** True when the chronicle has at least one journal entry or memory. */
  hasContent: boolean
  /** Current time in ms since epoch; defaults to Date.now(). */
  nowMs?: number
}

/**
 * Should the backup reminder show right now?
 *
 * Shows only when the chronicle actually has something worth losing
 * (at least one journal entry or memory) AND the last backup is missing
 * or at least 30 days old AND the reminder is not currently snoozed.
 * A brand-new empty chronicle never gets nagged.
 */
export function shouldShowBackupReminder({
  lastExportAt,
  dismissedUntilIso,
  hasContent,
  nowMs = Date.now(),
}: BackupReminderInput): boolean {
  if (!hasContent) return false

  if (dismissedUntilIso) {
    const dismissedUntil = Date.parse(dismissedUntilIso)
    if (!Number.isNaN(dismissedUntil) && nowMs < dismissedUntil) return false
  }

  const daysSince = daysSinceLastExport(lastExportAt, nowMs)
  // null means never exported — that is the most urgent case, not a pass.
  if (daysSince === null) return true
  return daysSince >= BACKUP_REMINDER_DAYS
}

/** ISO timestamp `days` (default 7) from `nowMs` — the snooze target. */
export function dismissUntil(nowMs: number, days: number = BACKUP_REMINDER_SNOOZE_DAYS): string {
  return new Date(nowMs + days * 86_400_000).toISOString()
}

/**
 * Read the stored snooze-until timestamp, or null when there is none.
 * Guards for localStorage being unavailable (e.g. private mode) by
 * returning null instead of throwing.
 */
export function readDismissedUntil(): string | null {
  try {
    if (typeof localStorage === 'undefined') return null
    return localStorage.getItem(BACKUP_REMINDER_DISMISS_KEY)
  } catch {
    return null
  }
}

/**
 * Store a snooze-until timestamp. Guards for localStorage being
 * unavailable (e.g. private mode) by silently doing nothing.
 */
export function writeDismissedUntil(iso: string): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(BACKUP_REMINDER_DISMISS_KEY, iso)
  } catch {
    // Private mode / storage unavailable: the reminder just shows again
    // next visit instead of crashing. Nothing else to do.
  }
}
