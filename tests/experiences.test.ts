// @vitest-environment node
// Tests for Slice 1: Experiences + schema v2 -> v3 migration.
import Dexie from 'dexie'
import { beforeEach, describe, expect, it } from 'vitest'
import { APP } from '../src/config/app'
import { DB_NAME, DB_VERSION, db } from '../src/db/database'
import { newId, nowIso } from '../src/db/types'
import {
  addExperience,
  listExperiences,
  MAX_EXPERIENCES_PER_MEMORY,
  strikeExperience,
} from '../src/lib/experiences'

const V2_STORES: Record<string, string> = {
  chronicles: 'id, chronicleId, status, updatedAt',
  skills: 'id, chronicleId, name, updatedAt',
  resources: 'id, chronicleId, name, updatedAt',
  characterStateChanges: 'id, chronicleId, journalEntryId, kind, recordId, createdAt',
  memories: 'id, chronicleId, code, status, updatedAt',
  memoryVersions: 'id, chronicleId, memoryId, version, createdAt',
  journalEntries: 'id, chronicleId, number, pinned, draft, updatedAt',
  journalEntryDrafts: 'id, chronicleId, entryId, updatedAt',
  timelineEvents: 'id, chronicleId, type, sourceId, createdAt',
  people: 'id, chronicleId, name, updatedAt',
  relationships: 'id, chronicleId, personId, createdAt',
  places: 'id, chronicleId, name, updatedAt',
  storyThreads: 'id, chronicleId, status, updatedAt',
  recaps: 'id, chronicleId, createdAt',
  diceRolls: 'id, chronicleId, createdAt',
  promptNotes: 'id, chronicleId, journalEntryId, createdAt',
  quickNotes: 'id, chronicleId, createdAt',
  endings: 'id, chronicleId, createdAt',
  characterSnapshots: 'id, chronicleId, createdAt',
  attachments: 'id, chronicleId, recordType, recordId, createdAt',
  settings: 'id',
}

beforeEach(async () => {
  await db.delete()
})

describe('schema v2 -> v3 migration & experiences', () => {
  it('declares the current schema version in code and config', () => {
    expect(DB_VERSION).toBe(5)
    expect(APP.schemaVersion).toBe(5)
  })

  it('migrates v2 memories to Experience 1 without losing data', async () => {
    const v2 = new Dexie(DB_NAME)
    v2.version(2).stores(V2_STORES)
    await v2.open()
    const now = nowIso()
    const chronicleId = newId()
    const activeMemId = newId()
    const lostMemId = newId()
    await v2.table('memories').bulkPut([
      {
        id: activeMemId,
        chronicleId,
        createdAt: now,
        updatedAt: now,
        code: 'M001',
        title: 'First memory',
        text: 'A lantern on the quay.',
        status: 'Active',
        tags: [],
        personIds: [],
        placeIds: [],
        journalEntryIds: [],
        lastReviewedAt: null,
      },
      {
        id: lostMemId,
        chronicleId,
        createdAt: now,
        updatedAt: now,
        code: 'M002',
        title: 'Forgotten memory',
        text: 'A name carved in stone.',
        status: 'Lost',
        tags: [],
        personIds: [],
        placeIds: [],
        journalEntryIds: [],
        lastReviewedAt: null,
      },
    ])
    await v2.close()

    await db.open()
    const activeExps = await listExperiences(activeMemId)
    expect(activeExps).toHaveLength(1)
    expect(activeExps[0].text).toBe('A lantern on the quay.')
    expect(activeExps[0].order).toBe(1)
    expect(activeExps[0].struck).toBe(false)

    const lostExps = await listExperiences(lostMemId)
    expect(lostExps).toHaveLength(1)
    expect(lostExps[0].text).toBe('A name carved in stone.')
    expect(lostExps[0].struck).toBe(true)
  })

  it('adds up to 3 experiences in order and rejects a 4th', async () => {
    await db.open()
    const now = nowIso()
    const chronicleId = newId()
    const memoryId = newId()
    await db.memories.put({
      id: memoryId,
      chronicleId,
      createdAt: now,
      updatedAt: now,
      code: 'M001',
      title: 'Test memory',
      text: 'Base',
      status: 'Active',
      tags: [],
      personIds: [],
      placeIds: [],
      journalEntryIds: [],
    })

    const e1 = await addExperience(memoryId, { text: 'First' })
    const e2 = await addExperience(memoryId, { text: 'Second', promptRef: 'P12' })
    const e3 = await addExperience(memoryId, { text: 'Third' })
    expect([e1.order, e2.order, e3.order]).toEqual([1, 2, 3])
    expect(e2.promptRef).toBe('P12')

    await expect(addExperience(memoryId, { text: 'Fourth' })).rejects.toThrow(
      `at most ${MAX_EXPERIENCES_PER_MEMORY}`,
    )
    const listed = await listExperiences(memoryId)
    expect(listed.map((e) => e.text)).toEqual(['First', 'Second', 'Third'])
  })

  it('strikes an experience while preserving its text', async () => {
    await db.open()
    const now = nowIso()
    const chronicleId = newId()
    const memoryId = newId()
    await db.memories.put({
      id: memoryId,
      chronicleId,
      createdAt: now,
      updatedAt: now,
      code: 'M001',
      title: 'Test memory',
      text: 'Base',
      status: 'Active',
      tags: [],
      personIds: [],
      placeIds: [],
      journalEntryIds: [],
    })
    const exp = await addExperience(memoryId, { text: 'A promise kept' })
    const struck = await strikeExperience(exp.id, 'Lost in time')
    expect(struck.struck).toBe(true)
    expect(struck.struckReason).toBe('Lost in time')
    expect(struck.text).toBe('A promise kept')

    const reloaded = await db.experiences.get(exp.id)
    expect(reloaded?.struck).toBe(true)
    expect(reloaded?.text).toBe('A promise kept')
  })
})
