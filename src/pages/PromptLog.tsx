// Used-prompt log (Feature 1): a dedicated view of every prompt that led
// to play — derived from journal entries carrying prompt text and from
// prompt notes explicitly marked used. Search by text, filter by era, total
// count, and a link to the journal entry each prompt led to.
//
// Prompt deck (Feature 6): the player's own stack of prompts to draw from —
// prompt notes not linked to a journal entry, added here by hand. Drawing a
// prompt marks it used, so it flows into the log below. The deck holds only
// user-entered text; nothing here bundles prompt tables or rulebook content.
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { getActiveChronicle } from '../lib/localDb'
import {
  listUsedPrompts,
  markPromptNoteUsed,
  unmarkPromptNoteUsed,
} from '../lib/promptLog'
import {
  addDeckPrompt,
  deleteDeckPrompt,
  drawPrompt,
  listDeckPrompts,
  updateDeckPrompt,
} from '../lib/promptDeck'
import type { UsedPrompt } from '../lib/promptLog'
import type { Chronicle, PromptNote } from '../db/types'
import { Badge, Button, ConfirmDialog, EmptyState } from '../components/ui'
import { formatRelativeTime } from '../lib/utils'

export default function PromptLog() {
  const [chronicle, setChronicle] = useState<Chronicle | null>(null)
  const [prompts, setPrompts] = useState<UsedPrompt[]>([])
  const [deck, setDeck] = useState<PromptNote[]>([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [era, setEra] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  // Deck state.
  const [newText, setNewText] = useState('')
  const [newRef, setNewRef] = useState('')
  const [newSource, setNewSource] = useState('')
  const [newEra, setNewEra] = useState('')
  const [drawn, setDrawn] = useState<PromptNote | null>(null)
  const [deckError, setDeckError] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const [editRef, setEditRef] = useState('')
  const [editSource, setEditSource] = useState('')
  const [editEra, setEditEra] = useState('')
  const [deletingId, setDeletingId] = useState<string | null>(null)

  async function reload() {
    const c = await getActiveChronicle()
    setChronicle(c)
    if (!c) {
      setLoading(false)
      return
    }
    const [used, deckNotes] = await Promise.all([listUsedPrompts(c.id), listDeckPrompts(c.id)])
    setPrompts(used)
    setDeck(deckNotes)
    setLoading(false)
  }

  useEffect(() => {
    void reload()
  }, [])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    const e = era.trim().toLowerCase()
    return prompts.filter((p) => {
      if (q && ![p.text, p.ref ?? '', p.source ?? ''].join(' ').toLowerCase().includes(q)) return false
      if (e && !p.era.toLowerCase().includes(e)) return false
      return true
    })
  }, [prompts, query, era])

  async function handleMarkUsed(noteId: string) {
    setBusyId(noteId)
    try {
      await markPromptNoteUsed(noteId)
      await reload()
    } finally {
      setBusyId(null)
    }
  }

  async function handleUnmark(item: UsedPrompt) {
    if (!item.promptNoteId) return
    setBusyId(item.id)
    try {
      await unmarkPromptNoteUsed(item.promptNoteId)
      await reload()
    } finally {
      setBusyId(null)
    }
  }

  async function handleDeckToggle(note: PromptNote) {
    setBusyId(note.id)
    try {
      if (note.used === true) await unmarkPromptNoteUsed(note.id)
      else await markPromptNoteUsed(note.id)
      await reload()
    } finally {
      setBusyId(null)
    }
  }

  async function handleAddDeck() {
    if (!chronicle || !newText.trim()) return
    setDeckError(null)
    setBusyId('deck-add')
    try {
      await addDeckPrompt(chronicle.id, {
        text: newText,
        ref: newRef,
        source: newSource,
        era: newEra,
      })
      setNewText('')
      setNewRef('')
      setNewSource('')
      setNewEra('')
      await reload()
    } catch (err) {
      setDeckError(err instanceof Error ? err.message : 'Could not add that prompt.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleDraw() {
    if (!chronicle) return
    setDeckError(null)
    setBusyId('deck-draw')
    try {
      const picked = await drawPrompt(chronicle.id)
      if (!picked) {
        setDrawn(null)
        setDeckError('Your deck is empty — add a prompt below first.')
        return
      }
      setDrawn(picked)
      await reload()
    } finally {
      setBusyId(null)
    }
  }

  function handleEditStart(note: PromptNote) {
    setDeckError(null)
    setEditingId(note.id)
    setEditText(note.text)
    setEditRef(note.ref ?? '')
    setEditSource(note.source ?? '')
    setEditEra(note.era ?? '')
  }

  async function handleEditSave() {
    if (!editingId) return
    setDeckError(null)
    setBusyId(editingId)
    try {
      await updateDeckPrompt(editingId, {
        text: editText,
        ref: editRef,
        source: editSource,
        era: editEra,
      })
      setEditingId(null)
      await reload()
    } catch (err) {
      setDeckError(err instanceof Error ? err.message : 'Could not save those changes.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleDelete() {
    if (!deletingId) return
    const id = deletingId
    setDeckError(null)
    setBusyId(id)
    try {
      await deleteDeckPrompt(id)
      if (drawn?.id === id) setDrawn(null)
      await reload()
    } catch (err) {
      setDeckError(err instanceof Error ? err.message : 'Could not delete that prompt.')
    } finally {
      setBusyId(null)
    }
  }

  if (loading) return <p className="p-6">Loading the prompt log…</p>
  if (!chronicle) {
    return (
      <main className="mx-auto max-w-3xl p-6">
        <h1 className="font-serif text-3xl">Used Prompts</h1>
        <p className="mt-3 text-ink-soft dark:text-parchment/80">
          No chronicle exists yet. Create a chronicle first — prompts belong to one.
        </p>
      </main>
    )
  }

  const deckUnused = deck.filter((n) => n.used !== true).length

  return (
    <main className="mx-auto max-w-4xl p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl">Used Prompts</h1>
          <p className="mt-1 text-sm text-ink-soft dark:text-parchment/80">
            {chronicle.vampireName}’s prompts that led to play — {prompts.length}{' '}
            {prompts.length === 1 ? 'prompt' : 'prompts'} used.
            {visible.length !== prompts.length && ` Showing ${visible.length}.`}
          </p>
        </div>
        <Link to="/journal" className="rounded bg-oxblood px-4 py-2 text-sm font-semibold text-white">
          Journal
        </Link>
      </div>

      <section aria-labelledby="prompt-deck" className="mt-8">
        <h2 id="prompt-deck" className="font-serif text-xl">
          Prompt deck ({deck.length})
        </h2>
        <p className="mt-1 text-sm text-ink-soft dark:text-parchment/80">
          Your own prompts to draw from — {deckUnused} {deckUnused === 1 ? 'prompt' : 'prompts'} not yet used.
          Drawing a prompt marks it used, so it appears in the log below.
        </p>

        <div className="mt-3">
          <Button variant="gold" disabled={busyId === 'deck-draw' || deck.length === 0} onClick={() => void handleDraw()}>
            Draw a prompt
          </Button>
        </div>

        {drawn && (
          <div className="mt-4 rounded-lg border border-gold bg-gold/10 p-4 shadow-sm dark:border-gold/40 dark:bg-gold/10">
            <p className="text-xs font-semibold uppercase tracking-widest text-ink-faint dark:text-gold-light">
              Drawn prompt
            </p>
            <p className="mt-1 whitespace-pre-wrap text-base leading-relaxed">{drawn.text}</p>
            {(drawn.ref || drawn.source || drawn.era) && (
              <p className="mt-1 text-xs text-ink-soft dark:text-parchment/70">
                {[drawn.ref, drawn.source, drawn.era].filter(Boolean).join(' · ')}
              </p>
            )}
            <div className="mt-2">
              <Button size="sm" variant="ghost" onClick={() => setDrawn(null)}>
                Dismiss
              </Button>
            </div>
          </div>
        )}

        {deckError && (
          <p role="alert" className="mt-3 rounded border border-oxblood/40 bg-oxblood/10 p-3 text-sm text-oxblood dark:text-red-200">
            {deckError}
          </p>
        )}

        <div className="mt-4 rounded-lg border border-ink/15 bg-parchment-card p-4 dark:border-parchment/15 dark:bg-charcoal-card">
          <h3 className="text-sm font-semibold">Add a prompt to the deck</h3>
          <label htmlFor="deck-new-text" className="mt-2 block text-sm font-semibold">
            Prompt
          </label>
          <textarea
            id="deck-new-text"
            value={newText}
            onChange={(e) => setNewText(e.target.value)}
            rows={2}
            placeholder="Write a prompt in your own words…"
            className="mt-1 w-full rounded border border-ink/25 bg-white/70 p-2 dark:border-gold/30 dark:bg-charcoal-panel"
          />
          <div className="mt-2 grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="deck-new-ref" className="block text-sm font-semibold">
                Reference
              </label>
              <input
                id="deck-new-ref"
                value={newRef}
                onChange={(e) => setNewRef(e.target.value)}
                placeholder="Optional"
                className="mt-1 w-full rounded border border-ink/25 bg-white/70 p-2 dark:border-gold/30 dark:bg-charcoal-panel"
              />
            </div>
            <div>
              <label htmlFor="deck-new-source" className="block text-sm font-semibold">
                Source
              </label>
              <input
                id="deck-new-source"
                value={newSource}
                onChange={(e) => setNewSource(e.target.value)}
                placeholder="Optional"
                className="mt-1 w-full rounded border border-ink/25 bg-white/70 p-2 dark:border-gold/30 dark:bg-charcoal-panel"
              />
            </div>
            <div>
              <label htmlFor="deck-new-era" className="block text-sm font-semibold">
                Era
              </label>
              <input
                id="deck-new-era"
                value={newEra}
                onChange={(e) => setNewEra(e.target.value)}
                placeholder="Optional, e.g. 14th century"
                className="mt-1 w-full rounded border border-ink/25 bg-white/70 p-2 dark:border-gold/30 dark:bg-charcoal-panel"
              />
            </div>
          </div>
          <div className="mt-3">
            <Button disabled={busyId === 'deck-add' || !newText.trim()} onClick={() => void handleAddDeck()}>
              Add to deck
            </Button>
          </div>
        </div>

        {deck.length === 0 ? (
          <div className="mt-4">
            <EmptyState title="Your deck is empty">
              <p>Add a prompt above, then draw one when you are ready to play from it.</p>
            </EmptyState>
          </div>
        ) : (
          <ul className="mt-4 space-y-2">
            {deck.map((n) => (
              <li
                key={n.id}
                className="rounded-lg border border-ink/15 bg-parchment-card p-4 dark:border-parchment/15 dark:bg-charcoal-card"
              >
                {editingId === n.id ? (
                  <div>
                    <label htmlFor={`deck-edit-text-${n.id}`} className="block text-sm font-semibold">
                      Prompt
                    </label>
                    <textarea
                      id={`deck-edit-text-${n.id}`}
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      rows={2}
                      className="mt-1 w-full rounded border border-ink/25 bg-white/70 p-2 dark:border-gold/30 dark:bg-charcoal-panel"
                    />
                    <div className="mt-2 grid gap-3 sm:grid-cols-3">
                      <div>
                        <label htmlFor={`deck-edit-ref-${n.id}`} className="block text-sm font-semibold">
                          Reference
                        </label>
                        <input
                          id={`deck-edit-ref-${n.id}`}
                          value={editRef}
                          onChange={(e) => setEditRef(e.target.value)}
                          className="mt-1 w-full rounded border border-ink/25 bg-white/70 p-2 dark:border-gold/30 dark:bg-charcoal-panel"
                        />
                      </div>
                      <div>
                        <label htmlFor={`deck-edit-source-${n.id}`} className="block text-sm font-semibold">
                          Source
                        </label>
                        <input
                          id={`deck-edit-source-${n.id}`}
                          value={editSource}
                          onChange={(e) => setEditSource(e.target.value)}
                          className="mt-1 w-full rounded border border-ink/25 bg-white/70 p-2 dark:border-gold/30 dark:bg-charcoal-panel"
                        />
                      </div>
                      <div>
                        <label htmlFor={`deck-edit-era-${n.id}`} className="block text-sm font-semibold">
                          Era
                        </label>
                        <input
                          id={`deck-edit-era-${n.id}`}
                          value={editEra}
                          onChange={(e) => setEditEra(e.target.value)}
                          className="mt-1 w-full rounded border border-ink/25 bg-white/70 p-2 dark:border-gold/30 dark:bg-charcoal-panel"
                        />
                      </div>
                    </div>
                    <div className="mt-3 flex gap-2">
                      <Button size="sm" disabled={busyId === n.id || !editText.trim()} onClick={() => void handleEditSave()}>
                        Save
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setEditingId(null)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold uppercase tracking-widest text-ink-faint dark:text-gold-light">
                        {n.used === true ? (
                          <>
                            Used {n.usedAt ? formatRelativeTime(n.usedAt) : ''} <Badge tone="gold">Used</Badge>
                          </>
                        ) : (
                          <Badge tone="muted">Not used yet</Badge>
                        )}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">{n.text}</p>
                      {(n.ref || n.source || n.era) && (
                        <p className="mt-1 text-xs text-ink-faint dark:text-parchment/60">
                          {[n.ref, n.source, n.era].filter(Boolean).join(' · ')}
                        </p>
                      )}
                      <p className="mt-1 text-xs text-ink-faint dark:text-parchment/50">
                        Saved {formatRelativeTime(n.createdAt)}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyId === n.id}
                        onClick={() => void handleDeckToggle(n)}
                      >
                        {n.used === true ? 'Mark as unused' : 'Mark as used'}
                      </Button>
                      <Button size="sm" variant="ghost" disabled={busyId === n.id} onClick={() => handleEditStart(n)}>
                        Edit
                      </Button>
                      <Button size="sm" variant="danger" disabled={busyId === n.id} onClick={() => setDeletingId(n.id)}>
                        Delete
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="mt-10 grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="prompt-log-search" className="block text-sm font-semibold">
            Search
          </label>
          <input
            id="prompt-log-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Prompt text, reference, or source…"
            className="mt-1 w-full rounded border border-ink/25 bg-white/70 p-2 dark:border-gold/30 dark:bg-charcoal-panel"
          />
        </div>
        <div>
          <label htmlFor="prompt-log-era" className="block text-sm font-semibold">
            Era
          </label>
          <input
            id="prompt-log-era"
            value={era}
            onChange={(e) => setEra(e.target.value)}
            placeholder="e.g. 14th century"
            className="mt-1 w-full rounded border border-ink/25 bg-white/70 p-2 dark:border-gold/30 dark:bg-charcoal-panel"
          />
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="mt-8">
          <EmptyState title={prompts.length === 0 ? 'No prompts used yet' : 'No prompts match'}>
            <p>
              {prompts.length === 0
                ? 'Save a journal entry with a prompt written down, or mark a prompt note as used below, and it will appear here.'
                : 'Try clearing a filter or searching a different phrase.'}
            </p>
          </EmptyState>
        </div>
      ) : (
        <ul className="mt-8 space-y-3">
          {visible.map((p) => (
            <li
              key={p.id}
              className="rounded-lg border border-gold/40 bg-parchment-card p-4 shadow-sm dark:border-gold/25 dark:bg-charcoal-card"
            >
              <p className="text-xs font-semibold uppercase tracking-widest text-ink-faint dark:text-gold-light">
                {p.era || 'No era recorded'} · used {formatRelativeTime(p.usedAt)}
                {p.origin === 'promptNote' && <Badge tone="muted">Prompt note</Badge>}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">{p.text}</p>
              {(p.ref || p.source) && (
                <p className="mt-1 text-xs text-ink-soft dark:text-parchment/70">
                  {[p.ref, p.source].filter(Boolean).join(' · ')}
                </p>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
                {p.journalEntryId ? (
                  <Link to={`/journal/${p.journalEntryId}`} className="text-oxblood underline dark:text-gold-light">
                    Journal entry →
                  </Link>
                ) : (
                  <span className="text-xs text-ink-faint dark:text-parchment/60">No journal entry yet</span>
                )}
                {p.origin === 'promptNote' && p.promptNoteId && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busyId === p.id}
                    onClick={() => void handleUnmark(p)}
                  >
                    Mark as unused
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={deletingId !== null}
        onClose={() => setDeletingId(null)}
        onConfirm={() => void handleDelete()}
        title="Delete this deck prompt?"
      >
        <p>This removes the prompt from your deck. It cannot be undone.</p>
      </ConfirmDialog>

      <p className="mt-8 text-sm">
        <Link to="/journal" className="text-oxblood underline dark:text-gold-light">
          ← Back to journal
        </Link>
      </p>
    </main>
  )
}
