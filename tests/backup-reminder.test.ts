// @vitest-environment node
// Feature 7 — Backup reminder: pure logic only. The localStorage helpers
// are deliberately untested here (no localStorage in the node env); they
// guard for its absence and no-op / return null.
import { beforeEach, describe, expect, it } from 'vitest'
import { resetDb } from '../src/db/database'
import { dismissUntil, shouldShowBackupReminder } from '../src/lib/backupReminder'

const DAY_MS = 86_400_000
const NOW = Date.parse('2026-12-02T12:00:00.000Z')

const daysAgoIso = (days: number) => new Date(NOW - days * DAY_MS).toISOString()

beforeEach(async () => {
  await resetDb()
})

describe('shouldShowBackupReminder', () => {
  it('shows when never exported and the chronicle has content', () => {
    expect(shouldShowBackupReminder({ lastExportAt: null, hasContent: true, nowMs: NOW })).toBe(true)
    expect(shouldShowBackupReminder({ lastExportAt: undefined, hasContent: true, nowMs: NOW })).toBe(true)
  })

  it('hides when exported 29 days ago', () => {
    expect(
      shouldShowBackupReminder({ lastExportAt: daysAgoIso(29), hasContent: true, nowMs: NOW }),
    ).toBe(false)
  })

  it('hides when exported today or recently', () => {
    expect(
      shouldShowBackupReminder({ lastExportAt: daysAgoIso(0), hasContent: true, nowMs: NOW }),
    ).toBe(false)
    expect(
      shouldShowBackupReminder({ lastExportAt: daysAgoIso(1), hasContent: true, nowMs: NOW }),
    ).toBe(false)
  })

  it('shows when exported exactly 30 days ago', () => {
    expect(
      shouldShowBackupReminder({ lastExportAt: daysAgoIso(30), hasContent: true, nowMs: NOW }),
    ).toBe(true)
  })

  it('shows when exported 90 days ago', () => {
    expect(
      shouldShowBackupReminder({ lastExportAt: daysAgoIso(90), hasContent: true, nowMs: NOW }),
    ).toBe(true)
  })

  it('hides while dismissed (dismissed-until is in the future)', () => {
    expect(
      shouldShowBackupReminder({
        lastExportAt: null,
        dismissedUntilIso: new Date(NOW + 3 * DAY_MS).toISOString(),
        hasContent: true,
        nowMs: NOW,
      }),
    ).toBe(false)
  })

  it('shows again once the dismiss has expired', () => {
    expect(
      shouldShowBackupReminder({
        lastExportAt: null,
        dismissedUntilIso: new Date(NOW - DAY_MS).toISOString(),
        hasContent: true,
        nowMs: NOW,
      }),
    ).toBe(true)
  })

  it('stays hidden after the dismiss expires when the backup is still fresh', () => {
    expect(
      shouldShowBackupReminder({
        lastExportAt: daysAgoIso(10),
        dismissedUntilIso: new Date(NOW - DAY_MS).toISOString(),
        hasContent: true,
        nowMs: NOW,
      }),
    ).toBe(false)
  })

  it('never shows when there is no content, even when never exported', () => {
    expect(shouldShowBackupReminder({ lastExportAt: null, hasContent: false, nowMs: NOW })).toBe(false)
    expect(
      shouldShowBackupReminder({ lastExportAt: daysAgoIso(90), hasContent: false, nowMs: NOW }),
    ).toBe(false)
  })

  it('hides for null lastExportAt with no content', () => {
    expect(
      shouldShowBackupReminder({ lastExportAt: null, dismissedUntilIso: null, hasContent: false, nowMs: NOW }),
    ).toBe(false)
  })
})

describe('dismissUntil', () => {
  it('returns an ISO string about 7 days out by default', () => {
    const iso = dismissUntil(NOW)
    expect(typeof iso).toBe('string')
    const parsed = Date.parse(iso)
    expect(Number.isNaN(parsed)).toBe(false)
    expect(parsed - NOW).toBe(7 * DAY_MS)
  })

  it('honours a custom snooze length', () => {
    expect(Date.parse(dismissUntil(NOW, 14)) - NOW).toBe(14 * DAY_MS)
    expect(Date.parse(dismissUntil(NOW, 1)) - NOW).toBe(DAY_MS)
  })
})
