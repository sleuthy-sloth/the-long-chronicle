// Experience management for memories (Thousand Year Old Vampire core mechanic).
// Each memory holds up to 3 experiences. Losing/striking an experience marks it
// struck and preserves its original text; nothing is ever deleted.
import { db } from './localDb'
import { newId, nowIso, type Experience } from '../db/types'

export const MAX_EXPERIENCES_PER_MEMORY = 3

export async function listExperiences(memoryId: string): Promise<Experience[]> {
  const rows = await db.experiences.where('memoryId').equals(memoryId).toArray()
  return rows.sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt))
}

export async function addExperience(
  memoryId: string,
  input: {
    text: string
    journalEntryId?: string | null
    promptRef?: string
  },
): Promise<Experience> {
  const trimmed = input.text.trim()
  if (!trimmed) throw new Error('Experience text cannot be empty.')

  return db.transaction('rw', [db.memories, db.experiences], async () => {
    const memory = await db.memories.get(memoryId)
    if (!memory) throw new Error('Memory not found.')

    const existing = await db.experiences.where('memoryId').equals(memoryId).toArray()
    if (existing.length >= MAX_EXPERIENCES_PER_MEMORY) {
      throw new Error(`A memory can hold at most ${MAX_EXPERIENCES_PER_MEMORY} experiences.`)
    }

    const maxOrder = existing.reduce((max, e) => Math.max(max, e.order), 0)
    const now = nowIso()
    const exp: Experience = {
      id: newId(),
      chronicleId: memory.chronicleId,
      memoryId,
      text: trimmed,
      order: maxOrder + 1,
      journalEntryId: input.journalEntryId ?? null,
      promptRef: input.promptRef?.trim() || undefined,
      struck: false,
      struckAt: null,
      createdAt: now,
      updatedAt: now,
    }
    await db.experiences.put(exp)
    await db.memories.update(memoryId, { updatedAt: now })
    return exp
  })
}

export async function strikeExperience(
  experienceId: string,
  reason?: string,
): Promise<Experience> {
  return db.transaction('rw', [db.experiences], async () => {
    const exp = await db.experiences.get(experienceId)
    if (!exp) throw new Error('Experience not found.')
    if (exp.struck) return exp
    const now = nowIso()
    const updated: Experience = {
      ...exp,
      struck: true,
      struckAt: now,
      struckReason: reason?.trim() || exp.struckReason,
      updatedAt: now,
    }
    await db.experiences.put(updated)
    return updated
  })
}
