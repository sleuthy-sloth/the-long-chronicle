// @vitest-environment node
// Stream D tests: chronicle statistics (Feature 8) — "the centuries in numbers".
// All sample text below is original/invented, never rulebook text.
import { beforeEach, describe, expect, it } from 'vitest'
import { resetDb } from '../src/db/database'
import { db } from '../src/lib/localDb'
import { collectChronicleData, getDb } from '../src/lib/export'
import {
  computeChronicleStats,
  computeChronicleStatsForActiveChronicle,
  computeChronicleStatsForChronicle,
} from '../src/lib/stats'
import { seedTestChronicle } from './seed-chronicle'
import { newId, nowIso } from '../src/db/types'

beforeEach(async () => {
  await resetDb()
})

describe('computeChronicleStats', () => {
  it('counts every new field on a seeded chronicle with added rows', async () => {
    const seed = await seedTestChronicle()
    const cid = seed.chronicle.id
    const now = nowIso()

    await db.skills.put({
      id: newId(), chronicleId: cid, createdAt: now, updatedAt: now,
      name: 'Ropework', description: 'Sample skill: tying knots that hold.',
      used: true, usedAt: now,
    })
    await db.characterStateChanges.put({
      id: newId(), chronicleId: cid, createdAt: now, updatedAt: now,
      kind: 'skill', field: 'used', oldValue: 'false', newValue: 'true',
      note: 'Sample change: the rope trick was spent.',
    })
    // Distractor: a skill marked used and then un-spent does not count as spent ever.
    await db.characterStateChanges.put({
      id: newId(), chronicleId: cid, createdAt: now, updatedAt: now,
      kind: 'skill', field: 'used', oldValue: 'true', newValue: 'false',
      note: 'Sample change: the trick was set aside again.',
    })
    await db.resources.put({
      id: newId(), chronicleId: cid, createdAt: now, updatedAt: now,
      name: 'A cracked lantern', description: 'Sample resource: a lantern with a split pane.',
      struck: true, struckReason: 'Sample reason: dropped on the mill steps.',
    })
    await db.characterStateChanges.put({
      id: newId(), chronicleId: cid, createdAt: now, updatedAt: now,
      kind: 'resource', field: 'deleted', oldValue: 'A spare key', newValue: '',
      note: 'Sample change: the spare key was thrown in the river.',
    })
    await db.marks.put({
      id: newId(), chronicleId: cid, createdAt: now, updatedAt: now,
      name: 'The scar across the palm', description: 'Sample mark: a cut that never quite closed.',
      takenEra: 'late 14th century',
    })
    await db.experiences.put({
      id: newId(), chronicleId: cid, createdAt: now, updatedAt: now,
      memoryId: seed.memoryActiveId, text: 'Sample experience: learning the miller’s rounds.',
      order: 1, struck: false,
    })
    await db.characterSnapshots.put({
      id: newId(), chronicleId: cid, createdAt: now, updatedAt: now,
      era: 'early 15th century', skills: [], resources: [], conditions: [],
      sourceKind: 'manual',
    })
    await db.timelineEvents.put({
      id: newId(), chronicleId: cid, createdAt: now, updatedAt: now,
      title: 'Sample event: the old bridge falls', era: 'around 1348',
      sortYear: 1348, type: 'historical', personIds: [], placeIds: [],
    })
    await db.timelineEvents.put({
      id: newId(), chronicleId: cid, createdAt: now, updatedAt: now,
      title: 'Sample event: the far chapel', era: 'around 1799',
      sortYear: 1799, type: 'historical', personIds: [], placeIds: [],
    })

    const stats = await computeChronicleStatsForChronicle(getDb(), cid)

    // WritingStats fields carry over untouched.
    expect(stats.totalWords).toBe(31)
    expect(stats.entriesCount).toBe(2)
    expect(stats.memoriesKept).toBe(1)
    expect(stats.memoriesLost).toBe(1)
    expect(stats.memoriesAltered).toBe(1)
    expect(stats.peopleCount).toBe(1)
    expect(stats.placesCount).toBe(1)
    expect(stats.threadsCount).toBe(1)
    // Memories gained counts every memory on the record, whatever its status.
    expect(stats.memoriesGained).toBe(3)
    // Skills: seed has 1 unused; the added one is used; only the 'true' change counts as ever spent.
    expect(stats.skillsGained).toBe(2)
    expect(stats.skillsSpent).toBe(1)
    expect(stats.skillsSpentEver).toBe(1)
    // Resources: seed has 1 unstruck; the added one is struck; one deleted change on record.
    expect(stats.resourcesWon).toBe(2)
    expect(stats.resourcesLost).toBe(1)
    expect(stats.resourcesDeletedEver).toBe(1)
    expect(stats.marksCount).toBe(1)
    expect(stats.experiencesCount).toBe(1)
    expect(stats.snapshotsCount).toBe(1)
    // The seed person appears in one distinct era only.
    expect(stats.longestLivedMortal).toEqual({ name: 'Anselm the miller', eraCount: 1 })
    // Sort years 1348, 1410 (seed), 1799 span three centuries.
    expect(stats.centuriesCovered).toBe(3)
    expect(stats.yearsSpan).toEqual({ from: 1348, to: 1799 })
  })

  it('defaults snapshotsCount to 0 when no count is supplied', async () => {
    const seed = await seedTestChronicle()
    const data = await collectChronicleData(getDb(), seed.chronicle.id)
    expect(computeChronicleStats(data).snapshotsCount).toBe(0)
    expect(computeChronicleStats(data, 2).snapshotsCount).toBe(2)
  })

  it('picks the person linked to the most distinct eras', async () => {
    const seed = await seedTestChronicle()
    const cid = seed.chronicle.id
    const now = nowIso()
    await db.people.put({
      id: newId(), chronicleId: cid, createdAt: now, updatedAt: now,
      name: 'Beren the ferryman', description: 'Sample person: the ferryman at the lower crossing.',
      firstAppearance: 'late 14th century', lastKnownEra: 'early 16th century',
      status: 'Alive', tags: [], memoryIds: [seed.memoryActiveId], journalEntryIds: [seed.entryTwoId],
    })
    const data = await collectChronicleData(getDb(), cid)
    const stats = computeChronicleStats(data)
    // Beren: late 14th century (first appearance + memory occurred era),
    // early 16th century (last known), early 15th century (second entry) = 3.
    expect(stats.longestLivedMortal).toEqual({ name: 'Beren the ferryman', eraCount: 3 })
  })

  it('counts a memory recordedEra as a separate era for its people', async () => {
    const seed = await seedTestChronicle()
    const cid = seed.chronicle.id
    const now = nowIso()
    const memoryId = newId()
    await db.memories.put({
      id: memoryId, chronicleId: cid, createdAt: now, updatedAt: now,
      code: 'M-004', title: 'The crossing at dusk', text: 'Sample memory: dusk on the lower crossing.',
      status: 'Active', tags: [], occurredEra: 'late 15th century', recordedEra: 'early 16th century',
      personIds: [], placeIds: [], journalEntryIds: [],
    })
    const personId = newId()
    await db.people.put({
      id: personId, chronicleId: cid, createdAt: now, updatedAt: now,
      name: 'Wren the toll-keeper', description: 'Sample person: keeps the toll at the crossing.',
      status: 'Alive', tags: [], memoryIds: [memoryId], journalEntryIds: [],
    })
    const data = await collectChronicleData(getDb(), cid)
    const stats = computeChronicleStats(data)
    // Wren: late 15th century (occurred) + early 16th century (recorded) = 2,
    // which beats the seed person's 1.
    expect(stats.longestLivedMortal).toEqual({ name: 'Wren the toll-keeper', eraCount: 2 })
  })

  it('breaks longest-lived ties by name, ascending', async () => {
    const seed = await seedTestChronicle()
    const data = await collectChronicleData(getDb(), seed.chronicle.id)
    const base = data.people[0]
    const beren = {
      ...base, id: newId(), name: 'Beren the ferryman',
      firstAppearance: 'era one', lastKnownEra: 'era two', memoryIds: [], journalEntryIds: [],
    }
    const aldous = {
      ...base, id: newId(), name: 'Aldous the clerk',
      firstAppearance: 'era one', lastKnownEra: 'era two', memoryIds: [], journalEntryIds: [],
    }
    const stats = computeChronicleStats({ ...data, people: [beren, aldous] })
    expect(stats.longestLivedMortal).toEqual({ name: 'Aldous the clerk', eraCount: 2 })
  })

  it('counts a person with no eras at all as 0, and returns null with no people', async () => {
    const seed = await seedTestChronicle()
    const data = await collectChronicleData(getDb(), seed.chronicle.id)
    const base = data.people[0]
    const eraLess = {
      ...base, id: newId(), name: 'Nobody remembered',
      firstAppearance: undefined, lastKnownEra: undefined, memoryIds: [], journalEntryIds: [],
    }
    expect(computeChronicleStats({ ...data, people: [eraLess] }).longestLivedMortal).toEqual({
      name: 'Nobody remembered',
      eraCount: 0,
    })
    expect(computeChronicleStats({ ...data, people: [] }).longestLivedMortal).toBeNull()
  })

  it('counts distinct centuries from sortYear and reports the year span', async () => {
    const seed = await seedTestChronicle()
    const data = await collectChronicleData(getDb(), seed.chronicle.id)
    // Seed timeline: one event with sortYear 1410, one without.
    expect(computeChronicleStats(data).centuriesCovered).toBe(1)
    expect(computeChronicleStats(data).yearsSpan).toEqual({ from: 1410, to: 1410 })

    const three = {
      ...data,
      timeline: [
        { ...data.timeline[0], sortYear: 1348 },
        { ...data.timeline[1], sortYear: 1410 },
        { ...data.timeline[0], id: newId(), sortYear: 1799, title: 'Sample event: the far year.' },
      ],
    }
    const stats = computeChronicleStats(three)
    expect(stats.centuriesCovered).toBe(3)
    expect(stats.yearsSpan).toEqual({ from: 1348, to: 1799 })

    const undated = { ...data, timeline: data.timeline.map((e) => ({ ...e, sortYear: null })) }
    expect(computeChronicleStats(undated).centuriesCovered).toBeNull()
    expect(computeChronicleStats(undated).yearsSpan).toBeNull()
  })

  it('counts skills spent and resources lost from flags and from stateChanges', async () => {
    const seed = await seedTestChronicle()
    const cid = seed.chronicle.id
    const now = nowIso()
    await db.skills.put({
      id: newId(), chronicleId: cid, createdAt: now, updatedAt: now,
      name: 'Ropework', description: 'Sample skill: tying knots that hold.', used: true,
    })
    await db.skills.put({
      id: newId(), chronicleId: cid, createdAt: now, updatedAt: now,
      name: 'Hearthcraft', description: 'Sample skill: keeping a small fire alive.',
    })
    // Two 'used' changes set to true: skillsSpentEver counts change rows, not skills.
    for (const note of ['Sample change: the first trick was spent.', 'Sample change: the second trick was spent.']) {
      await db.characterStateChanges.put({
        id: newId(), chronicleId: cid, createdAt: now, updatedAt: now,
        kind: 'skill', field: 'used', oldValue: 'false', newValue: 'true', note,
      })
    }
    await db.resources.put({
      id: newId(), chronicleId: cid, createdAt: now, updatedAt: now,
      name: 'A cracked lantern', description: 'Sample resource: a lantern with a split pane.',
      struck: true,
    })
    await db.characterStateChanges.put({
      id: newId(), chronicleId: cid, createdAt: now, updatedAt: now,
      kind: 'resource', field: 'deleted', oldValue: 'A spare key', newValue: '',
      note: 'Sample change: the spare key was thrown in the river.',
    })
    // Distractor: striking a resource is not the same as deleting it.
    await db.characterStateChanges.put({
      id: newId(), chronicleId: cid, createdAt: now, updatedAt: now,
      kind: 'resource', field: 'struck', oldValue: 'false', newValue: 'true',
      note: 'Sample change: the lantern was struck out.',
    })
    const data = await collectChronicleData(getDb(), cid)
    const stats = computeChronicleStats(data)
    expect(stats.skillsGained).toBe(3)
    expect(stats.skillsSpent).toBe(1)
    expect(stats.skillsSpentEver).toBe(2)
    expect(stats.resourcesWon).toBe(2)
    expect(stats.resourcesLost).toBe(1)
    expect(stats.resourcesDeletedEver).toBe(1)
  })

  it('returns zeros and nulls for an empty chronicle without crashing', async () => {
    const seed = await seedTestChronicle()
    const data = await collectChronicleData(getDb(), seed.chronicle.id)
    const empty = {
      ...data,
      journal: [], memories: [], skills: [], resources: [], stateChanges: [],
      marks: [], experiences: [], timeline: [], people: [], places: [], threads: [],
    }
    const stats = computeChronicleStats(empty)
    expect(stats.totalWords).toBe(0)
    expect(stats.entriesCount).toBe(0)
    expect(stats.memoriesGained).toBe(0)
    expect(stats.memoriesKept).toBe(0)
    expect(stats.memoriesLost).toBe(0)
    expect(stats.memoriesAltered).toBe(0)
    expect(stats.skillsGained).toBe(0)
    expect(stats.skillsSpent).toBe(0)
    expect(stats.skillsSpentEver).toBe(0)
    expect(stats.resourcesWon).toBe(0)
    expect(stats.resourcesLost).toBe(0)
    expect(stats.resourcesDeletedEver).toBe(0)
    expect(stats.marksCount).toBe(0)
    expect(stats.experiencesCount).toBe(0)
    expect(stats.snapshotsCount).toBe(0)
    expect(stats.peopleCount).toBe(0)
    expect(stats.placesCount).toBe(0)
    expect(stats.threadsCount).toBe(0)
    expect(stats.longestLivedMortal).toBeNull()
    expect(stats.centuriesCovered).toBeNull()
    expect(stats.yearsSpan).toBeNull()
    expect(stats.earliestEra).toBeNull()
    expect(stats.latestEra).toBeNull()
  })

  it('computes stats for a bare chronicle through the wrappers without crashing', async () => {
    const now = nowIso()
    const chronicleId = newId()
    await db.chronicles.put({
      id: chronicleId, chronicleId, createdAt: now, updatedAt: now,
      title: 'An empty record', vampireName: 'No one yet',
      startingAge: 30, currentAge: 30,
      startingEra: 'late 14th century', currentEra: 'late 14th century',
      startingLocation: 'Sample town: Dunmere', currentLocation: 'Sample town: Dunmere',
      concept: 'Sample concept: a chronicle with nothing in it yet.',
      status: 'In Progress',
    })
    const stats = await computeChronicleStatsForChronicle(getDb(), chronicleId)
    expect(stats.entriesCount).toBe(0)
    expect(stats.memoriesGained).toBe(0)
    expect(stats.longestLivedMortal).toBeNull()
    expect(stats.centuriesCovered).toBeNull()
    expect(stats.snapshotsCount).toBe(0)

    const viaActive = await computeChronicleStatsForActiveChronicle(chronicleId)
    expect(viaActive.entriesCount).toBe(0)
    expect(viaActive.memoriesGained).toBe(0)
  })
})
