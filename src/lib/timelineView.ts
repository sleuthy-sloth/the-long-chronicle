// Visual timeline (Features: chart view) — pure functions, no Dexie, no DOM.
//
// Dates in this app are free text ("late 14th century", "around 1410").
// A TimelineEvent may carry an exact numeric sortYear; when it does not,
// we try to read an approximate year out of the era text — a 4-digit year,
// a century ("late 14th century" -> ~1385), or a decade ("the 1300s" ->
// ~1350). Anything vaguer never crashes and never gets a fake exact date:
// it keeps its era-group order (createdAt within its group) and is placed
// at the end of the track, in that order.

import { parseYear } from './age'
import type { TimelineEvent } from '../db/types'

const CENTURY_RE = /\b(\d{1,2})(?:st|nd|rd|th)\s+century\b/i
const DECADE_RE = /\b(\d{2})00s\b/
const MODIFIER_RE = /\b(early|mid|middle|late)\b/i

function centuryApprox(century: number, modifier: string | null): number {
  const base = (century - 1) * 100
  switch (modifier) {
    case 'early':
      return base + 15
    case 'mid':
    case 'middle':
      return base + 50
    case 'late':
      return base + 85
    default:
      return base + 50
  }
}

/**
 * Best-effort approximate year for an event: its numeric sortYear when
 * present, else a year read from the era text. Returns null when neither
 * yields a number — the caller must not invent one.
 */
export function approximateYear(event: Pick<TimelineEvent, 'sortYear' | 'era'>): number | null {
  if (event.sortYear !== null && event.sortYear !== undefined) return event.sortYear
  const era = event.era ?? ''
  const exact = parseYear(era)
  if (exact !== null) return exact
  const centuryMatch = CENTURY_RE.exec(era)
  if (centuryMatch) {
    const century = Number(centuryMatch[1])
    if (Number.isFinite(century) && century >= 1 && century <= 30) {
      const modifier = MODIFIER_RE.exec(era)?.[1]?.toLowerCase() ?? null
      return centuryApprox(century, modifier)
    }
  }
  const decadeMatch = DECADE_RE.exec(era)
  if (decadeMatch) {
    const century = Number(decadeMatch[1])
    if (Number.isFinite(century) && century >= 1 && century <= 29) {
      return century * 100 + 50
    }
  }
  return null
}

/** The century (1-based) a year falls in: 1385 -> 14, 1410 -> 15. */
export function centuryOfYear(year: number): number {
  return Math.floor((year - 1) / 100) + 1
}

export function ordinal(n: number): string {
  const mod100 = n % 100
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`
  switch (n % 10) {
    case 1:
      return `${n}st`
    case 2:
      return `${n}nd`
    case 3:
      return `${n}rd`
    default:
      return `${n}th`
  }
}

export interface CenturyGroup {
  /** Null for the undated group (no year could be read from any event). */
  century: number | null
  label: string
  events: TimelineEvent[]
}

function compareWithinGroup(a: TimelineEvent, b: TimelineEvent): number {
  const aYear = approximateYear(a)
  const bYear = approximateYear(b)
  if (aYear !== null && bYear !== null && aYear !== bYear) return aYear - bYear
  const byCreated = a.createdAt.localeCompare(b.createdAt)
  if (byCreated !== 0) return byCreated
  const byTitle = a.title.localeCompare(b.title)
  return byTitle !== 0 ? byTitle : 0
}

/**
 * Group events by century, dated groups first in ascending order, then
 * the undated group. Within a group events are ordered by approximate
 * year, then by entry order (createdAt). Input is never mutated.
 */
export function groupEventsByCentury(events: readonly TimelineEvent[]): CenturyGroup[] {
  const groups = new Map<number | 'undated', TimelineEvent[]>()
  for (const event of events) {
    const year = approximateYear(event)
    const key = year === null ? 'undated' : centuryOfYear(year)
    const list = groups.get(key)
    if (list) list.push(event)
    else groups.set(key, [event])
  }
  const dated: CenturyGroup[] = [...groups.entries()]
    .filter(([key]) => key !== 'undated')
    .sort(([a], [b]) => (a as number) - (b as number))
    .map(([century, list]) => ({
      century: century as number,
      label: `${ordinal(century as number)} century`,
      events: [...list].sort(compareWithinGroup),
    }))
  const undated = groups.get('undated')
  if (undated) {
    dated.push({ century: null, label: 'Undated', events: [...undated].sort(compareWithinGroup) })
  }
  return dated
}

// ---------------------------------------------------------------------------
// Positions along a 0..1 track
// ---------------------------------------------------------------------------

export interface YearRange {
  min: number
  max: number
}

/** The numeric span covered by the dated events, or null when none are dated. */
export function yearRange(events: readonly TimelineEvent[]): YearRange | null {
  let min: number | null = null
  let max: number | null = null
  for (const event of events) {
    const year = approximateYear(event)
    if (year === null) continue
    if (min === null || year < min) min = year
    if (max === null || year > max) max = year
  }
  return min === null || max === null ? null : { min, max }
}

/**
 * Position of one event on a 0..1 track spanning `range`: its approximate
 * year mapped linearly into the range. Returns null for undated events —
 * they have no honest numeric position, and positionEvents places them
 * separately. A zero-width range centres the event at 0.5.
 */
export function eventPosition(event: Pick<TimelineEvent, 'sortYear' | 'era'>, range: YearRange): number | null {
  const year = approximateYear(event)
  if (year === null) return null
  if (range.max === range.min) return 0.5
  return Math.min(1, Math.max(0, (year - range.min) / (range.max - range.min)))
}

export interface PositionedEvent {
  event: TimelineEvent
  /** 0..1 along the track. */
  position: number
  /** True when the position is exact (from a year); false when placed by fallback order. */
  dated: boolean
}

/**
 * Position every event on a 0..1 track. Dated events sit at their year;
 * undated events keep their era-group order (createdAt within the group)
 * and are spread evenly across the final stretch of the track, after the
 * last dated event — or across the whole track when nothing is dated.
 * Never throws, never mutates its input.
 */
export function positionEvents(events: readonly TimelineEvent[]): PositionedEvent[] {
  const range = yearRange(events)
  const dated = range !== null
  const undated = groupEventsByCentury(events).find((g) => g.century === null)?.events ?? []
  const undatedOrder = new Map(undated.map((e, i) => [e.id, i]))
  const undatedCount = undated.length

  return [...events].map((event) => {
    const numeric = range ? eventPosition(event, range) : null
    if (numeric !== null) {
      // Leave the last 10% of the track for undated events when any exist.
      return { event, position: undatedCount > 0 ? numeric * 0.9 : numeric, dated: true }
    }
    const index = undatedOrder.get(event.id) ?? 0
    if (undatedCount <= 1) return { event, position: dated ? 0.95 : 0.5, dated: false }
    if (!dated) {
      // Nothing dated: spread across the whole track in entry order.
      return { event, position: index / (undatedCount - 1), dated: false }
    }
    // Dated events exist: spread across the final 10% of the track.
    return { event, position: 0.9 + (index / (undatedCount - 1)) * 0.1, dated: false }
  })
}

export interface EraMarker {
  year: number
  label: string
}

/**
 * One marker per century boundary inside the dated span, e.g. the 15th
 * century gets a marker at 1400 labelled "15th century". Empty when
 * nothing is dated.
 */
export function eraMarkers(events: readonly TimelineEvent[]): EraMarker[] {
  const range = yearRange(events)
  if (!range) return []
  const markers: EraMarker[] = []
  const firstCentury = centuryOfYear(range.min)
  const lastCentury = centuryOfYear(range.max)
  for (let century = firstCentury; century <= lastCentury; century++) {
    const year = (century - 1) * 100
    if (year < range.min && century !== firstCentury) continue
    markers.push({ year: Math.max(year, range.min), label: `${ordinal(century)} century` })
  }
  return markers
}
