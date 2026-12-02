// @vitest-environment node
// Feature 1 — Character portraits: downscale math, portrait CRUD, monogram,
// export/import round-trip, duplicate remap, and the v4 → v5 migration
// (people rows written without tags get tags: []).
import Dexie from 'dexie'
import { beforeEach, describe, expect, it } from 'vitest'
import { APP } from '../src/config/app'
import { DB_NAME, DB_VERSION, db, duplicateChronicle, resetDb } from '../src/db/database'
import { newId, nowIso } from '../src/db/types'
import {
  downscaleDimensions,
  downscaleImage,
  deletePortrait,
  getPortrait,
  listPortraits,
  monogram,
  setPortrait,
  updatePortraitFocal,
} from '../src/lib/portraits'
import { buildExport, getDb } from '../src/lib/export'
import { applyImport, parseImportFile } from '../src/lib/import'
import { seedTestChronicle } from './seed-chronicle'

/** The exact v4 store list — copied from database.ts version(4). */
const V4_STORES: Record<string, string> = {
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
  experiences: 'id, chronicleId, memoryId, order, createdAt',
  marks: 'id, chronicleId, name, createdAt',
  settings: 'id',
}

beforeEach(async () => {
  await resetDb()
})

/** A small stand-in image: real Blob bytes, never decoded in node. */
function sampleImage(text = 'portrait-bytes: the miller at dusk'): Blob {
  return new Blob([text], { type: 'image/png' })
}

describe('downscaleDimensions', () => {
  it('scales a landscape image to the max on its longest side', () => {
    expect(downscaleDimensions(2000, 1000)).toEqual({ width: 1024, height: 512 })
  })

  it('scales a portrait image to the max on its longest side', () => {
    expect(downscaleDimensions(800, 1600)).toEqual({ width: 512, height: 1024 })
  })

  it('scales a square image to max by max', () => {
    expect(downscaleDimensions(2048, 2048)).toEqual({ width: 1024, height: 1024 })
  })

  it('never upscales an image that already fits', () => {
    expect(downscaleDimensions(400, 300)).toEqual({ width: 400, height: 300 })
    expect(downscaleDimensions(1024, 768)).toEqual({ width: 1024, height: 768 })
  })

  it('honours a custom max', () => {
    expect(downscaleDimensions(2000, 1000, 500)).toEqual({ width: 500, height: 250 })
  })
})

describe('monogram', () => {
  it('takes the first letter of one word', () => {
    expect(monogram('Mireille')).toBe('M')
  })

  it('takes the first letters of the first two words', () => {
    expect(monogram('Anselm the miller')).toBe('AT')
  })

  it('ignores extra whitespace and lowercases nothing', () => {
    expect(monogram('  jean-luc picard  ')).toBe('JP')
  })

  it('returns an empty string for a blank name', () => {
    expect(monogram('   ')).toBe('')
  })
})

describe('downscaleImage in node', () => {
  it('throws a plain-language error where canvas is unavailable', async () => {
    await expect(downscaleImage(sampleImage())).rejects.toThrow(/browser/i)
  })
})

describe('portrait CRUD', () => {
  it('sets, gets, and lists a chronicle portrait with default focal point', async () => {
    const seed = await seedTestChronicle()
    const row = await setPortrait(seed.chronicle.id, 'chronicle', seed.chronicle.id, sampleImage())
    expect(row.subjectType).toBe('chronicle')
    expect(row.focalX).toBe(0.5)
    expect(row.focalY).toBe(0.5)
    expect(row.mimeType).toBe('image/png')

    const found = await getPortrait(seed.chronicle.id, 'chronicle', seed.chronicle.id)
    expect(found?.id).toBe(row.id)
    expect(await found?.data.text()).toBe('portrait-bytes: the miller at dusk')
    expect(await listPortraits(seed.chronicle.id)).toHaveLength(1)
  })

  it('replaces the portrait for a subject instead of adding a second row', async () => {
    const seed = await seedTestChronicle()
    const first = await setPortrait(seed.chronicle.id, 'chronicle', seed.chronicle.id, sampleImage('first portrait'))
    await updatePortraitFocal(first.id, 0.2, 0.8)
    const second = await setPortrait(
      seed.chronicle.id,
      'chronicle',
      seed.chronicle.id,
      new Blob(['second portrait'], { type: 'image/jpeg' }),
    )
    expect(await listPortraits(seed.chronicle.id)).toHaveLength(1)
    // The focal point carries over to the replacement image.
    expect(second.focalX).toBe(0.2)
    expect(second.focalY).toBe(0.8)
    expect(await (await getPortrait(seed.chronicle.id, 'chronicle', seed.chronicle.id))?.data.text()).toBe(
      'second portrait',
    )
  })

  it('deletes a portrait and returns undefined afterwards', async () => {
    const seed = await seedTestChronicle()
    const row = await setPortrait(seed.chronicle.id, 'person', seed.personId, sampleImage())
    await deletePortrait(row.id)
    expect(await getPortrait(seed.chronicle.id, 'person', seed.personId)).toBeUndefined()
    expect(await listPortraits(seed.chronicle.id)).toHaveLength(0)
  })

  it('keeps portraits for different subjects separate', async () => {
    const seed = await seedTestChronicle()
    await setPortrait(seed.chronicle.id, 'chronicle', seed.chronicle.id, sampleImage('main portrait'))
    await setPortrait(seed.chronicle.id, 'person', seed.personId, sampleImage('person portrait'))
    expect(await listPortraits(seed.chronicle.id)).toHaveLength(2)
    expect(
      await (await getPortrait(seed.chronicle.id, 'person', seed.personId))?.data.text(),
    ).toBe('person portrait')
  })

  it('refuses non-image files with a plain-language error', async () => {
    const seed = await seedTestChronicle()
    await expect(
      setPortrait(seed.chronicle.id, 'chronicle', seed.chronicle.id, new Blob(['not an image'], { type: 'text/plain' })),
    ).rejects.toThrow(/image/i)
    expect(await listPortraits(seed.chronicle.id)).toHaveLength(0)
  })

  it('clamps the focal point to the image (0–1)', async () => {
    const seed = await seedTestChronicle()
    const row = await setPortrait(seed.chronicle.id, 'chronicle', seed.chronicle.id, sampleImage())
    const moved = await updatePortraitFocal(row.id, -0.5, 1.6)
    expect(moved.focalX).toBe(0)
    expect(moved.focalY).toBe(1)
  })
})

describe('export → import round-trip', () => {
  it('preserves the portrait bytes and focal point', async () => {
    const seed = await seedTestChronicle()
    const row = await setPortrait(seed.chronicle.id, 'chronicle', seed.chronicle.id, sampleImage())
    await updatePortraitFocal(row.id, 0.25, 0.75)
    await setPortrait(seed.chronicle.id, 'person', seed.personId, sampleImage('person portrait'))

    const backup = await buildExport(getDb(), seed.chronicle.id)
    expect(backup.portraits).toHaveLength(2)
    const json = JSON.stringify(backup)
    await resetDb()

    const parsed = parseImportFile(json)
    const result = await applyImport(getDb(), parsed)
    const main = await getPortrait(result.chronicleId, 'chronicle', result.chronicleId)
    expect(main).toBeTruthy()
    expect(await main?.data.text()).toBe('portrait-bytes: the miller at dusk')
    expect(main?.focalX).toBe(0.25)
    expect(main?.focalY).toBe(0.75)
    const people = await db.people.where('chronicleId').equals(result.chronicleId).toArray()
    expect(people).toHaveLength(1)
    const personPortrait = await getPortrait(result.chronicleId, 'person', people[0].id)
    expect(await personPortrait?.data.text()).toBe('person portrait')
  })
})

describe('duplicateChronicle', () => {
  it('carries portraits with remapped subject ids', async () => {
    const seed = await seedTestChronicle()
    await setPortrait(seed.chronicle.id, 'chronicle', seed.chronicle.id, sampleImage())
    await setPortrait(seed.chronicle.id, 'person', seed.personId, sampleImage('person portrait'))

    const copy = await duplicateChronicle(seed.chronicle.id)
    expect(copy.id).not.toBe(seed.chronicle.id)

    const copied = await listPortraits(copy.id)
    expect(copied).toHaveLength(2)
    const main = copied.find((p) => p.subjectType === 'chronicle')
    expect(main?.subjectId).toBe(copy.id)
    expect(await main?.data.text()).toBe('portrait-bytes: the miller at dusk')
    const people = await db.people.where('chronicleId').equals(copy.id).toArray()
    expect(people).toHaveLength(1)
    expect(people[0].id).not.toBe(seed.personId)
    const personPortrait = copied.find((p) => p.subjectType === 'person')
    expect(personPortrait?.subjectId).toBe(people[0].id)
    expect(await personPortrait?.data.text()).toBe('person portrait')

    // The original chronicle still has its own portraits, untouched.
    expect(await listPortraits(seed.chronicle.id)).toHaveLength(2)
  })
})

describe('schema v4 → v5 migration', () => {
  it('declares version 5 in code and config', () => {
    expect(DB_VERSION).toBe(5)
    expect(APP.schemaVersion).toBe(5)
  })

  it('backfills tags: [] on people rows written without tags', async () => {
    // The outer beforeEach opened the v5 db; delete it so a v4 database
    // can be written the way the v4 app would have.
    await db.delete()
    const v4 = new Dexie(DB_NAME)
    v4.version(4).stores(V4_STORES)
    await v4.open()
    const now = nowIso()
    const chronicleId = newId()
    const personId = newId()
    await v4.table('chronicles').put({
      id: chronicleId, chronicleId, createdAt: now, updatedAt: now,
      title: 'Sample chronicle: the miller’s century', vampireName: 'Sample vampire: Anselm',
      startingAge: 120, currentAge: 130, startingEra: 'late 14th century', currentEra: 'early 15th century',
      startingLocation: 'Sample town: Dunmere', currentLocation: 'Sample town: Dunmere',
      concept: 'Sample concept: a miller who remembers the flood.', status: 'In Progress',
    })
    // v4 person: no tags field at all.
    await v4.table('people').put({
      id: personId, chronicleId, createdAt: now, updatedAt: now,
      name: 'Sample person: the miller', status: 'Alive',
      memoryIds: [], journalEntryIds: [],
    })
    await v4.close()

    await db.open()

    const chronicle = await db.chronicles.get(chronicleId)
    expect(chronicle?.title).toBe('Sample chronicle: the miller’s century')
    const person = await db.people.get(personId)
    expect(person?.name).toBe('Sample person: the miller')
    expect(person?.tags).toEqual([])

    expect(await db.portraits.count()).toBe(0)
    // The new table is writable.
    const portraitId = newId()
    await db.portraits.put({
      id: portraitId, chronicleId, createdAt: now, updatedAt: now,
      subjectType: 'chronicle', subjectId: chronicleId,
      fileName: 'sample-portrait.png', mimeType: 'image/png', sizeBytes: 12,
      data: new Blob(['sample image'], { type: 'image/png' }),
      focalX: 0.5, focalY: 0.5,
    })
    expect((await db.portraits.get(portraitId))?.fileName).toBe('sample-portrait.png')
  })
})
