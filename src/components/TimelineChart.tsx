// Visual timeline — a horizontal, scrollable chart of the chronicle.
//
// Dated events sit at their year along the track; century markers run
// along the top. Undated events keep their era-group order and gather at
// the end of the track, marked with a hollow dot so no fake date is
// implied. Dots are cheap; only the selected (or hovered) event shows its
// label and detail, so a centuries-long chronicle stays readable.
// Clicking a dot selects the event and shows its title, description, and
// a link back to its source (journal entry or memory) when it has one.
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { EmptyState } from './ui'
import { eraMarkers, positionEvents, yearRange } from '../lib/timelineView'
import type { TimelineEvent } from '../db/types'

const TYPE_COLORS: Record<TimelineEvent['type'], string> = {
  journal: '#a8842c',
  memory: '#6e1f1f',
  historical: '#5c5347',
  relationship: '#8c2f2f',
  location: '#c9a44a',
  skill: '#2b241f',
  resource: '#2b241f',
  custom: '#8a7f6d',
  timeJump: '#a8842c',
}

interface Props {
  events: readonly TimelineEvent[]
  people?: readonly { id: string; name: string }[]
  places?: readonly { id: string; name: string }[]
}

function SourceLink({ event }: { event: TimelineEvent }) {
  if (event.type === 'journal' && event.sourceId) {
    return (
      <Link to={`/journal/${event.sourceId}`} className="text-oxblood underline dark:text-gold-light">
        Open journal entry
      </Link>
    )
  }
  if (event.type === 'memory' && event.sourceId) {
    return (
      <Link to={`/memories/${event.sourceId}`} className="text-oxblood underline dark:text-gold-light">
        Open memory
      </Link>
    )
  }
  return null
}

export default function TimelineChart({ events, people = [], places = [] }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [hoveredId, setHoveredId] = useState<string | null>(null)

  const positioned = useMemo(() => positionEvents(events), [events])
  const markers = useMemo(() => eraMarkers(events), [events])
  const range = useMemo(() => yearRange(events), [events])

  const selected = positioned.find((p) => p.event.id === selectedId)?.event ?? null
  const hovered = positioned.find((p) => p.event.id === hoveredId)?.event ?? null
  const shown = selected ?? hovered

  if (events.length === 0) {
    return (
      <EmptyState title="Nothing on the timeline yet">
        <p>Journal entries and memories will appear here as they are written. Or add a historical event to anchor the story.</p>
      </EmptyState>
    )
  }

  // The track widens with the span of years so dots keep their distance;
  // a short chronicle still gets a comfortable minimum width.
  const spanYears = range ? range.max - range.min : 0
  const trackWidth = Math.max(900, Math.min(3600, 900 + spanYears * 3))
  const trackHeight = 170
  const lineY = 96

  const xFor = (position: number) => 40 + position * (trackWidth - 80)

  return (
    <div>
      <div className="overflow-x-auto rounded-lg border border-ink/15 bg-parchment-card pb-1 dark:border-parchment/15 dark:bg-charcoal-card">
        <div style={{ width: trackWidth }} className="relative" role="img" aria-label={`Timeline chart with ${events.length} events`}>
          {/* Century markers */}
          <div className="relative h-8 border-b border-ink/10 dark:border-parchment/10">
            {markers.map((marker) => {
              const position = range && range.max !== range.min ? (marker.year - range.min) / (range.max - range.min) : 0
              const x = xFor(position)
              return (
                <span
                  key={marker.year}
                  className="absolute top-2 -translate-x-1/2 whitespace-nowrap text-xs font-medium text-ink-soft dark:text-parchment/70"
                  style={{ left: x }}
                >
                  {marker.label}
                </span>
              )
            })}
            {markers.length === 0 && (
              <span className="absolute left-4 top-2 text-xs text-ink-faint dark:text-parchment/50">
                No dated events — order is by era, not by year.
              </span>
            )}
          </div>

          {/* Track */}
          <div className="relative" style={{ height: trackHeight }}>
            <div className="absolute left-0 right-0 top-[96px] h-px bg-ink/25 dark:bg-parchment/25" />
            {markers.map((marker) => {
              const position = range && range.max !== range.min ? (marker.year - range.min) / (range.max - range.min) : 0
              return (
                <div
                  key={`tick-${marker.year}`}
                  className="absolute top-[88px] h-4 w-px bg-ink/25 dark:bg-parchment/25"
                  style={{ left: xFor(position) }}
                />
              )
            })}
            {positioned.map(({ event, position, dated }) => {
              const isActive = event.id === selectedId || event.id === hoveredId
              const color = TYPE_COLORS[event.type] ?? '#8a7f6d'
              return (
                <button
                  key={event.id}
                  type="button"
                  aria-label={`${event.title}${event.era ? `, ${event.era}` : ''}${dated ? '' : ' (undated)'}`}
                  aria-pressed={event.id === selectedId}
                  onClick={() => setSelectedId(event.id === selectedId ? null : event.id)}
                  onMouseEnter={() => setHoveredId(event.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onFocus={() => setHoveredId(event.id)}
                  onBlur={() => setHoveredId(null)}
                  className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-oxblood"
                  style={{
                    left: xFor(position),
                    top: lineY,
                    width: isActive ? 18 : 13,
                    height: isActive ? 18 : 13,
                    background: dated ? color : 'transparent',
                    border: `2px solid ${color}`,
                  }}
                />
              )
            })}
            {/* Label for the active event only */}
            {shown && (
              <div
                className="pointer-events-none absolute -translate-x-1/2 whitespace-nowrap rounded-md bg-ink px-2 py-1 text-xs font-medium text-parchment dark:bg-parchment dark:text-ink"
                style={{
                  left: Math.min(Math.max(xFor(positioned.find((p) => p.event.id === shown.id)?.position ?? 0), 70), trackWidth - 70),
                  top: lineY - 44,
                }}
              >
                {shown.title}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between px-4 pb-2 text-xs text-ink-faint dark:text-parchment/50">
            <span>{range ? `From ${range.min}` : 'Undated events'}</span>
            <span className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-ink/60" /> Dated
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-ink/60" /> Undated
              </span>
            </span>
            <span>{range ? `to ${range.max}` : 'in entry order'}</span>
          </div>
        </div>
      </div>

      {selected ? (
        <div className="mt-4 rounded-lg border border-ink/15 bg-parchment-card p-4 dark:border-parchment/15 dark:bg-charcoal-card">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-serif text-xl font-semibold">{selected.title}</h2>
            <span className="rounded-full bg-ink/10 px-2 py-0.5 text-xs dark:bg-parchment/10">{selected.type}</span>
          </div>
          <p className="mt-1 text-sm text-ink-soft dark:text-parchment/70">
            {selected.era || 'No era given'}
            {selected.sortYear !== null && selected.sortYear !== undefined && ` · year ${selected.sortYear}`}
          </p>
          {selected.description && <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{selected.description}</p>}
          {(selected.personIds.length > 0 || selected.placeIds.length > 0) && (
            <p className="mt-2 text-xs text-ink-faint dark:text-parchment/50">
              {selected.personIds.length > 0 && (
                <>
                  People:{' '}
                  {selected.personIds
                    .map((id) => people.find((p) => p.id === id)?.name ?? 'Unknown person')
                    .join(', ')}
                </>
              )}
              {selected.personIds.length > 0 && selected.placeIds.length > 0 && ' · '}
              {selected.placeIds.length > 0 && (
                <>
                  Places:{' '}
                  {selected.placeIds
                    .map((id) => places.find((p) => p.id === id)?.name ?? 'Unknown place')
                    .join(', ')}
                </>
              )}
            </p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
            <SourceLink event={selected} />
            <button type="button" className="text-ink-soft underline dark:text-parchment/70" onClick={() => setSelectedId(null)}>
              Clear selection
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-3 text-sm text-ink-soft dark:text-parchment/70">
          Click a dot to read that event. Solid dots are dated; hollow dots are undated and sit at the end of
          the track in entry order.
        </p>
      )}
    </div>
  )
}
