// Custom prompt deck (Feature 6).
//
// The deck is the player's own stack of prompts to draw from: prompt notes
// that are not linked to a journal entry. It holds ONLY user-entered text —
// no prompt tables or rulebook content are bundled anywhere in this app.
//
// Deck prompts are plain PromptNote rows (journalEntryId null, used false
// until drawn or marked). Drawing a prompt marks it used through the
// existing markPromptNoteUsed, so it flows into the derived used-prompt log
// (src/lib/promptLog.ts) — the derivation there is untouched.
import { db } from './localDb'
import { validateEntity } from '../db/validation'
import { newId, nowIso } from '../db/types'
import type { PromptNote } from '../db/types'
import { listPromptNotes, markPromptNoteUsed } from './promptLog'

export interface DeckPromptInput {
  text: string
  ref?: string
  source?: string
  era?: string
}

export interface DeckPromptPatch {
  text?: string
  ref?: string
  source?: string
  era?: string
}

/** Trimmed text, or undefined when the input is empty/whitespace-only. */
function cleanText(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

/**
 * Add a prompt to the deck: a prompt note with no journal entry link and
 * not yet used. Text must be non-empty (after trimming); throws a ZodError
 * otherwise.
 */
export async function addDeckPrompt(chronicleId: string, input: DeckPromptInput): Promise<PromptNote> {
  const now = nowIso()
  const note = validateEntity('promptNotes', {
    id: newId(),
    chronicleId,
    createdAt: now,
    updatedAt: now,
    text: input.text.trim(),
    ref: cleanText(input.ref),
    source: cleanText(input.source),
    era: cleanText(input.era),
    journalEntryId: null,
    used: false,
    usedAt: null,
  })
  await db.promptNotes.put(note)
  return note
}

/**
 * Edit a deck prompt's text/ref/source/era. The used state is never touched
 * here — marking used/unused belongs to markPromptNoteUsed /
 * unmarkPromptNoteUsed. Throws if the note does not exist; re-validates, so
 * an empty text throws a ZodError.
 */
export async function updateDeckPrompt(id: string, patch: DeckPromptPatch): Promise<PromptNote> {
  const note = await db.promptNotes.get(id)
  if (!note) throw new Error(`Prompt note not found: ${id}`)
  const updated = validateEntity('promptNotes', {
    ...note,
    text: patch.text !== undefined ? patch.text.trim() : note.text,
    ref: patch.ref !== undefined ? cleanText(patch.ref) : note.ref,
    source: patch.source !== undefined ? cleanText(patch.source) : note.source,
    era: patch.era !== undefined ? cleanText(patch.era) : note.era,
    // used / usedAt are deliberately carried over untouched.
    updatedAt: nowIso(),
  })
  await db.promptNotes.put(updated)
  return updated
}

/**
 * Delete a deck prompt. Refuses (plain Error) when the note is linked to a
 * journal entry, so a prompt that is part of played history cannot be
 * deleted from the deck — deleteDeckPrompt only ever removes unlinked notes.
 */
export async function deleteDeckPrompt(id: string): Promise<void> {
  const note = await db.promptNotes.get(id)
  if (!note) throw new Error(`Prompt note not found: ${id}`)
  if (note.journalEntryId) {
    throw new Error('Cannot delete a prompt note linked to a journal entry')
  }
  await db.promptNotes.delete(id)
}

/** Every deck prompt for a chronicle (no journal entry link), newest first. */
export async function listDeckPrompts(chronicleId: string): Promise<PromptNote[]> {
  const rows = await listPromptNotes(chronicleId)
  return rows.filter((n) => !n.journalEntryId)
}

/**
 * Draw a prompt from the deck, uniformly at random among the UNUSED deck
 * prompts. When every deck prompt is already used, falls back to a random
 * prompt from the whole deck; when the deck is empty, returns null.
 *
 * The drawn prompt is marked used (via markPromptNoteUsed), so it appears in
 * the used-prompt log. `random` is injectable for tests (default Math.random);
 * it must return a value in [0, 1).
 */
export async function drawPrompt(
  chronicleId: string,
  random: () => number = Math.random,
): Promise<PromptNote | null> {
  const deck = await listDeckPrompts(chronicleId)
  if (deck.length === 0) return null
  const unused = deck.filter((n) => n.used !== true)
  const pool = unused.length > 0 ? unused : deck
  const index = Math.min(Math.floor(random() * pool.length), pool.length - 1)
  return markPromptNoteUsed(pool[index].id)
}
