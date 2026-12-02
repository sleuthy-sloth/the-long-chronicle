// Chronicle statistics (Feature 8) — "the centuries in numbers".
//
// One page presenting the whole record as counts: what was written, what
// was gained and spent, who endured longest, and how far the timeline
// reaches. Same tone as the quiet writing stats: counts only, no judgment,
// no streaks, no targets. The coordinator wires the /stats route and nav.
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useAppStore } from '../state/store'
import { computeChronicleStatsForChronicle, type ChronicleStats } from '../lib/stats'
import { getDb } from '../lib/export'
import { EmptyState } from '../components/ui'

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-ink-faint dark:text-parchment/60">{label}</dt>
      <dd className="mt-1 font-serif text-2xl font-semibold">{value}</dd>
    </div>
  )
}

function Section({
  id,
  title,
  children,
}: {
  id: string
  title: string
  children: ReactNode
}) {
  return (
    <section
      aria-labelledby={id}
      className="rounded-lg border border-ink/15 bg-parchment-card p-4 dark:border-parchment/15 dark:bg-charcoal-card"
    >
      <h2 id={id} className="font-serif text-xl font-semibold">
        {title}
      </h2>
      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">{children}</dl>
    </section>
  )
}

export default function Stats() {
  const activeChronicle = useAppStore((s) => s.activeChronicle)
  const ready = useAppStore((s) => s.ready)
  const [stats, setStats] = useState<ChronicleStats | null>(null)

  useEffect(() => {
    if (!activeChronicle) {
      setStats(null)
      return
    }
    let cancelled = false
    void computeChronicleStatsForChronicle(getDb(), activeChronicle.id)
      .then((s) => {
        if (!cancelled) setStats(s)
      })
      .catch(() => {
        if (!cancelled) setStats(null)
      })
    return () => {
      cancelled = true
    }
  }, [activeChronicle])

  if (!ready) {
    return <p className="text-sm text-ink-soft dark:text-parchment/70">Opening the archive…</p>
  }

  if (!activeChronicle) {
    return (
      <div>
        <h1 className="font-serif text-3xl font-bold">The centuries in numbers</h1>
        <p className="mt-1 max-w-xl text-sm leading-relaxed text-ink-soft dark:text-parchment/70">
          The record of a chronicle, counted plainly. Nothing here is a target.
        </p>
        <div className="mt-6">
          <EmptyState title="No chronicle yet">
            <p>
              Statistics count what a chronicle holds. Begin one first, and the numbers will gather here.
            </p>
            <p className="mt-2">
              <Link to="/chronicles" className="text-sm text-oxblood underline dark:text-gold-light">
                Go to chronicles →
              </Link>
            </p>
          </EmptyState>
        </div>
      </div>
    )
  }

  const value = (n: number | null | undefined) => (n === null || n === undefined ? '—' : n.toLocaleString())
  const eraSpan =
    stats && stats.earliestEra && stats.latestEra
      ? stats.earliestEra === stats.latestEra
        ? stats.earliestEra
        : `${stats.earliestEra} — ${stats.latestEra}`
      : '—'
  const yearSpan =
    stats?.yearsSpan === null || stats?.yearsSpan === undefined
      ? '—'
      : stats.yearsSpan.from === stats.yearsSpan.to
        ? String(stats.yearsSpan.from)
        : `${stats.yearsSpan.from} — ${stats.yearsSpan.to}`

  return (
    <div>
      <h1 className="font-serif text-3xl font-bold">The centuries in numbers</h1>
      <p className="mt-1 max-w-xl text-sm leading-relaxed text-ink-soft dark:text-parchment/70">
        {activeChronicle.title} — what has been written, gained, spent, and outlived, counted plainly.
        Nothing here is a target.
      </p>

      <div className="mt-6 space-y-6">
        <Section id="stats-writing-heading" title="What was written">
          <Stat label="Words written" value={value(stats?.totalWords)} />
          <Stat label="Journal entries" value={value(stats?.entriesCount)} />
          <Stat label="Eras covered" value={eraSpan} />
          <Stat label="Snapshots taken" value={value(stats?.snapshotsCount)} />
        </Section>

        {stats && Object.keys(stats.entriesPerEra).length > 0 && (
          <section
            aria-labelledby="stats-entries-per-era-heading"
            className="rounded-lg border border-ink/15 bg-parchment-card p-4 dark:border-parchment/15 dark:bg-charcoal-card"
          >
            <h2 id="stats-entries-per-era-heading" className="font-serif text-xl font-semibold">
              Entries per era
            </h2>
            <ul className="mt-3 space-y-1 text-sm">
              {Object.entries(stats.entriesPerEra).map(([era, count]) => (
                <li key={era} className="flex justify-between gap-2">
                  <span>{era}</span>
                  <span className="font-semibold">
                    {count} {count === 1 ? 'entry' : 'entries'}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <Section id="stats-memories-heading" title="Memories">
          <Stat label="Memories gained" value={value(stats?.memoriesGained)} />
          <Stat label="Memories kept" value={value(stats?.memoriesKept)} />
          <Stat label="Memories lost" value={value(stats?.memoriesLost)} />
          <Stat label="Memories altered" value={value(stats?.memoriesAltered)} />
        </Section>

        <Section id="stats-character-heading" title="Skills and resources">
          <Stat label="Skills gained" value={value(stats?.skillsGained)} />
          <Stat label="Skills spent" value={value(stats?.skillsSpent)} />
          <Stat label="Skills ever spent" value={value(stats?.skillsSpentEver)} />
          <Stat label="Marks taken" value={value(stats?.marksCount)} />
          <Stat label="Resources won" value={value(stats?.resourcesWon)} />
          <Stat label="Resources lost" value={value(stats?.resourcesLost)} />
          <Stat label="Resources ever deleted" value={value(stats?.resourcesDeletedEver)} />
          <Stat label="Experiences" value={value(stats?.experiencesCount)} />
        </Section>

        <Section id="stats-people-heading" title="People, places, threads">
          <Stat label="People" value={value(stats?.peopleCount)} />
          <Stat label="Places" value={value(stats?.placesCount)} />
          <Stat label="Story threads" value={value(stats?.threadsCount)} />
          <Stat
            label="Longest-lived mortal"
            value={stats?.longestLivedMortal ? stats.longestLivedMortal.name : '—'}
          />
        </Section>

        {stats?.longestLivedMortal && (
          <p className="text-sm text-ink-soft dark:text-parchment/70">
            {stats.longestLivedMortal.name} appears across {stats.longestLivedMortal.eraCount}{' '}
            {stats.longestLivedMortal.eraCount === 1 ? 'era' : 'eras'} — the most of anyone on the
            record. Eras are named, not dated, so this is an approximation.
          </p>
        )}

        <Section id="stats-time-heading" title="The span of years">
          <Stat label="Centuries covered" value={value(stats?.centuriesCovered)} />
          <Stat label="Years spanned" value={yearSpan} />
        </Section>
      </div>
    </div>
  )
}
