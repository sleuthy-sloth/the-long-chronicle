// @vitest-environment node
// Stream D tests: global search (Stream A's src/lib/search.ts) — verifying
// the search Stream D's spec depends on, without duplicating its code.
import { beforeEach, describe, expect, it } from 'vitest'
import { resetDb } from '../src/db/database'
import { db } from '../src/lib/localDb'
import { groupSearchResults, searchAll, type SearchResult } from '../src/lib/search'
import { newId, nowIso, type Person } from '../src/db/types'
import { seedTestChronicle } from './seed-chronicle'

beforeEach(async () => {
  await resetDb()
})

describe('global search (Stream A searchAll)', () => {
  it('finds a journal entry and a memory by a shared word, with excerpts', async () => {
    await seedTestChronicle()
    const results = await searchAll('rain')
    const kinds = results.map((r) => r.kind)
    expect(kinds).toContain('Memory')
    expect(kinds).toContain('Journal entry')
    const memory = results.find((r) => r.kind === 'Memory')!
    expect(memory.title).toContain('Rain on stone')
    expect(memory.snippet.toLowerCase()).toContain('rain')
    const entry = results.find((r) => r.kind === 'Journal entry')!
    expect(entry.title).toContain('First night in Dunmere')
    expect(entry.snippet.toLowerCase()).toContain('rain')
  })

  it('finds people, places and threads by name', async () => {
    await seedTestChronicle()
    const results = await searchAll('miller')
    expect(results.map((r) => r.kind)).toContain('Person')
    expect(results.map((r) => r.kind)).toContain('Thread')
    expect(results.find((r) => r.kind === 'Person')?.title).toBe('Anselm the miller')
    const places = await searchAll('river bend')
    expect(places.map((r) => r.kind)).toContain('Place')
  })

  it('finds recaps and returns routes for navigation', async () => {
    await seedTestChronicle()
    const results = await searchAll('Dunmere years')
    expect(results.map((r) => r.kind)).toContain('Recap')
    for (const r of results) expect(r.route).toMatch(/^\//)
  })

  it('returns nothing for a one-character query or no match', async () => {
    await seedTestChronicle()
    expect(await searchAll('a')).toEqual([])
    expect(await searchAll('   ')).toEqual([])
    expect(await searchAll('zzqq-no-such-word')).toEqual([])
  })

  it('scopes to one chronicle when an id is given', async () => {
    const first = await seedTestChronicle()
    const second = await seedTestChronicle()
    const scoped = await searchAll('rain', second.chronicle.id)
    expect(scoped.length).toBeGreaterThan(0)
    // Nothing in the results may belong to the first chronicle's records:
    // every returned journal/memory id must resolve inside the second one.
    const other = await searchAll('rain', first.chronicle.id)
    expect(other.length).toBeGreaterThan(0)
    const scopedIds = new Set(scoped.map((r) => r.id))
    const otherIds = new Set(other.map((r) => r.id))
    for (const id of scopedIds) expect(otherIds.has(id)).toBe(false)
  })
})

describe('searchAll custom limits (full search page)', () => {
  /** Seed eight memories that all match the invented word 'lantern'. */
  async function seedLanternMemories(chronicleId: string): Promise<void> {
    const now = nowIso()
    for (let i = 1; i <= 8; i++) {
      await db.memories.put({
        id: newId(), chronicleId, createdAt: now, updatedAt: now,
        code: `M-L${i}`, title: `Lantern ${i}`,
        text: `Sample memory: a lantern left burning on the harbour wall, number ${i}.`,
        status: 'Active', tags: ['lantern'], personIds: [], placeIds: [], journalEntryIds: [],
      })
    }
  }

  it('keeps the palette defaults (5 per kind) when no limits are given', async () => {
    const seeded = await seedTestChronicle()
    await seedLanternMemories(seeded.chronicle.id)
    const results = await searchAll('lantern')
    expect(results.filter((r) => r.kind === 'Memory').length).toBe(5)
    // An explicit empty limits object behaves the same as the defaults.
    const same = await searchAll('lantern', undefined, {})
    expect(same.filter((r) => r.kind === 'Memory').length).toBe(5)
  })

  it('honours higher maxPerKind for the full search page', async () => {
    const seeded = await seedTestChronicle()
    await seedLanternMemories(seeded.chronicle.id)
    const results = await searchAll('lantern', seeded.chronicle.id, { maxPerKind: 20, maxTotal: 200 })
    expect(results.filter((r) => r.kind === 'Memory').length).toBe(8)
    expect(results.length).toBe(8)
  })

  it('honours a low maxTotal cap', async () => {
    const seeded = await seedTestChronicle()
    await seedLanternMemories(seeded.chronicle.id)
    const results = await searchAll('lantern', seeded.chronicle.id, { maxPerKind: 20, maxTotal: 3 })
    expect(results.length).toBe(3)
  })
})

describe('groupSearchResults', () => {
  const makeResult = (kind: SearchResult['kind'], id: string): SearchResult => ({
    kind, id, title: `${kind} ${id}`, snippet: 'sample snippet', route: '/memories',
  })

  it('groups by kind in fixed order with counts, dropping empty kinds', () => {
    // Input deliberately shuffled: Chronicle first, Memory last.
    const flat = [
      makeResult('Chronicle', 'c1'),
      makeResult('Note', 'n1'),
      makeResult('Person', 'p1'),
      makeResult('Memory', 'm1'),
      makeResult('Memory', 'm2'),
      makeResult('Journal entry', 'j1'),
      makeResult('Person', 'p2'),
      makeResult('Recap', 'r1'),
    ]
    const groups = groupSearchResults(flat)
    expect(groups.map((g) => g.kind)).toEqual([
      'Memory', 'Journal entry', 'Person', 'Recap', 'Note', 'Chronicle',
    ])
    expect(groups.map((g) => g.count)).toEqual([2, 1, 2, 1, 1, 1])
    expect(groups[0].results.map((r) => r.id)).toEqual(['m1', 'm2'])
    expect(groups[2].results.map((r) => r.id)).toEqual(['p1', 'p2'])
    for (const g of groups) expect(g.count).toBe(g.results.length)
  })

  it('returns [] for no results and a single group for one kind', () => {
    expect(groupSearchResults([])).toEqual([])
    const groups = groupSearchResults([makeResult('Place', 'pl1'), makeResult('Place', 'pl2')])
    expect(groups).toHaveLength(1)
    expect(groups[0]).toEqual({ kind: 'Place', count: 2, results: [makeResult('Place', 'pl1'), makeResult('Place', 'pl2')] })
  })
})

describe('people search matches tags', () => {
  it('finds a person by a tag alone, case-insensitively', async () => {
    const seeded = await seedTestChronicle()
    const now = nowIso()
    // `tags` on Person is a schema-v5 addition landing in the same round:
    // cast so this test constructs the row with tags regardless of whether
    // the type change has landed yet. Dexie stores the field either way.
    await db.people.put({
      id: newId(), chronicleId: seeded.chronicle.id, createdAt: now, updatedAt: now,
      name: 'Bram Holloway', description: 'Sample person: a quiet ferryman who minds the crossing.',
      status: 'Alive', relationship: 'Ferryman',
      memoryIds: [], journalEntryIds: [],
      tags: ['starwharf'],
    } as unknown as Person)
    const results = await searchAll('starwharf')
    const person = results.find((r) => r.kind === 'Person' && r.title === 'Bram Holloway')
    expect(person).toBeDefined()
    const upper = await searchAll('STARWHARF')
    expect(upper.some((r) => r.kind === 'Person' && r.title === 'Bram Holloway')).toBe(true)
    // The tag is the only match: the name/description contain no such word.
    const unrelated = await searchAll('starwharf', seeded.chronicle.id)
    expect(unrelated.every((r) => r.kind === 'Person')).toBe(true)
  })
})

describe('empty and short queries', () => {
  it('returns [] for empty, blank, and one-character queries', async () => {
    await seedTestChronicle()
    expect(await searchAll('')).toEqual([])
    expect(await searchAll('   ')).toEqual([])
    expect(await searchAll('x')).toEqual([])
    expect(await searchAll('x', undefined, { maxPerKind: 20, maxTotal: 200 })).toEqual([])
  })
})
