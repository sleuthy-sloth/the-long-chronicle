import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { db, getActiveChronicle } from '../lib/localDb'
import type { Chronicle, Memory, MemoryStatus, Person, Place } from '../db/types'
import {
  createMemory,
  filterMemories,
  MEMORY_STATUSES,
  MEMORY_STATUS_META,
  nextMemoryCode,
  parseTags,
  searchMemories,
  tagCounts,
  MAX_ACTIVE_MEMORIES,
} from '../lib/memories'
import MemoryCard from '../components/MemoryCard'

const PAGE_SIZE = 25

export default function Memories() {
  const [chronicle, setChronicle] = useState<Chronicle | null>(null)
  const [memories, setMemories] = useState<Memory[]>([])
  const [people, setPeople] = useState<Person[]>([])
  const [places, setPlaces] = useState<Place[]>([])
  const [loading, setLoading] = useState(true)
  const [statusTab, setStatusTab] = useState<MemoryStatus | 'All'>('All')
  const [query, setQuery] = useState('')
  const [tag, setTag] = useState('')
  const [personId, setPersonId] = useState('')
  const [placeId, setPlaceId] = useState('')
  const [era, setEra] = useState('')
  const [page, setPage] = useState(0)
  const [showCreate, setShowCreate] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)

  // Create form state
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [tagsRaw, setTagsRaw] = useState('')
  const [occurredEra, setOccurredEra] = useState('')
  const [recordedEra, setRecordedEra] = useState('')
  const [notes, setNotes] = useState('')
  const [selPeople, setSelPeople] = useState<string[]>([])
  const [selPlaces, setSelPlaces] = useState<string[]>([])

  async function reload() {
    const c = await getActiveChronicle()
    setChronicle(c)
    if (!c) {
      setMemories([])
      setLoading(false)
      return
    }
    const [ms, ps, pls] = await Promise.all([
      db.memories.where('chronicleId').equals(c.id).sortBy('code'),
      db.people.where('chronicleId').equals(c.id).toArray(),
      db.places.where('chronicleId').equals(c.id).toArray(),
    ])
    setMemories(ms)
    setPeople(ps)
    setPlaces(pls)
    setLoading(false)
  }

  useEffect(() => {
    void reload()
  }, [])

  const visible = useMemo(() => {
    const searched = searchMemories(memories, query)
    return filterMemories(searched, {
      status: statusTab,
      tag: tag || undefined,
      personId: personId || undefined,
      placeId: placeId || undefined,
      era: era || undefined,
    })
  }, [memories, query, statusTab, tag, personId, placeId, era])

  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount - 1)
  const pageItems = visible.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE)
  const tags = useMemo(() => tagCounts(memories), [memories])
  const counts = useMemo(() => {
    const c: Record<string, number> = { All: memories.length }
    for (const s of MEMORY_STATUSES) c[s] = memories.filter((m) => m.status === s).length
    return c
  }, [memories])

  const activeCount = counts['Active'] ?? 0
  const atMemoryCap = activeCount >= MAX_ACTIVE_MEMORIES

  useEffect(() => setPage(0), [query, statusTab, tag, personId, placeId, era])

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    if (!chronicle || !title.trim() || !text.trim()) return
    setCreateError(null)
    try {
      await createMemory(chronicle.id, {
        title,
        text,
        tags: parseTags(tagsRaw),
        occurredEra: occurredEra || undefined,
        recordedEra: recordedEra || chronicle.currentEra,
        personIds: selPeople,
        placeIds: selPlaces,
        notes: notes || undefined,
      })
      setTitle('')
      setText('')
      setTagsRaw('')
      setOccurredEra('')
      setRecordedEra('')
      setNotes('')
      setSelPeople([])
      setSelPlaces([])
      setShowCreate(false)
      await reload()
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Could not save the memory.')
    }
  }

  if (loading) return <p className="p-6">Loading memories…</p>
  if (!chronicle) {
    return (
      <main className="mx-auto max-w-3xl p-6">
        <h1 className="font-serif text-3xl">Memories</h1>
        <p className="mt-3 text-ink-soft dark:text-parchment/80">
          No chronicle exists yet. Create a chronicle first — memories belong to one.
        </p>
      </main>
    )
  }

  return (
    <main className="mx-auto max-w-4xl p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl">Memories</h1>
          <p className="mt-1 text-sm text-ink-soft dark:text-parchment/80">
            {chronicle.vampireName}’s archive — {memories.length} {memories.length === 1 ? 'memory' : 'memories'} on record.
            {memories.length > 0 && ` Next code: ${nextMemoryCode(memories)}.`}
          </p>
        </div>
        <div className="flex gap-2">
          <Link to="/review" className="rounded border border-ink/30 px-4 py-2 text-sm font-semibold">
            Review memories
          </Link>
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            aria-expanded={showCreate}
            disabled={atMemoryCap && !showCreate}
            className="rounded bg-oxblood px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
          >
            {showCreate ? 'Close form' : atMemoryCap ? `Active limit (${activeCount}/${MAX_ACTIVE_MEMORIES})` : 'Record a memory'}
          </button>
        </div>
      </div>

      {atMemoryCap && (
        <div role="status" className="mt-4 rounded-lg border border-oxblood/50 bg-oxblood/10 p-4 text-sm">
          <p className="font-semibold text-oxblood">
            All {MAX_ACTIVE_MEMORIES} active memory slots are full ({activeCount}/{MAX_ACTIVE_MEMORIES}).
          </p>
          <p className="mt-1 text-ink-soft dark:text-parchment/80">
            Open any active memory below to <strong>Mark as lost</strong> or <strong>Alter wording</strong> before recording a new one.
          </p>
        </div>
      )}

      {/* The diary — what has been written down survives, at least until the diary is lost. */}
      {(() => {
        const kept = memories.filter((m) => m.keptInDiary)
        if (kept.length === 0) return null
        return (
          <section aria-labelledby="diary-heading" className="mt-4 rounded-lg border border-gold/40 bg-gold/5 p-4 text-sm">
            <h2 id="diary-heading" className="font-semibold text-ink dark:text-parchment">
              Kept in the diary
            </h2>
            <p className="mt-1 text-ink-soft dark:text-parchment/80">
              These are set down in writing. They outlive forgetting — unless the diary itself is taken.
            </p>
            <ul className="mt-2 space-y-1">
              {kept.map((m) => (
                <li key={m.id}>
                  <Link to={`/memories/${m.id}`} className="text-oxblood underline dark:text-gold-light">
                    {m.code} — {m.title}
                  </Link>
                  <span className="ml-2 text-xs text-ink-faint dark:text-parchment/60">
                    {MEMORY_STATUS_META[m.status].label}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )
      })()}

      {showCreate && (
        <form onSubmit={handleCreate} className="mt-6 rounded-lg border border-gold/40 bg-parchment-card p-5 dark:border-gold/25 dark:bg-charcoal-card">
          <h2 className="font-serif text-2xl">Record a memory</h2>
          {createError && <p role="alert" className="mt-2 text-sm font-semibold text-oxblood">{createError}</p>}
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="mem-title" className="block text-sm font-semibold">Title</label>
              <input id="mem-title" value={title} onChange={(e) => setTitle(e.target.value)} required className="mt-1 w-full rounded border border-ink/25 bg-white/70 p-2 dark:border-gold/30 dark:bg-charcoal-panel" />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="mem-text" className="block text-sm font-semibold">Full text</label>
              <textarea id="mem-text" value={text} onChange={(e) => setText(e.target.value)} required rows={6} className="mt-1 w-full rounded border border-ink/25 bg-white/70 p-2 dark:border-gold/30 dark:bg-charcoal-panel" />
            </div>
            <div>
              <label htmlFor="mem-occurred" className="block text-sm font-semibold">Era it happened</label>
              <input id="mem-occurred" value={occurredEra} onChange={(e) => setOccurredEra(e.target.value)} placeholder="e.g. late 14th century" className="mt-1 w-full rounded border border-ink/25 bg-white/70 p-2 dark:border-gold/30 dark:bg-charcoal-panel" />
            </div>
            <div>
              <label htmlFor="mem-recorded" className="block text-sm font-semibold">Era recorded</label>
              <input id="mem-recorded" value={recordedEra} onChange={(e) => setRecordedEra(e.target.value)} placeholder={chronicle.currentEra} className="mt-1 w-full rounded border border-ink/25 bg-white/70 p-2 dark:border-gold/30 dark:bg-charcoal-panel" />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="mem-tags" className="block text-sm font-semibold">Tags (comma-separated)</label>
              <input id="mem-tags" value={tagsRaw} onChange={(e) => setTagsRaw(e.target.value)} className="mt-1 w-full rounded border border-ink/25 bg-white/70 p-2 dark:border-gold/30 dark:bg-charcoal-panel" />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="mem-notes" className="block text-sm font-semibold">Why it matters</label>
              <textarea id="mem-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="mt-1 w-full rounded border border-ink/25 bg-white/70 p-2 dark:border-gold/30 dark:bg-charcoal-panel" />
            </div>
            <fieldset>
              <legend className="text-sm font-semibold">People</legend>
              {people.length === 0 ? <p className="mt-1 text-sm text-ink-faint">None recorded yet.</p> : (
                <div className="mt-2 space-y-1">
                  {people.map((p) => (
                    <label key={p.id} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={selPeople.includes(p.id)} onChange={() => setSelPeople((prev) => prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id])} />
                      {p.name}
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
            <fieldset>
              <legend className="text-sm font-semibold">Places</legend>
              {places.length === 0 ? <p className="mt-1 text-sm text-ink-faint">None recorded yet.</p> : (
                <div className="mt-2 space-y-1">
                  {places.map((p) => (
                    <label key={p.id} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={selPlaces.includes(p.id)} onChange={() => setSelPlaces((prev) => prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id])} />
                      {p.name}
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
          </div>
          <button type="submit" className="mt-5 rounded bg-oxblood px-4 py-2 text-sm font-semibold text-white">
            Save memory
          </button>
        </form>
      )}

      {/* Filter tabs */}
      <div className="mt-6 border-b border-ink/10">
        <ul className="flex flex-wrap gap-4 text-sm font-semibold">
          <li className={statusTab === 'All' ? 'border-b-2 border-oxblood pb-2 text-oxblood' : 'pb-2 text-ink-faint'}>
            <button onClick={() => setStatusTab('All')}>All ({counts.All})</button>
          </li>
          {MEMORY_STATUSES.map((s) => (
            <li key={s} className={statusTab === s ? 'border-b-2 border-oxblood pb-2 text-oxblood' : 'pb-2 text-ink-faint'}>
              <button onClick={() => setStatusTab(s)}>{s} ({counts[s] ?? 0})</button>
            </li>
          ))}
        </ul>
      </div>

      {visible.length === 0 ? (
        <div className="mt-8 rounded-lg border border-dashed border-gold/60 p-8 text-center">
          <p className="font-serif text-xl">No memories match.</p>
          <p className="mt-1 text-sm text-ink-soft dark:text-parchment/80">
            {memories.length === 0
              ? 'Nothing recorded yet — the archive is empty. Record the first memory above.'
              : 'Try clearing a filter or searching a different phrase.'}
          </p>
        </div>
      ) : (
        <>
          <p className="mt-6 text-sm text-ink-faint" aria-live="polite">
            Showing {pageItems.length} of {visible.length} {visible.length === 1 ? 'memory' : 'memories'}
            {pageCount > 1 && ` — page ${safePage + 1} of ${pageCount}`}
          </p>
          <div className="mt-3 grid gap-4">
            {pageItems.map((m) => <MemoryCard key={m.id} memory={m} />)}
          </div>
          {pageCount > 1 && (
            <nav aria-label="Memory pages" className="mt-6 flex items-center justify-center gap-3">
              <button type="button" disabled={safePage === 0} onClick={() => setPage(safePage - 1)} className="rounded border border-ink/30 px-3 py-1.5 text-sm font-semibold disabled:opacity-50">
                Previous
              </button>
              <span className="text-sm">Page {safePage + 1} of {pageCount}</span>
              <button type="button" disabled={safePage >= pageCount - 1} onClick={() => setPage(safePage + 1)} className="rounded border border-ink/30 px-3 py-1.5 text-sm font-semibold disabled:opacity-50">
                Next
              </button>
            </nav>
          )}
        </>
      )}
      <p className="mt-8 text-sm">
        <Link to="/journal" className="text-oxblood underline dark:text-gold-light">Go to the journal →</Link>
      </p>
    </main>
  )
}
