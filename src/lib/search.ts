// Global search (Stream A). Searches every searchable table for the active
// chronicle (or all chronicles when none is active) and returns lightweight
// results the SearchPalette can navigate to. Pure Dexie reads + in-memory
// matching — the dataset is a single player's archive, so a full scan is
// cheaper than maintaining a search index.
//
// Other streams' data becomes searchable here automatically: add a table to
// SEARCHABLE below when a new entity type lands.
import { db } from '../db/database'

export type SearchResultKind =
  | 'Chronicle'
  | 'Memory'
  | 'Journal entry'
  | 'Person'
  | 'Place'
  | 'Thread'
  | 'Skill'
  | 'Resource'
  | 'Note'
  | 'Recap'

export interface SearchResult {
  kind: SearchResultKind
  id: string
  title: string
  snippet: string
  route: string
}

export interface SearchLimits {
  /** Max results per kind. Defaults to 5 (the quick palette's cap). */
  maxPerKind?: number
  /** Max results overall. Defaults to 30 (the quick palette's cap). */
  maxTotal?: number
}

/** Kind order for grouped display: memories first, chronicles last. */
export const SEARCH_KIND_ORDER: SearchResultKind[] = [
  'Memory',
  'Journal entry',
  'Person',
  'Place',
  'Thread',
  'Skill',
  'Resource',
  'Recap',
  'Note',
  'Chronicle',
]

export interface SearchResultGroup {
  kind: SearchResultKind
  /** Number of results in this group (== results.length). */
  count: number
  results: SearchResult[]
}

/**
 * Group a flat SearchResult[] by kind, in SEARCH_KIND_ORDER, dropping empty
 * kinds. Pure: input order is preserved within each group.
 */
export function groupSearchResults(results: SearchResult[]): SearchResultGroup[] {
  const byKind = new Map<SearchResultKind, SearchResult[]>()
  for (const r of results) {
    const group = byKind.get(r.kind)
    if (group) group.push(r)
    else byKind.set(r.kind, [r])
  }
  return SEARCH_KIND_ORDER.filter((kind) => byKind.has(kind)).map((kind) => {
    const group = byKind.get(kind)!
    return { kind, count: group.length, results: group }
  })
}

const MAX_PER_KIND = 5
const MAX_TOTAL = 30

function matches(haystack: Array<string | undefined>, query: string): boolean {
  return haystack.some((h) => h?.toLowerCase().includes(query))
}

function snippet(text: string | undefined, query: string, max = 90): string {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim()
  if (!clean) return ''
  const idx = clean.toLowerCase().indexOf(query)
  if (idx < 0) return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean
  const start = Math.max(0, idx - 30)
  const piece = clean.slice(start, start + max)
  return `${start > 0 ? '…' : ''}${piece}${start + max < clean.length ? '…' : ''}`
}

export async function searchAll(
  queryRaw: string,
  chronicleId?: string | null,
  limits: SearchLimits = {},
): Promise<SearchResult[]> {
  const query = queryRaw.trim().toLowerCase()
  if (query.length < 2) return []
  const maxPerKind = limits.maxPerKind ?? MAX_PER_KIND
  const maxTotal = limits.maxTotal ?? MAX_TOTAL
  const results: SearchResult[] = []
  const push = (r: SearchResult) => {
    if (results.length < maxTotal) results.push(r)
  }
  const inScope = (rowChronicleId: string) => !chronicleId || rowChronicleId === chronicleId

  const take = <T>(rows: T[], pred: (r: T) => boolean) => rows.filter(pred).slice(0, maxPerKind)

  for (const c of take(await db.chronicles.toArray(), (c) =>
    matches([c.title, c.vampireName, c.concept, c.currentEra, c.currentLocation], query),
  )) {
    if (results.length >= maxTotal) break
    push({ kind: 'Chronicle', id: c.id, title: c.title, snippet: `${c.vampireName} — ${c.currentEra}`, route: '/chronicles' })
  }

  for (const m of take(await db.memories.toArray(), (m) => inScope(m.chronicleId) && matches([m.code, m.title, m.text, m.notes, ...m.tags], query))) {
    push({ kind: 'Memory', id: m.id, title: `${m.code} — ${m.title}`, snippet: snippet(m.text, query), route: `/memories/${m.id}` })
  }
  for (const e of take(await db.journalEntries.toArray(), (e) => inScope(e.chronicleId) && matches([e.title, e.body, e.era, e.location, e.promptText, ...e.tags], query))) {
    push({ kind: 'Journal entry', id: e.id, title: `Entry ${e.number} — ${e.title}`, snippet: snippet(e.body, query), route: `/journal/${e.id}` })
  }
  for (const p of take(await db.people.toArray(), (p) => inScope(p.chronicleId) && matches([p.name, p.description, p.relationship, p.notes, ...(p.tags ?? [])], query))) {
    push({ kind: 'Person', id: p.id, title: p.name, snippet: snippet(p.description ?? p.relationship, query), route: '/people' })
  }
  for (const p of take(await db.places.toArray(), (p) => inScope(p.chronicleId) && matches([p.name, p.description, p.region, p.significance], query))) {
    push({ kind: 'Place', id: p.id, title: p.name, snippet: snippet(p.description ?? p.region, query), route: '/people' })
  }
  for (const t of take(await db.storyThreads.toArray(), (t) => inScope(t.chronicleId) && matches([t.title, t.description, t.resolutionNotes], query))) {
    push({ kind: 'Thread', id: t.id, title: t.title, snippet: snippet(t.description, query), route: '/timeline' })
  }
  for (const s of take(await db.skills.toArray(), (s) => inScope(s.chronicleId) && matches([s.name, s.description, s.value, s.notes], query))) {
    push({ kind: 'Skill', id: s.id, title: s.name, snippet: snippet(s.description ?? s.value, query), route: '/character' })
  }
  for (const r of take(await db.resources.toArray(), (r) => inScope(r.chronicleId) && matches([r.name, r.description, r.quantity, r.notes], query))) {
    push({ kind: 'Resource', id: r.id, title: r.name, snippet: snippet(r.description ?? r.quantity, query), route: '/character' })
  }
  for (const n of take(await db.quickNotes.toArray(), (n) => inScope(n.chronicleId) && matches([n.text], query))) {
    push({ kind: 'Note', id: n.id, title: snippet(n.text, query, 60) || 'Note', snippet: '', route: '/journal' })
  }
  for (const r of take(await db.recaps.toArray(), (r) => inScope(r.chronicleId) && matches([r.title, r.body, r.era], query))) {
    push({ kind: 'Recap', id: r.id, title: r.title, snippet: snippet(r.body, query), route: '/timeline' })
  }
  return results
}
