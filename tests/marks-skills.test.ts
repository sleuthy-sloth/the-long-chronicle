// @vitest-environment node
// Slice 3: skills are spent once and can be restored; marks are permanent.
import { beforeEach, describe, expect, it } from 'vitest'
import { resetDb } from '../src/db/database'
import { addMark, addSkill, deleteMark, listMarks, setSkillUsed } from '../src/db/database'
import { db } from '../src/lib/localDb'

const CHRONICLE = 'chronicle-1'

beforeEach(async () => {
  await resetDb()
})

describe('skills spend once', () => {
  it('marks a spent skill as used and logs the change', async () => {
    const skill = await addSkill(CHRONICLE, { name: 'Reads the dark' })
    expect(skill.used).toBeUndefined()

    const spent = await setSkillUsed(skill.id, true, 'Called on it to escape the fire.')
    expect(spent.used).toBe(true)
    expect(spent.usedAt).toBeTruthy()

    // Still on the sheet: spending hides nothing.
    const stored = await db.skills.get(skill.id)
    expect(stored).toBeTruthy()
    expect(stored?.name).toBe('Reads the dark')

    const changes = await db.characterStateChanges.where('recordId').equals(skill.id).toArray()
    const usedChange = changes.find((c) => c.field === 'used')
    expect(usedChange?.newValue).toBe('true')
    expect(usedChange?.note).toBe('Called on it to escape the fire.')
  })

  it('restores a spent skill explicitly', async () => {
    const skill = await addSkill(CHRONICLE, { name: 'Speaks to dogs' })
    await setSkillUsed(skill.id, true)
    const back = await setSkillUsed(skill.id, false)
    expect(back.used).toBe(false)
    expect(back.usedAt).toBeNull()
  })
})

describe('marks', () => {
  it('records a mark with the era it was taken', async () => {
    const mark = await addMark(CHRONICLE, {
      name: 'A throat that never healed',
      takenEra: 'winter 1402',
      cause: 'The miller’s knife',
    })
    expect(mark.takenEra).toBe('winter 1402')
    expect(await listMarks(CHRONICLE)).toHaveLength(1)
  })

  it('logs a trait change and removes it cleanly', async () => {
    const mark = await addMark(CHRONICLE, { name: 'Scars across both palms' })
    const changes = await db.characterStateChanges.where('recordId').equals(mark.id).toArray()
    expect(changes[0].kind).toBe('trait')
    expect(changes[0].note).toContain('Mark taken')

    await deleteMark(mark.id)
    expect(await listMarks(CHRONICLE)).toHaveLength(0)
  })

  it('is not struck out by a memory loss — a mark is permanent', async () => {
    const mark = await addMark(CHRONICLE, { name: 'A limp she never lost' })
    const other = await addMark(CHRONICLE, { name: 'Eyes that see in the dark' })
    // Marks carry no 'struck' concept at all; losing memories must not touch them.
    expect('struck' in mark).toBe(false)
    expect(await listMarks(CHRONICLE)).toHaveLength(2)
    expect((await db.marks.get(other.id))?.name).toBe('Eyes that see in the dark')
  })
})
