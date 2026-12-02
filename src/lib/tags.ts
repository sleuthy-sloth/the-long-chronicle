// Tags (Feature 5): normalization + cross-record aggregation.
//
// Tags live on memories, journal entries, and people. A tag is a short
// lowercase label, stored without a leading '#'. All matching is done on
// the normalized form, so "Rain", "rain" and "#rain" are the same tag.
//
// People rows written before schema v5 may not have a `tags` field at all,
// so every read here treats a missing field as an empty list.
import { db } from '../db/database'
import type { JournalEntry, Memory, Person } from '../db/types'

export const MAX_TAG_LENGTH = 50

/**
 * Normalize one raw tag: trim, strip a leading '#', lowercase, collapse
 * internal whitespace to single spaces, cap at 50 characters.
 * Returns null for input that leaves nothing behind.
 */
export function normalizeTag(raw: string): string | null {
  const cleaned = raw
    .trim()
    .replace(/^#+/, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) return null
  return cleaned.slice(0, MAX_TAG_LENGTH)
}

/** Split comma/space-separated input into normalized, deduplicated tags. */
export function parseTagInput(text: string): string[] {
  const out: string[] = []
  for (const piece of text.split(/[,\s]+/)) {
    const tag = normalizeTag(piece)
    if (tag && !out.includes(tag)) out.push(tag)
  }
  return out
}

/** Normalized tags on one row, deduplicated (a tag counts once per record). */
function rowTags(row: { tags?: string[] } | undefined | null): string[] {
  const seen = new Set<string>()
  for (const raw of row?.tags ?? []) {
    const tag = normalizeTag(raw)
    if (tag) seen.add(tag)
  }
  return [...seen]
}

/** Tags on a person row — tolerant of pre-v5 rows that have no `tags` field. */
function personTags(person: Person): string[] {
  return rowTags(person as Person & { tags?: string[] })
}

export interface TagCount {
  tag: string
  count: number
}

/**
 * Every tag used in one chronicle, with the number of records carrying it.
 * Counts are per record: a tag listed twice on one record counts once.
 * Sorted by count descending, then alphabetically.
 */
export async function listAllTags(chronicleId: string): Promise<TagCount[]> {
  const [memories, entries, people] = await Promise.all([
    db.memories.where('chronicleId').equals(chronicleId).toArray(),
    db.journalEntries.where('chronicleId').equals(chronicleId).toArray(),
    db.people.where('chronicleId').equals(chronicleId).toArray(),
  ])
  const counts = new Map<string, number>()
  const add = (tags: string[]) => {
    for (const tag of tags) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  }
  for (const m of memories) add(rowTags(m))
  for (const e of entries) add(rowTags(e))
  for (const p of people) add(personTags(p))
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
}

export interface RecordsWithTag {
  memories: Memory[]
  entries: JournalEntry[]
  people: Person[]
}

/** All records in one chronicle carrying a tag (case-insensitive match). */
export async function recordsWithTag(chronicleId: string, tagRaw: string): Promise<RecordsWithTag> {
  const empty: RecordsWithTag = { memories: [], entries: [], people: [] }
  const tag = normalizeTag(tagRaw)
  if (!tag) return empty
  const [memories, entries, people] = await Promise.all([
    db.memories.where('chronicleId').equals(chronicleId).toArray(),
    db.journalEntries.where('chronicleId').equals(chronicleId).toArray(),
    db.people.where('chronicleId').equals(chronicleId).toArray(),
  ])
  return {
    memories: memories.filter((m) => rowTags(m).includes(tag)),
    entries: entries.filter((e) => rowTags(e).includes(tag)),
    people: people.filter((p) => personTags(p).includes(tag)),
  }
}
