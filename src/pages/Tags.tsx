// Tag index (Feature 5): every tag in the active chronicle, with counts.
// Clicking a tag shows all records carrying it, grouped by kind.
// Route: /tags (wired in App.tsx by the coordinator). Deep-linkable via
// /tags?tag=<tag>.
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { getActiveChronicle } from '../lib/localDb'
import { listAllTags, normalizeTag, recordsWithTag, type RecordsWithTag, type TagCount } from '../lib/tags'
import type { Chronicle } from '../db/types'

export default function Tags() {
  const [searchParams, setSearchParams] = useSearchParams()
  const selectedRaw = searchParams.get('tag') ?? ''
  const selected = normalizeTag(selectedRaw)
  const [chronicle, setChronicle] = useState<Chronicle | null>(null)
  const [counts, setCounts] = useState<TagCount[]>([])
  const [records, setRecords] = useState<RecordsWithTag | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function load() {
      const c = await getActiveChronicle()
      setChronicle(c)
      if (!c) {
        setLoading(false)
        return
      }
      setCounts(await listAllTags(c.id))
      if (selected) setRecords(await recordsWithTag(c.id, selected))
      else setRecords(null)
      setLoading(false)
    }
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRaw])

  if (loading) return <p className="p-6">Loading tags…</p>
  if (!chronicle) {
    return (
      <main className="mx-auto max-w-3xl p-6">
        <h1 className="font-serif text-3xl">Tags</h1>
        <p className="mt-3 text-ink-soft dark:text-parchment/80">
          No chronicle exists yet. Create a chronicle first — tags belong to its records.
        </p>
      </main>
    )
  }

  function pick(tag: string | null) {
    if (tag) setSearchParams({ tag })
    else setSearchParams({})
  }

  const total = records ? records.memories.length + records.entries.length + records.people.length : 0

  return (
    <main className="mx-auto max-w-3xl p-6">
      <h1 className="font-serif text-3xl">Tags</h1>
      <p className="mt-1 text-sm text-ink-soft dark:text-parchment/80">
        {chronicle.vampireName}’s archive — {counts.length} {counts.length === 1 ? 'tag' : 'tags'} in use.
      </p>

      {counts.length === 0 ? (
        <div className="mt-8 rounded-lg border border-dashed border-gold/60 p-8 text-center">
          <p className="font-serif text-xl">No tags yet.</p>
          <p className="mt-1 text-sm text-ink-soft dark:text-parchment/80">
            Add tags to a memory, a journal entry, or a person and they will gather here.
          </p>
        </div>
      ) : (
        <ul className="mt-6 flex flex-wrap gap-2" aria-label="All tags">
          {counts.map(({ tag, count }) => {
            const active = tag === selected
            return (
              <li key={tag}>
                <button
                  type="button"
                  onClick={() => pick(active ? null : tag)}
                  aria-pressed={active}
                  className={
                    active
                      ? 'rounded-full bg-oxblood px-3 py-1 text-sm font-semibold text-white'
                      : 'rounded-full bg-parchment-deep px-3 py-1 text-sm hover:bg-gold/30 dark:bg-charcoal-panel dark:hover:bg-gold/20'
                  }
                >
                  {tag} <span className="opacity-70">({count})</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {selected && records && (
        <section aria-labelledby="tagged-records" className="mt-8">
          <h2 id="tagged-records" className="font-serif text-2xl">
            Tagged “{selected}” ({total})
          </h2>
          {total === 0 ? (
            <p className="mt-2 text-sm text-ink-soft dark:text-parchment/80">Nothing in this chronicle carries that tag.</p>
          ) : (
            <div className="mt-4 space-y-6">
              {records.memories.length > 0 && (
                <div>
                  <h3 className="font-semibold">Memories ({records.memories.length})</h3>
                  <ul className="mt-2 space-y-1">
                    {records.memories.map((m) => (
                      <li key={m.id} className="text-sm">
                        <Link to={`/memories/${m.id}`} className="text-oxblood underline dark:text-gold-light">
                          {m.code} — {m.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {records.entries.length > 0 && (
                <div>
                  <h3 className="font-semibold">Journal entries ({records.entries.length})</h3>
                  <ul className="mt-2 space-y-1">
                    {records.entries.map((e) => (
                      <li key={e.id} className="text-sm">
                        <Link to={`/journal/${e.id}`} className="text-oxblood underline dark:text-gold-light">
                          Entry {e.number} — {e.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {records.people.length > 0 && (
                <div>
                  <h3 className="font-semibold">People ({records.people.length})</h3>
                  <ul className="mt-2 space-y-1">
                    {records.people.map((p) => (
                      <li key={p.id} className="text-sm">
                        <Link to={`/people/${p.id}`} className="text-oxblood underline dark:text-gold-light">
                          {p.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      <p className="mt-8 text-sm">
        <Link to="/memories" className="text-oxblood underline dark:text-gold-light">← Back to memories</Link>
      </p>
    </main>
  )
}
