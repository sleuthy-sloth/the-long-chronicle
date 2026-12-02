// @vitest-environment node
// Slices 4-6: the diary, mortal passing, and knowing when a recap is due.
import { beforeEach, describe, expect, it } from 'vitest'
import { resetDb } from '../src/db/database'
import { db } from '../src/lib/localDb'
import { newId, nowIso, type Experience, type Memory, type Person, type Resource } from '../src/db/types'
import { addExperience } from '../src/lib/experiences'
import { createMemory } from '../src/lib/memories'
import { diaryContents, keepInDiary, loseDiary } from '../src/lib/diary'
import { listLivingMortals, livingMortals, recordMortalPassing } from '../src/lib/mortals'
import { RECAP_ENTRY_THRESHOLD, RECAP_LOSS_THRESHOLD, recapReason } from '../src/lib/recaps'

const CHRONICLE = 'chronicle-1'

function resource(over: Partial<Resource> = {}): Resource {
  const t = nowIso()
  return { id: newId(), chronicleId: CHRONICLE, name: 'Resource', createdAt: t, updatedAt: t, ...over }
}
function person(name: string, over: Partial<Person> = {}): Person {
  const t = nowIso()
  return {
    id: newId(), chronicleId: CHRONICLE, name, status: 'Alive',
    tags: [], memoryIds: [], journalEntryIds: [], createdAt: t, updatedAt: t, ...over,
  }
}

beforeEach(async () => {
  await resetDb()
})

describe('the diary', () => {
  it('holds what memory can no longer keep', async () => {
    const memory: Memory = await createMemory(CHRONICLE, { title: 'A face at the window', text: 'She watched me.' })
    const experience: Experience = await addExperience(memory.id, { text: 'Snow on the lagoon, the year they came.' })
    await db.resources.add(resource({ name: 'The diary', isDiary: true }))

    await keepInDiary(CHRONICLE, { memoryId: memory.id, experienceId: experience.id })
    const contents = await diaryContents(CHRONICLE)
    expect(contents.diary?.name).toBe('The diary')
    expect(contents.memories.map((m) => m.title)).toEqual(['A face at the window'])
    expect(contents.experiences).toHaveLength(1)
  })

  it('loses everything it held when the diary itself is taken', async () => {
    const memory = await createMemory(CHRONICLE, { title: 'Held only on paper', text: 'Everything I could not bear to lose.' })
    const diary = resource({ name: 'A battered journal', isDiary: true })
    await db.resources.add(diary)
    await keepInDiary(CHRONICLE, { memoryId: memory.id })

    const result = await loseDiary(diary.id, 'Taken during the fire at the villa.')
    expect(result.cleared).toBe(1)

    const after = await diaryContents(CHRONICLE)
    expect(after.diary).toBeNull()
    expect(after.memories).toHaveLength(0)
    // The words themselves survive on the record.
    expect((await db.memories.get(memory.id))?.text).toBe('Everything I could not bear to lose.')
  })
})

describe('mortals', () => {
  it('separates the living from the gone', async () => {
    await db.people.bulkAdd([
      person('Still here'),
      person('Buried last winter', { status: 'Dead' }),
      person('Forgotten entirely', { forgotten: true }),
    ])
    const living = await listLivingMortals(CHRONICLE)
    expect(living.map((p) => p.name)).toEqual(['Still here'])
    expect(livingMortals(await db.people.toArray())).toHaveLength(1)
  })

  it('records a passing without erasing the person', async () => {
    const anna = person('Anna', { lastKnownEra: 'early 1500s' })
    await db.people.add(anna)
    const gone = await recordMortalPassing(anna.id, 'spring 1541', 'Old age, at last.')

    expect(gone.status).toBe('Dead')
    expect(gone.lastKnownEra).toBe('spring 1541')
    expect((await db.people.get(anna.id))?.description).toBe(anna.description)
    const events = await db.timelineEvents.where('sourceId').equals(anna.id).toArray()
    expect(events[0].type).toBe('relationship')
    expect(events[0].description).toContain('Old age')
  })
})

describe('recaps', () => {
  it('stays quiet early on', () => {
    expect(recapReason({ recaps: [], entriesSinceRecap: 2, memoriesLostSinceRecap: 0 })).toBeNull()
  })

  it('asks for a first recap once a few entries are in', () => {
    expect(recapReason({ recaps: [], entriesSinceRecap: 3, memoriesLostSinceRecap: 0 })).toContain('No recap yet')
  })

  it('asks again after enough entries', () => {
    expect(recapReason({ recaps: [{ era: 'x' } as never], entriesSinceRecap: RECAP_ENTRY_THRESHOLD, memoriesLostSinceRecap: 0 })).toContain('entries since')
  })

  it('treats forgetting as the loudest reason', () => {
    const reason = recapReason({ recaps: [{ era: 'x' } as never], entriesSinceRecap: 1, memoriesLostSinceRecap: RECAP_LOSS_THRESHOLD })
    expect(reason).toContain('memories lost')
  })
})
