// The Diary.
//
// A vampire keeps a diary to hold what her memory no longer can. Anything
// struck from a memory can instead be kept here — but the diary itself is a
// Resource, and Resources can be taken away. When it goes, everything it was
// holding goes too. Nothing is ever deleted from the record: keeping something
// here only flags it, and losing the diary unflags it.
import { db } from './localDb'
import { nowIso, type Experience, type Memory, type Resource } from '../db/types'

export interface DiaryContents {
  diary: Resource | null
  memories: Memory[]
  experiences: Experience[]
}

export async function getDiary(chronicleId: string): Promise<Resource | null> {
  const rows = await db.resources.where('chronicleId').equals(chronicleId).toArray()
  return rows.find((r) => r.isDiary && !r.struck) ?? null
}

/** Everything currently kept safe in the diary. */
export async function diaryContents(chronicleId: string): Promise<DiaryContents> {
  const [diary, memories, experiences] = await Promise.all([
    getDiary(chronicleId),
    db.memories.where('chronicleId').equals(chronicleId).toArray(),
    db.experiences.where('chronicleId').equals(chronicleId).toArray(),
  ])
  return {
    diary,
    memories: memories.filter((m) => m.keptInDiary).sort((a, b) => a.code.localeCompare(b.code)),
    experiences: experiences
      .filter((e) => e.keptInDiary)
      .sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt)),
  }
}

export async function keepInDiary(
  chronicleId: string,
  target: { memoryId?: string; experienceId?: string },
  keep = true,
): Promise<void> {
  const reason = keep ? undefined : 'No longer kept in the diary.'
  await db.transaction('rw', [db.memories, db.experiences], async () => {
    if (target.memoryId) {
      const memory = await db.memories.get(target.memoryId)
      if (memory) await db.memories.put({ ...memory, keptInDiary: keep, updatedAt: nowIso() })
    }
    if (target.experienceId) {
      const exp = await db.experiences.get(target.experienceId)
      if (exp) await db.experiences.put({ ...exp, keptInDiary: keep, updatedAt: nowIso(), struckReason: reason ?? exp.struckReason })
    }
  })
}

/**
 * The diary is lost. Everything it was holding is lost with it — including the
 * vampire's own words. Nothing is deleted, but nothing survives either.
 */
export async function loseDiary(resourceId: string, reason?: string): Promise<{ cleared: number }> {
  const diary = await db.resources.get(resourceId)
  if (!diary) throw new Error(`Resource not found: ${resourceId}`)
  const now = nowIso()
  const why = reason?.trim() || 'The diary itself is gone.'
  let cleared = 0
  await db.transaction('rw', [db.resources, db.memories, db.experiences], async () => {
    await db.resources.put({ ...diary, struck: true, struckReason: why, updatedAt: now })
    const memories = await db.memories.where('chronicleId').equals(diary.chronicleId).toArray()
    for (const m of memories) {
      if (m.keptInDiary) {
        await db.memories.put({ ...m, keptInDiary: false, updatedAt: now })
        cleared++
      }
    }
    const experiences = await db.experiences.where('chronicleId').equals(diary.chronicleId).toArray()
    for (const e of experiences) {
      if (e.keptInDiary) {
        await db.experiences.put({ ...e, keptInDiary: false, updatedAt: now })
        cleared++
      }
    }
  })
  return { cleared }
}
