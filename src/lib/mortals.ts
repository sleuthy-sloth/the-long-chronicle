// Mortals age; vampires do not.
//
// One of the cruelest parts of the game is that everyone the vampire knows
// gets old and dies while she stays the same. This module never decides who
// dies — it surfaces the mortals still standing so the player can settle it
// after a jump, and records the passing without deleting anyone.
import { db } from './localDb'
import { newId, nowIso, type Person, type TimelineEvent } from '../db/types'

const DEAD_STATUSES = ['dead', 'deceased', 'gone', 'slain', 'lost']

export function isMortalGone(person: Person): boolean {
  return DEAD_STATUSES.includes((person.status ?? '').trim().toLowerCase()) || Boolean(person.forgotten)
}

/** Everyone still alive and still remembered, oldest-known-first. */
export function livingMortals(people: Person[]): Person[] {
  return people
    .filter((p) => !isMortalGone(p))
    .sort((a, b) => (a.lastKnownEra ?? a.firstAppearance ?? '').localeCompare(b.lastKnownEra ?? b.firstAppearance ?? ''))
}

/**
 * Mark a mortal gone: their era of death is recorded, they stay on the record,
 * and the moment lands on the timeline. They are never deleted — the vampire
 * simply stops meeting them again.
 */
export async function recordMortalPassing(id: string, era: string, note?: string): Promise<Person> {
  const person = await db.people.get(id)
  if (!person) throw new Error(`Person not found: ${id}`)
  const now = nowIso()
  const changedEra = era.trim() || person.lastKnownEra || ''
  const event: TimelineEvent = {
    id: newId(),
    chronicleId: person.chronicleId,
    createdAt: now,
    updatedAt: now,
    title: `${person.name} is gone`,
    description: note?.trim() || `Died in ${changedEra}. The record keeps their name.`,
    era: changedEra,
    type: 'relationship',
    sourceId: person.id,
    personIds: [person.id],
    placeIds: [],
  }
  const updated: Person = {
    ...person,
    status: 'Dead',
    lastKnownEra: changedEra,
    updatedAt: now,
  }
  await db.transaction('rw', [db.people, db.timelineEvents], async () => {
    await db.people.put(updated)
    await db.timelineEvents.add(event)
  })
  return updated
}

export async function listLivingMortals(chronicleId: string): Promise<Person[]> {
  const rows = await db.people.where('chronicleId').equals(chronicleId).toArray()
  return livingMortals(rows)
}
