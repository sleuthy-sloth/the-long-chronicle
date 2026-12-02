// @vitest-environment node
// Feature 6 tests: the custom prompt deck — user-entered prompts to draw
// from, stored as unlinked prompt notes. All sample prompt text below is
// original/invented, never rulebook text.
import { beforeEach, describe, expect, it } from 'vitest'
import { db, resetDb } from '../src/db/database'
import { seedTestChronicle } from './seed-chronicle'
import {
  addDeckPrompt,
  deleteDeckPrompt,
  drawPrompt,
  listDeckPrompts,
  updateDeckPrompt,
} from '../src/lib/promptDeck'
import { isPromptUsed, listUsedPrompts, markPromptNoteUsed } from '../src/lib/promptLog'

beforeEach(async () => {
  await resetDb()
})

/** Add a deck prompt, then backdate it so list ordering is deterministic. */
async function addDatedDeckPrompt(
  chronicleId: string,
  input: { text: string; ref?: string; source?: string; era?: string },
  createdAt: string,
) {
  const note = await addDeckPrompt(chronicleId, input)
  await db.promptNotes.update(note.id, { createdAt, updatedAt: createdAt })
  return { ...note, createdAt, updatedAt: createdAt }
}

describe('addDeckPrompt', () => {
  it('creates an unlinked, unused prompt note with trimmed fields', async () => {
    const seed = await seedTestChronicle()
    const note = await addDeckPrompt(seed.chronicle.id, {
      text: '  Sample deck prompt: what did the ferryman charge for the crossing?  ',
      ref: '  Deck 1  ',
      source: 'Sample source: a note in my own hand',
      era: '  late 15th century  ',
    })
    expect(note.text).toBe('Sample deck prompt: what did the ferryman charge for the crossing?')
    expect(note.ref).toBe('Deck 1')
    expect(note.source).toBe('Sample source: a note in my own hand')
    expect(note.era).toBe('late 15th century')
    expect(note.journalEntryId).toBeNull()
    expect(note.used).toBe(false)
    expect(note.usedAt).toBeNull()
    expect(note.chronicleId).toBe(seed.chronicle.id)

    const deck = await listDeckPrompts(seed.chronicle.id)
    expect(deck.map((n) => n.id)).toContain(note.id)
  })

  it('drops blank optional fields and rejects empty text', async () => {
    const seed = await seedTestChronicle()
    const note = await addDeckPrompt(seed.chronicle.id, {
      text: 'Sample deck prompt: the cellar door was already open.',
      ref: '   ',
    })
    expect(note.ref).toBeUndefined()
    await expect(addDeckPrompt(seed.chronicle.id, { text: '' })).rejects.toThrow()
    await expect(addDeckPrompt(seed.chronicle.id, { text: '   ' })).rejects.toThrow()
  })
})

describe('updateDeckPrompt', () => {
  it('edits text/ref/source/era', async () => {
    const seed = await seedTestChronicle()
    const note = await addDeckPrompt(seed.chronicle.id, {
      text: 'Sample deck prompt: the first version of the question.',
      ref: 'Deck 2',
      era: 'late 15th century',
    })
    const updated = await updateDeckPrompt(note.id, {
      text: 'Sample deck prompt: the revised version of the question.',
      source: 'Sample source: revised while walking',
      era: undefined,
      ref: '',
    })
    expect(updated.text).toBe('Sample deck prompt: the revised version of the question.')
    expect(updated.source).toBe('Sample source: revised while walking')
    expect(updated.era).toBe('late 15th century')
    expect(updated.ref).toBeUndefined()
  })

  it('preserves used/usedAt', async () => {
    const seed = await seedTestChronicle()
    const note = await addDeckPrompt(seed.chronicle.id, {
      text: 'Sample deck prompt: already drawn once, then reworded.',
    })
    const used = await markPromptNoteUsed(note.id)
    expect(used.usedAt).not.toBeNull()
    const updated = await updateDeckPrompt(note.id, { text: 'Sample deck prompt: reworded after being drawn.' })
    expect(updated.used).toBe(true)
    expect(updated.usedAt).toBe(used.usedAt)
  })

  it('rejects empty text and unknown ids', async () => {
    const seed = await seedTestChronicle()
    const note = await addDeckPrompt(seed.chronicle.id, { text: 'Sample deck prompt: kept as-is.' })
    await expect(updateDeckPrompt(note.id, { text: '  ' })).rejects.toThrow()
    await expect(updateDeckPrompt('no-such-note', { text: 'x' })).rejects.toThrow(/Prompt note not found/)
  })
})

describe('deleteDeckPrompt', () => {
  it('deletes an unlinked deck prompt', async () => {
    const seed = await seedTestChronicle()
    const note = await addDeckPrompt(seed.chronicle.id, { text: 'Sample deck prompt: to be discarded.' })
    await deleteDeckPrompt(note.id)
    expect(await db.promptNotes.get(note.id)).toBeUndefined()
    expect(await listDeckPrompts(seed.chronicle.id)).toHaveLength(0)
  })

  it('refuses to delete a note linked to a journal entry', async () => {
    const seed = await seedTestChronicle()
    // The seed has one prompt note linked to entry 1 — part of played history.
    const linked = (await db.promptNotes.where('chronicleId').equals(seed.chronicle.id).toArray()).find(
      (n) => n.journalEntryId === seed.entryOneId,
    )!
    await expect(deleteDeckPrompt(linked.id)).rejects.toThrow(/linked to a journal entry/)
    expect(await db.promptNotes.get(linked.id)).toBeDefined()
  })

  it('throws for an unknown id', async () => {
    await expect(deleteDeckPrompt('no-such-note')).rejects.toThrow(/Prompt note not found/)
  })
})

describe('listDeckPrompts', () => {
  it('lists only unlinked notes, newest first', async () => {
    const seed = await seedTestChronicle()
    const older = await addDatedDeckPrompt(
      seed.chronicle.id,
      { text: 'Sample deck prompt: the older one.' },
      '1500-01-01T00:00:00.000Z',
    )
    const newer = await addDatedDeckPrompt(
      seed.chronicle.id,
      { text: 'Sample deck prompt: the newer one.' },
      '1501-01-01T00:00:00.000Z',
    )
    const deck = await listDeckPrompts(seed.chronicle.id)
    // The seed's linked note is not a deck prompt.
    expect(deck.map((n) => n.id)).toEqual([newer.id, older.id])
  })
})

describe('drawPrompt', () => {
  it('draws only unused prompts while any remain, and marks each drawn', async () => {
    const seed = await seedTestChronicle()
    const unusedOld = await addDatedDeckPrompt(
      seed.chronicle.id,
      { text: 'Sample deck prompt: the unused older one.' },
      '1500-01-01T00:00:00.000Z',
    )
    const unusedNew = await addDatedDeckPrompt(
      seed.chronicle.id,
      { text: 'Sample deck prompt: the unused newer one.' },
      '1501-01-01T00:00:00.000Z',
    )
    const used = await addDatedDeckPrompt(
      seed.chronicle.id,
      { text: 'Sample deck prompt: already used.' },
      '1502-01-01T00:00:00.000Z',
    )
    await markPromptNoteUsed(used.id)

    // Deterministic stub: 0 always picks the first item of the pool.
    // Pool is newest-first, so the first draw takes the newer unused prompt.
    const first = await drawPrompt(seed.chronicle.id, () => 0)
    expect(first?.id).toBe(unusedNew.id)
    expect(first?.used).toBe(true)
    expect(await isPromptUsed(unusedNew.id)).toBe(true)

    // The used prompt is never drawn while an unused one remains.
    const second = await drawPrompt(seed.chronicle.id, () => 0)
    expect(second?.id).toBe(unusedOld.id)
    expect(await isPromptUsed(unusedOld.id)).toBe(true)
  })

  it('honours the random function across the unused pool', async () => {
    const seed = await seedTestChronicle()
    const first = await addDatedDeckPrompt(
      seed.chronicle.id,
      { text: 'Sample deck prompt: first in the pool.' },
      '1500-01-01T00:00:00.000Z',
    )
    const second = await addDatedDeckPrompt(
      seed.chronicle.id,
      { text: 'Sample deck prompt: second in the pool.' },
      '1501-01-01T00:00:00.000Z',
    )
    // Pool is newest-first: [second, first]. A stub near 1 picks the last.
    const drawn = await drawPrompt(seed.chronicle.id, () => 0.99)
    expect(drawn?.id).toBe(first.id)
    expect(second.used).toBe(false)
  })

  it('marks the drawn prompt used and it appears in the used-prompt log', async () => {
    const seed = await seedTestChronicle()
    const note = await addDeckPrompt(seed.chronicle.id, {
      text: 'Sample deck prompt: the one that gets drawn.',
    })
    const drawn = await drawPrompt(seed.chronicle.id, () => 0)
    expect(drawn?.id).toBe(note.id)
    expect(drawn?.used).toBe(true)
    expect(drawn?.usedAt).not.toBeNull()
    const used = await listUsedPrompts(seed.chronicle.id)
    expect(used.some((p) => p.promptNoteId === note.id)).toBe(true)
  })

  it('returns null for an empty deck', async () => {
    const seed = await seedTestChronicle()
    expect(await drawPrompt(seed.chronicle.id)).toBeNull()
  })

  it('falls back to a used prompt when the whole deck is used', async () => {
    const seed = await seedTestChronicle()
    const only = await addDeckPrompt(seed.chronicle.id, {
      text: 'Sample deck prompt: the only one, already used.',
    })
    await markPromptNoteUsed(only.id)
    const drawn = await drawPrompt(seed.chronicle.id, () => 0)
    expect(drawn?.id).toBe(only.id)
    expect(drawn?.used).toBe(true)
  })
})
