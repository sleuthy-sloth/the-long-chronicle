// Full-text search page (Feature 4) — the dedicated /search results page.
// Unlike the Cmd+K palette (a quick overlay capped at 5 per kind / 30 total),
// this page searches with higher limits (20 per kind / 200 total) and groups
// results by kind with counts. The query lives in the URL (?q=…) so results
// are linkable and the back button works.
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { groupSearchResults, searchAll, type SearchResult } from '../lib/search'
import { useAppStore } from '../state/store'
import { cn } from '../lib/utils'

const PAGE_LIMITS = { maxPerKind: 20, maxTotal: 200 }

const KIND_TONE: Record<SearchResult['kind'], string> = {
  Chronicle: 'bg-oxblood/10 text-oxblood dark:text-red-200',
  Memory: 'bg-gold/15 text-gold dark:text-gold-light',
  'Journal entry': 'bg-ink/10 text-ink dark:bg-parchment/15 dark:text-parchment',
  Person: 'bg-ink/10 text-ink dark:bg-parchment/15 dark:text-parchment',
  Place: 'bg-ink/10 text-ink dark:bg-parchment/15 dark:text-parchment',
  Thread: 'bg-gold/15 text-gold dark:text-gold-light',
  Skill: 'bg-ink/10 text-ink dark:bg-parchment/15 dark:text-parchment',
  Resource: 'bg-ink/10 text-ink dark:bg-parchment/15 dark:text-parchment',
  Note: 'bg-ink/10 text-ink dark:bg-parchment/15 dark:text-parchment',
  Recap: 'bg-ink/10 text-ink dark:bg-parchment/15 dark:text-parchment',
}

export default function Search() {
  const activeChronicle = useAppStore((s) => s.activeChronicle)
  const setSearchOpen = useAppStore((s) => s.setSearchOpen)
  const [searchParams, setSearchParams] = useSearchParams()
  const urlQuery = searchParams.get('q') ?? ''
  const [input, setInput] = useState(urlQuery)
  const [results, setResults] = useState<SearchResult[]>([])
  const [searching, setSearching] = useState(false)

  // Back/forward navigation changes the URL query — keep the box in sync.
  useEffect(() => {
    setInput(urlQuery)
  }, [urlQuery])

  // Debounce typing into the URL so results stay linkable without
  // rewriting history on every keystroke.
  useEffect(() => {
    if (input === urlQuery) return
    const timer = setTimeout(() => {
      setSearchParams(input.trim() ? { q: input.trim() } : {}, { replace: true })
    }, 150)
    return () => clearTimeout(timer)
  }, [input, urlQuery, setSearchParams])

  // Search runs off the URL query (the single source of truth).
  useEffect(() => {
    const q = urlQuery.trim()
    if (q.length < 2) {
      setResults([])
      setSearching(false)
      return
    }
    setSearching(true)
    let cancelled = false
    void searchAll(q, activeChronicle?.id, PAGE_LIMITS).then((r) => {
      if (cancelled) return
      setResults(r)
      setSearching(false)
    })
    return () => {
      cancelled = true
    }
  }, [urlQuery, activeChronicle?.id])

  const groups = useMemo(() => groupSearchResults(results), [results])
  const total = results.length
  const hasQuery = urlQuery.trim().length >= 2
  const tooShort = urlQuery.trim().length === 1

  return (
    <main className="mx-auto max-w-4xl p-6">
      <h1 className="font-serif text-3xl">Search</h1>
      <p className="mt-1 text-sm text-ink-soft dark:text-parchment/80">
        Search {activeChronicle ? `“${activeChronicle.title}”` : 'all chronicles'} — memories, journal, people, places, threads and more.
      </p>

      <div className="mt-4">
        <label htmlFor="full-search" className="block text-sm font-semibold">Search the chronicle</label>
        <input
          id="full-search"
          type="search"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Search memories, journal, people, places…"
          aria-label="Search the chronicle"
          autoFocus
          className="mt-1 w-full rounded border border-ink/25 bg-white/70 p-2 dark:border-gold/30 dark:bg-charcoal-panel"
        />
      </div>
      <p className="mt-2 text-xs text-ink-faint dark:text-parchment/60">
        Tip: press{' '}
        <button type="button" onClick={() => setSearchOpen(true)} className="font-semibold text-oxblood underline dark:text-gold-light">
          Cmd+K / Ctrl+K
        </button>{' '}
        anywhere for the quick search palette.
      </p>

      {!hasQuery && !tooShort && (
        <div className="mt-8 rounded-lg border border-dashed border-gold/60 p-8 text-center">
          <p className="font-serif text-xl">Search everything at once.</p>
          <p className="mt-1 text-sm text-ink-soft dark:text-parchment/80">
            Type a word or phrase above to search every memory, journal entry, person, place, thread, skill, resource, note and recap.
          </p>
        </div>
      )}

      {tooShort && (
        <p className="mt-8 text-sm text-ink-faint dark:text-parchment/60">Type at least two characters to search.</p>
      )}

      {hasQuery && searching && <p className="mt-8 text-sm text-ink-faint dark:text-parchment/60">Searching…</p>}

      {hasQuery && !searching && total === 0 && (
        <div className="mt-8 rounded-lg border border-dashed border-gold/60 p-8 text-center">
          <p className="font-serif text-xl">Nothing found for “{urlQuery.trim()}”.</p>
          <p className="mt-1 text-sm text-ink-soft dark:text-parchment/80">Try a different word, or check the spelling.</p>
        </div>
      )}

      {hasQuery && !searching && total > 0 && (
        <div className="mt-6">
          <p className="text-sm text-ink-soft dark:text-parchment/80" role="status">
            {total} {total === 1 ? 'result' : 'results'} for “{urlQuery.trim()}” in {groups.length} {groups.length === 1 ? 'group' : 'groups'}.
          </p>
          {groups.map((group) => (
            <section key={group.kind} aria-labelledby={`search-group-${group.kind}`} className="mt-6">
              <h2 id={`search-group-${group.kind}`} className="font-serif text-xl">
                {group.kind} ({group.count})
              </h2>
              <ul className="mt-3 space-y-3">
                {group.results.map((r) => (
                  <li key={`${r.kind}-${r.id}`} className="rounded-lg border border-gold/40 bg-parchment-card p-4 shadow-sm dark:border-gold/25 dark:bg-charcoal-card">
                    <div className="flex items-start gap-3">
                      <span className={cn('mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium', KIND_TONE[r.kind])}>
                        {r.kind}
                      </span>
                      <span className="min-w-0">
                        <Link to={r.route} className="block truncate font-medium text-ink hover:text-oxblood dark:text-parchment dark:hover:text-gold-light">
                          {r.title}
                        </Link>
                        {r.snippet && <span className="mt-0.5 block text-sm text-ink-soft dark:text-parchment/70">{r.snippet}</span>}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </main>
  )
}
