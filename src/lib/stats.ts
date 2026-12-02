// Stream D — Quiet writing stats (Feature 7).
//
// Counts only — computed from data that already exists, never stored, and
// never judged. No streaks, no goals, no comparisons, no "you should write
// more": just the record, stated plainly. Word counts strip Markdown
// markup roughly (headings, links, emphasis, code, lists) and then count
// whitespace-separated words; an empty body is 0 words.
import { collectChronicleData, getDb, type ChronicleData, type ChronicleDbLike } from './export'
import type { ID } from '../db/types'

export interface WritingStats {
  /** Words across journal entries (body, choices, consequences, long term). */
  totalWords: number
  entriesCount: number
  /** Journal entries per era, in first-appearance order. */
  entriesPerEra: Record<string, number>
  /** Memories still held as written (Active) or filed away (Archived). */
  memoriesKept: number
  memoriesLost: number
  memoriesAltered: number
  peopleCount: number
  placesCount: number
  threadsCount: number
  /** Era of the lowest-numbered journal entry, or null when there are none. */
  earliestEra: string | null
  /** Era of the highest-numbered journal entry, or null when there are none. */
  latestEra: string | null
}

/**
 * Strip Markdown markup roughly, then count whitespace-separated words.
 * Headings, links (kept as their text), emphasis, code spans and blocks,
 * list markers, blockquotes, rules, and HTML tags are removed; the words
 * themselves are left alone. Empty or markup-only input is 0.
 */
export function countWords(text: string): number {
  if (!text) return 0
  let stripped = text
    // Fenced code blocks first, so their contents never count.
    .replace(/```[\s\S]*?```/g, ' ')
    // Images keep their alt text; links keep their text.
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    // Inline code keeps its contents as plain words.
    .replace(/`([^`]*)`/g, '$1')
    // HTML tags.
    .replace(/<[^>]*>/g, ' ')
    // Heading markers, blockquote markers, list markers, rules.
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^[-*+]\s+/gm, '')
    .replace(/^\d+[.)]\s+/gm, '')
    .replace(/^([-*_]){3,}\s*$/gm, ' ')
    // Emphasis, bold, strikethrough markers.
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/~~(.*?)~~/g, '$1')
  const words = stripped.split(/\s+/).filter((w) => w.length > 0)
  return words.length
}

function entryWords(entry: { body: string; choices?: string; consequences?: string; longTerm?: string }): number {
  return (
    countWords(entry.body) +
    countWords(entry.choices ?? '') +
    countWords(entry.consequences ?? '') +
    countWords(entry.longTerm ?? '')
  )
}

/** Compute the quiet record for one chronicle from its collected data. */
export function computeWritingStats(data: ChronicleData): WritingStats {
  const entriesPerEra: Record<string, number> = {}
  for (const entry of data.journal) {
    entriesPerEra[entry.era] = (entriesPerEra[entry.era] ?? 0) + 1
  }
  const sorted = [...data.journal].sort((a, b) => a.number - b.number)
  return {
    totalWords: data.journal.reduce((sum, entry) => sum + entryWords(entry), 0),
    entriesCount: data.journal.length,
    entriesPerEra,
    memoriesKept: data.memories.filter((m) => m.status === 'Active' || m.status === 'Archived').length,
    memoriesLost: data.memories.filter((m) => m.status === 'Lost').length,
    memoriesAltered: data.memories.filter((m) => m.status === 'Altered').length,
    peopleCount: data.people.length,
    placesCount: data.places.length,
    threadsCount: data.threads.length,
    earliestEra: sorted[0]?.era ?? null,
    latestEra: sorted[sorted.length - 1]?.era ?? null,
  }
}

/** Convenience: load a chronicle and compute its stats in one call. */
export async function computeWritingStatsForChronicle(
  db: ChronicleDbLike,
  chronicleId: ID,
): Promise<WritingStats> {
  const data = await collectChronicleData(db, chronicleId)
  return computeWritingStats(data)
}

/** Convenience over the shared database. */
export async function computeWritingStatsForActiveChronicle(chronicleId: ID): Promise<WritingStats> {
  return computeWritingStatsForChronicle(getDb(), chronicleId)
}

// --- Chronicle statistics (Feature 8) ---------------------------------------
//
// Everything WritingStats counts, plus the rest of the record: skills and
// resources gained and spent, marks, experiences, snapshots, the longest
// thread of mortal life, and the centuries the timeline actually spans.
// Same tone as the writing stats: counts only, no judgment, no streaks.

/**
 * The longest-lived mortal on the record, by the number of DISTINCT era
 * strings attached to them. Eras are free text, so this is an approximation,
 * not a measured lifespan: it counts distinct strings gathered from the
 * person's firstAppearance / lastKnownEra, the eras of the journal entries
 * in their journalEntryIds, and the occurredEra / recordedEra of the
 * memories in their memoryIds. A person with no eras at all counts as 0.
 */
export interface LongestLivedMortal {
  name: string
  eraCount: number
}

export interface ChronicleStats extends WritingStats {
  /**
   * Every memory ever recorded, whatever its status now — Active, Archived,
   * Lost, or Altered. This counts the whole record, not just what is kept.
   */
  memoriesGained: number
  /** Skills ever recorded on the character sheet. */
  skillsGained: number
  /**
   * Skills currently spent: skills whose `used` flag is set. This is the
   * present state of the sheet, not a history.
   */
  skillsSpent: number
  /**
   * Skills ever spent: stateChanges with kind 'skill', field 'used', and
   * newValue 'true'. A skill spent and later un-spent still counts here;
   * a skill whose flag is set but was never recorded as a change does not.
   */
  skillsSpentEver: number
  /** Resources ever recorded on the character sheet. */
  resourcesWon: number
  /**
   * Resources currently lost: resources whose `struck` flag is set. This
   * is the present state of the sheet, not a history.
   */
  resourcesLost: number
  /**
   * Resources ever deleted: stateChanges with kind 'resource' and field
   * 'deleted'. A resource struck out but never deleted does not count
   * here, and vice versa.
   */
  resourcesDeletedEver: number
  /** The person linked to the most distinct eras, or null when there are no people. */
  longestLivedMortal: LongestLivedMortal | null
  /**
   * Distinct centuries spanned by timeline events that carry a numeric
   * sortYear (century = floor(year / 100)). Null when no event has one.
   */
  centuriesCovered: number | null
  /** The earliest and latest sortYear on the timeline, or null when no event has one. */
  yearsSpan: { from: number; to: number } | null
  /** Marks taken — the wounds that should have killed the vampire. */
  marksCount: number
  /** Experiences recorded against memories. */
  experiencesCount: number
  /**
   * Character snapshots taken. Snapshots are not part of ChronicleData, so
   * this is supplied by the caller (the convenience wrappers count the
   * characterSnapshots table); it defaults to 0 for a bare data set.
   */
  snapshotsCount: number
}

function personEraCount(
  person: { firstAppearance?: string; lastKnownEra?: string; journalEntryIds?: string[]; memoryIds?: string[] },
  journalById: Map<ID, { era: string }>,
  memoryById: Map<ID, { occurredEra?: string; recordedEra?: string }>,
): number {
  const eras = new Set<string>()
  const add = (era: string | undefined) => {
    const trimmed = (era ?? '').trim()
    if (trimmed) eras.add(trimmed)
  }
  add(person.firstAppearance)
  add(person.lastKnownEra)
  for (const entryId of person.journalEntryIds ?? []) {
    add(journalById.get(entryId)?.era)
  }
  for (const memoryId of person.memoryIds ?? []) {
    const memory = memoryById.get(memoryId)
    add(memory?.occurredEra)
    add(memory?.recordedEra)
  }
  return eras.size
}

/**
 * Compute the full chronicle record from its collected data. `snapshotsCount`
 * is a separate argument because snapshots are not part of ChronicleData;
 * pass 0 (the default) when no snapshot count is available.
 */
export function computeChronicleStats(data: ChronicleData, snapshotsCount = 0): ChronicleStats {
  const writing = computeWritingStats(data)
  const journalById = new Map(data.journal.map((entry) => [entry.id, entry]))
  const memoryById = new Map(data.memories.map((memory) => [memory.id, memory]))

  let longestLivedMortal: LongestLivedMortal | null = null
  for (const person of data.people) {
    const candidate = { name: person.name, eraCount: personEraCount(person, journalById, memoryById) }
    if (
      !longestLivedMortal ||
      candidate.eraCount > longestLivedMortal.eraCount ||
      (candidate.eraCount === longestLivedMortal.eraCount && candidate.name < longestLivedMortal.name)
    ) {
      longestLivedMortal = candidate
    }
  }

  const years = data.timeline
    .map((event) => event.sortYear)
    .filter((year): year is number => typeof year === 'number')
  const centuriesCovered = years.length === 0 ? null : new Set(years.map((year) => Math.floor(year / 100))).size
  const yearsSpan =
    years.length === 0 ? null : { from: Math.min(...years), to: Math.max(...years) }

  return {
    ...writing,
    memoriesGained: data.memories.length,
    skillsGained: data.skills.length,
    skillsSpent: data.skills.filter((skill) => skill.used === true).length,
    skillsSpentEver: data.stateChanges.filter(
      (change) => change.kind === 'skill' && change.field === 'used' && change.newValue === 'true',
    ).length,
    resourcesWon: data.resources.length,
    resourcesLost: data.resources.filter((resource) => resource.struck === true).length,
    resourcesDeletedEver: data.stateChanges.filter(
      (change) => change.kind === 'resource' && change.field === 'deleted',
    ).length,
    longestLivedMortal,
    centuriesCovered,
    yearsSpan,
    marksCount: data.marks.length,
    experiencesCount: data.experiences.length,
    snapshotsCount,
  }
}

/** Count character snapshots for one chronicle (snapshots live outside ChronicleData). */
async function countSnapshots(db: ChronicleDbLike, chronicleId: ID): Promise<number> {
  const rows = await db.table<{ chronicleId: ID }>('characterSnapshots').toArray()
  return rows.filter((row) => row.chronicleId === chronicleId).length
}

/** Convenience: load a chronicle and compute its full stats in one call. */
export async function computeChronicleStatsForChronicle(
  db: ChronicleDbLike,
  chronicleId: ID,
): Promise<ChronicleStats> {
  const [data, snapshotsCount] = await Promise.all([
    collectChronicleData(db, chronicleId),
    countSnapshots(db, chronicleId),
  ])
  return computeChronicleStats(data, snapshotsCount)
}

/** Convenience over the shared database. */
export async function computeChronicleStatsForActiveChronicle(chronicleId: ID): Promise<ChronicleStats> {
  return computeChronicleStatsForChronicle(getDb(), chronicleId)
}
