// @vitest-environment node
// Feature 5: tags — normalization, input parsing, cross-record aggregation.
import { beforeEach, describe, expect, it } from 'vitest'
import { resetDb } from '../src/db/database'
import { db } from '../src/lib/localDb'
import { newId, nowIso } from '../src/db/types'
import type { JournalEntry, Memory, Person } from '../src/db/types'
import { listAllTags, normalizeTag, parseTagInput, recordsWithTag } from '../src/lib/tags'

const CHRONICLE = 'chronicle-tags'
const OTHER = 'chronicle-other'

beforeEach(async () => {
  await resetDb()
})

async function putMemory(code: string, title: string, tags: string[], chronicleId = CHRONICLE): Promise<Memory> {
  const now = nowIso()
  const row: Memory = {
    id: newId(), chronicleId, createdAt: now, updatedAt: now,
    code, title, text: `Sample memory text for ${title}.`, status: 'Active',
    tags, personIds: [], placeIds: [], journalEntryIds: [],
  }
  await db.memories.put(row)
  return row
}

async function putEntry(number: number, title: string, tags: string[], chronicleId = CHRONICLE): Promise<JournalEntry> {
  const now = nowIso()
  const row: JournalEntry = {
    id: newId(), chronicleId, createdAt: now, updatedAt: now,
    number, title, era: 'early 15th century',
    body: `Sample journal body for ${title}.`,
    memoryIds: [], personIds: [], placeIds: [], threadIds: [], tags,
  }
  await db.journalEntries.put(row)
  return row
}

// Person rows are always written WITH a tags field, so these tests pass
// whether or not the v5 Person.tags schema work has landed yet. The cast
// is needed only because the Person type gains `tags` in that same work.
async function putPerson(name: string, tags: string[], chronicleId = CHRONICLE): Promise<Person> {
  const now = nowIso()
  const row = {
    id: newId(), chronicleId, createdAt: now, updatedAt: now,
    name, status: 'Alive', memoryIds: [], journalEntryIds: [], tags,
  }
  await db.people.put(row as unknown as Person)
  return row as unknown as Person
}

async function seedTagged() {
  const m1 = await putMemory('M001', 'Rain on the quay', ['Rain', 'rain', 'river'])
  const m2 = await putMemory('M002', 'The miller’s ledger', ['rain', 'mill'])
  const e1 = await putEntry(1, 'First night at the harbor', ['rain', 'harbor'])
  const e2 = await putEntry(2, 'A quiet winter at the mill', ['mill'])
  const p1 = await putPerson('Bram the ferryman', ['Rain', 'harbor'])
  const p2 = await putPerson('Old Marta', ['mill'])
  // Another chronicle's records must never leak into this one's tags.
  await putMemory('M001', 'Rain elsewhere', ['rain'], OTHER)
  await putPerson('A stranger', ['rain'], OTHER)
  return { m1, m2, e1, e2, p1, p2 }
}

describe('normalizeTag', () => {
  it('lowercases and trims', () => {
    expect(normalizeTag('Rain')).toBe('rain')
    expect(normalizeTag('  Harbor  ')).toBe('harbor')
  })

  it('collapses internal whitespace', () => {
    expect(normalizeTag('harbor   town')).toBe('harbor town')
    expect(normalizeTag('river\tbend')).toBe('river bend')
  })

  it('strips a leading #', () => {
    expect(normalizeTag('#Rain')).toBe('rain')
    expect(normalizeTag('#  mill')).toBe('mill')
  })

  it('rejects empty input', () => {
    expect(normalizeTag('')).toBeNull()
    expect(normalizeTag('   ')).toBeNull()
    expect(normalizeTag('###')).toBeNull()
    expect(normalizeTag('#  ')).toBeNull()
  })

  it('caps length at 50 characters', () => {
    const long = normalizeTag('a'.repeat(60))
    expect(long).toBe('a'.repeat(50))
    expect(normalizeTag('b'.repeat(50))).toBe('b'.repeat(50))
  })
})

describe('parseTagInput', () => {
  it('splits on commas and spaces', () => {
    expect(parseTagInput('rain, river mill')).toEqual(['rain', 'river', 'mill'])
    expect(parseTagInput('harbor')).toEqual(['harbor'])
  })

  it('normalizes and deduplicates', () => {
    expect(parseTagInput('rain, Rain, #rain')).toEqual(['rain'])
    expect(parseTagInput('  Mill , mill  ')).toEqual(['mill'])
  })

  it('ignores empties', () => {
    expect(parseTagInput('')).toEqual([])
    expect(parseTagInput(' , , ')).toEqual([])
    expect(parseTagInput('a,, b')).toEqual(['a', 'b'])
  })
})

describe('listAllTags', () => {
  it('aggregates across memories, entries, and people', async () => {
    await seedTagged()
    const tags = await listAllTags(CHRONICLE)
    expect(tags).toEqual([
      { tag: 'rain', count: 4 },
      { tag: 'mill', count: 3 },
      { tag: 'harbor', count: 2 },
      { tag: 'river', count: 1 },
    ])
  })

  it('counts a tag once per record even when duplicated on it', async () => {
    await putMemory('M001', 'Rain on the quay', ['Rain', 'rain', 'RAIN'])
    const tags = await listAllTags(CHRONICLE)
    expect(tags).toEqual([{ tag: 'rain', count: 1 }])
  })

  it('sorts ties alphabetically and scopes to one chronicle', async () => {
    await putMemory('M001', 'Zebra crossing', ['zebra'])
    await putMemory('M002', 'Apple orchard', ['apple'])
    await putMemory('M003', 'Middle road', ['middle'])
    await putMemory('M001', 'Rain elsewhere', ['rain'], OTHER)
    expect(await listAllTags(CHRONICLE)).toEqual([
      { tag: 'apple', count: 1 },
      { tag: 'middle', count: 1 },
      { tag: 'zebra', count: 1 },
    ])
    // The other chronicle's rows are separate.
    expect(await listAllTags(OTHER)).toEqual([{ tag: 'rain', count: 1 }])
  })

  it('returns an empty list when nothing is tagged', async () => {
    await putMemory('M001', 'Untagged', [])
    expect(await listAllTags(CHRONICLE)).toEqual([])
  })
})

describe('recordsWithTag', () => {
  it('returns the right grouped rows', async () => {
    const { m1, m2, e1, p1 } = await seedTagged()
    const found = await recordsWithTag(CHRONICLE, 'rain')
    expect(found.memories.map((m) => m.id).sort()).toEqual([m1.id, m2.id].sort())
    expect(found.entries.map((e) => e.id)).toEqual([e1.id])
    expect(found.people.map((p) => p.id)).toEqual([p1.id])
  })

  it('matches case-insensitively and strips #', async () => {
    const { p2 } = await seedTagged()
    const found = await recordsWithTag(CHRONICLE, '#MILL')
    expect(found.people.map((p) => p.id)).toEqual([p2.id])
    expect(found.memories).toHaveLength(1)
    expect(found.entries).toHaveLength(1)
  })

  it('returns empty groups for an unknown or blank tag', async () => {
    await seedTagged()
    expect(await recordsWithTag(CHRONICLE, 'no-such-tag')).toEqual({ memories: [], entries: [], people: [] })
    expect(await recordsWithTag(CHRONICLE, '   ')).toEqual({ memories: [], entries: [], people: [] })
  })

  it('scopes to one chronicle', async () => {
    await seedTagged()
    const found = await recordsWithTag(OTHER, 'rain')
    expect(found.memories).toHaveLength(1)
    expect(found.people).toHaveLength(1)
    expect(found.entries).toHaveLength(0)
  })
})
