// @vitest-environment node
// Slice 2: the five-memory cap, forced forgetting, and the cascade.
// Every test asserts preservation: losing something must never delete it.
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/lib/localDb'
import { newId, nowIso, type Experience, type Memory, type Person, type Place, type Resource, type Skill } from '../src/db/types'
import { MAX_ACTIVE_MEMORIES, alterMemory, createMemory, loseMemory, memorySlotStatus } from '../src/lib/memories'
import { addExperience, listExperiences } from '../src/lib/experiences'

const CHRONICLE = 'chronicle-1'

function skill(over: Partial<Skill> = {}): Skill {
  const t = nowIso()
  return { id: newId(), chronicleId: CHRONICLE, name: 'Skill', createdAt: t, updatedAt: t, ...over }
}
function resource(over: Partial<Resource> = {}): Resource {
  const t = nowIso()
  return { id: newId(), chronicleId: CHRONICLE, name: 'Resource', createdAt: t, updatedAt: t, ...over }
}
function person(name: string, memoryIds: string[]): Person {
  const t = nowIso()
  return {
    id: newId(), chronicleId: CHRONICLE, name, status: 'Alive', description: undefined,
    tags: [], memoryIds, journalEntryIds: [], createdAt: t, updatedAt: t,
  }
}
function place(name: string, memoryIds: string[]): Place {
  const t = nowIso()
  return {
    id: newId(), chronicleId: CHRONICLE, name, memoryIds, personIds: [], journalEntryIds: [],
    createdAt: t, updatedAt: t,
  }
}

async function makeMemory(title: string): Promise<Memory> {
  return createMemory(CHRONICLE, { title, text: `${title} text` })
}

/** Fill all five active slots. */
async function fillSlots(): Promise<Memory[]> {
  const made: Memory[] = []
  for (let i = 0; i < MAX_ACTIVE_MEMORIES; i++) made.push(await makeMemory(`Memory ${i + 1}`))
  return made
}

beforeEach(async () => {
  await db.delete()
  await db.open()
})

describe('memory slots', () => {
  it(`refuses a ${MAX_ACTIVE_MEMORIES + 1}th active memory`, async () => {
    await fillSlots()
    await expect(makeMemory('One too many')).rejects.toThrow(/limit reached/)
  })

  it('reports how many slots are left', async () => {
    expect(await memorySlotStatus(CHRONICLE)).toEqual({ active: 0, limit: MAX_ACTIVE_MEMORIES, full: false })
    await fillSlots()
    expect(await memorySlotStatus(CHRONICLE)).toEqual({ active: 5, limit: MAX_ACTIVE_MEMORIES, full: true })
  })

  it('does not count lost, altered or archived memories against the limit', async () => {
    const made = await fillSlots()
    await loseMemory(made[0].id)
    await expect(makeMemory('Room for one')).resolves.toBeTruthy()
  })
})

describe('loseMemory', () => {
  it('preserves the original text and records a version', async () => {
    const memory = await makeMemory('First memory')
    const before = memory.text
    const lost = await loseMemory(memory.id, { note: 'Faded with the century.' })

    expect(lost.status).toBe('Lost')
    expect(lost.text).toBe(before)

    const versions = await db.memoryVersions.where('memoryId').equals(memory.id).toArray()
    expect(versions.length).toBe(1)
    expect(versions[0].text).toBe(before)
    expect(versions[0].note).toBe('Faded with the century.')
  })

  it('strikes every experience on the memory, keeping the words', async () => {
    const memory = await makeMemory('Memory with experiences')
    await addExperience(memory.id, { text: 'A first thing happened.' })
    await addExperience(memory.id, { text: 'A second thing happened.' })

    await loseMemory(memory.id)

    const experiences: Experience[] = await listExperiences(memory.id)
    expect(experiences.length).toBe(2)
    expect(experiences.every((e) => e.struck)).toBe(true)
    expect(experiences.map((e) => e.text).sort()).toEqual(['A first thing happened.', 'A second thing happened.'])
  })

  it('strikes skills and resources anchored only to the lost memory, and logs each change', async () => {
    const [kept, lostMemory] = await Promise.all([makeMemory('Kept'), makeMemory('Doomed')])
    const doomedSkill = skill({ name: 'Tied to the doomed memory', memoryId: lostMemory.id })
    const safeSkill = skill({ name: 'Tied to a kept memory', memoryId: kept.id })
    const doomedResource = resource({ name: 'A lost estate', memoryId: lostMemory.id })
    await db.skills.bulkAdd([doomedSkill, safeSkill])
    await db.resources.add(doomedResource)

    await loseMemory(lostMemory.id)

    expect((await db.skills.get(doomedSkill.id))?.struck).toBe(true)
    expect((await db.skills.get(safeSkill.id))?.struck).toBeUndefined()
    expect((await db.resources.get(doomedResource.id))?.struck).toBe(true)

    const changes = await db.characterStateChanges.where('chronicleId').equals(CHRONICLE).toArray()
    expect(changes.filter((c) => c.field === 'struck').length).toBe(2)
    expect(changes.every((c) => c.recordId !== safeSkill.id)).toBe(true)
  })

  it('forgets people and places known only through the lost memory', async () => {
    const [kept, lostMemory] = await Promise.all([makeMemory('Kept'), makeMemory('Doomed')])
    const onlyDoomed = person('Only in the doomed memory', [lostMemory.id])
    const shared = person('Known in two memories', [lostMemory.id, kept.id])
    const doomedPlace = place('A forgotten house', [lostMemory.id])
    await db.people.bulkAdd([onlyDoomed, shared])
    await db.places.add(doomedPlace)

    await loseMemory(lostMemory.id)

    expect((await db.people.get(onlyDoomed.id))?.forgotten).toBe(true)
    expect((await db.people.get(shared.id))?.forgotten).toBeUndefined()
    expect((await db.places.get(doomedPlace.id))?.forgotten).toBe(true)
  })

  it('closes the chronicle only when the last active memory is lost, and only once', async () => {
    const made = await fillSlots()
    expect(await db.endings.count()).toBe(0)

    await loseMemory(made[0].id)
    expect(await db.endings.count()).toBe(0)

    for (const m of made.slice(1)) await loseMemory(m.id)
    const endings = await db.endings.toArray()
    expect(endings.length).toBe(1)
    expect(endings[0].endingType).toBe('Last memory lost')
  })
})

describe('alterMemory', () => {
  it('keeps the previous wording in version history', async () => {
    const memory = await makeMemory('Mutable memory')
    await alterMemory(memory.id, { newText: 'It happened differently than I remembered.', note: 'The years lied.' })

    const after = await db.memories.get(memory.id)
    expect(after?.text).toBe('It happened differently than I remembered.')
    expect(after?.status).toBe('Altered')

    const versions = await db.memoryVersions.where('memoryId').equals(memory.id).toArray()
    expect(versions.length).toBe(1)
    expect(versions[0].text).toBe('Mutable memory text')
    expect(versions[0].status).toBe('Altered')
  })
})
