// @vitest-environment node
// Feature 3: visual timeline — grouping by century, position computation
// (sortYear, era-text parsing, fallback ordering), unparseable eras.
import { beforeEach, describe, expect, it } from 'vitest'
import { resetDb } from '../src/db/database'
import {
  approximateYear,
  eraMarkers,
  eventPosition,
  groupEventsByCentury,
  positionEvents,
  yearRange,
} from '../src/lib/timelineView'
import type { TimelineEvent } from '../src/db/types'
import { newId, nowIso } from '../src/db/types'

beforeEach(async () => {
  await resetDb()
})

let counter = 0
function makeEvent(overrides: Partial<TimelineEvent> & { title: string; era: string }): TimelineEvent {
  counter += 1
  const now = nowIso()
  return {
    id: `event-${counter}-${newId()}`,
    chronicleId: 'chronicle-1',
    createdAt: `2026-01-01T00:00:${String(counter).padStart(2, '0')}.000Z`,
    updatedAt: now,
    type: 'custom',
    personIds: [],
    placeIds: [],
    ...overrides,
  }
}

describe('approximateYear', () => {
  it('prefers sortYear when present', () => {
    expect(approximateYear({ sortYear: 1410, era: 'late 14th century' })).toBe(1410)
  })

  it('reads a 4-digit year out of the era text', () => {
    expect(approximateYear({ sortYear: null, era: 'around 1410' })).toBe(1410)
    expect(approximateYear({ sortYear: undefined, era: 'the winter of 1348, the plague year' })).toBe(1348)
  })

  it('approximates a century, with early/mid/late shifting the estimate', () => {
    expect(approximateYear({ era: '14th century' })).toBe(1350)
    expect(approximateYear({ era: 'early 15th century' })).toBe(1415)
    expect(approximateYear({ era: 'mid 15th century' })).toBe(1450)
    expect(approximateYear({ era: 'late 14th century' })).toBe(1385)
  })

  it('approximates a decade like "the 1300s"', () => {
    expect(approximateYear({ era: 'the 1300s' })).toBe(1350)
  })

  it('returns null for unparseable eras and never throws', () => {
    for (const era of ['', 'the winter the river froze', 'sometime after the fire', 'a long while later']) {
      expect(() => approximateYear({ era })).not.toThrow()
      expect(approximateYear({ era })).toBeNull()
    }
    expect(approximateYear({ era: undefined as unknown as string })).toBeNull()
  })
})

describe('groupEventsByCentury', () => {
  it('groups by century in ascending order, undated last', () => {
    const events = [
      makeEvent({ title: 'The mill burns', era: 'around 1410', sortYear: 1410 }),
      makeEvent({ title: 'Arrival in Dunmere', era: 'late 14th century' }),
      makeEvent({ title: 'A quiet winter', era: 'the winter the river froze' }),
      makeEvent({ title: 'The toll house opens', era: 'early 15th century' }),
    ]
    const groups = groupEventsByCentury(events)
    expect(groups.map((g) => g.label)).toEqual(['14th century', '15th century', 'Undated'])
    expect(groups[0].events.map((e) => e.title)).toEqual(['Arrival in Dunmere'])
    expect(groups[1].events.map((e) => e.title)).toEqual(['The mill burns', 'The toll house opens'])
    expect(groups[2].events.map((e) => e.title)).toEqual(['A quiet winter'])
    expect(groups[2].century).toBeNull()
  })

  it('orders within a group by approximate year, then by entry order', () => {
    const first = makeEvent({ title: 'First snow', era: 'early 15th century' })
    const second = makeEvent({ title: 'Second snow', era: 'late 15th century' })
    const groups = groupEventsByCentury([second, first])
    expect(groups).toHaveLength(1)
    expect(groups[0].events.map((e) => e.title)).toEqual(['First snow', 'Second snow'])
  })

  it('does not mutate its input', () => {
    const events = [
      makeEvent({ title: 'B', era: 'around 1500', sortYear: 1500 }),
      makeEvent({ title: 'A', era: 'around 1400', sortYear: 1400 }),
    ]
    const before = [...events]
    groupEventsByCentury(events)
    expect(events).toEqual(before)
  })
})

describe('eventPosition and positionEvents', () => {
  it('maps sortYear linearly into the range', () => {
    const range = { min: 1400, max: 1500 }
    expect(eventPosition({ sortYear: 1400, era: '' }, range)).toBe(0)
    expect(eventPosition({ sortYear: 1450, era: '' }, range)).toBe(0.5)
    expect(eventPosition({ sortYear: 1500, era: '' }, range)).toBe(1)
  })

  it('uses the era-text approximation when there is no sortYear', () => {
    const range = { min: 1300, max: 1400 }
    expect(eventPosition({ sortYear: null, era: 'late 14th century' }, range)).toBeCloseTo(0.85)
  })

  it('returns null for undated events and centres a zero-width range', () => {
    expect(eventPosition({ sortYear: null, era: 'the winter the river froze' }, { min: 1400, max: 1500 })).toBeNull()
    expect(eventPosition({ sortYear: 1410, era: '' }, { min: 1410, max: 1410 })).toBe(0.5)
  })

  it('places undated events after the dated ones, in entry order', () => {
    const dated = makeEvent({ title: 'The mill burns', era: 'around 1410', sortYear: 1410 })
    const undatedA = makeEvent({ title: 'A rumour', era: 'sometime after the fire' })
    const undatedB = makeEvent({ title: 'A second rumour', era: 'a long while later' })
    const positioned = positionEvents([undatedB, dated, undatedA])
    const byTitle = new Map(positioned.map((p) => [p.event.title, p]))
    expect(byTitle.get('The mill burns')?.dated).toBe(true)
    expect(byTitle.get('The mill burns')?.position).toBeLessThan(0.9)
    expect(byTitle.get('A rumour')?.dated).toBe(false)
    expect(byTitle.get('A second rumour')?.dated).toBe(false)
    // Entry order preserved in the fallback stretch.
    expect(byTitle.get('A rumour')!.position).toBeLessThan(byTitle.get('A second rumour')!.position)
    expect(byTitle.get('A second rumour')!.position).toBeLessThanOrEqual(1)
    for (const p of positioned) {
      expect(p.position).toBeGreaterThanOrEqual(0)
      expect(p.position).toBeLessThanOrEqual(1)
    }
  })

  it('spreads undated events across the track when nothing is dated', () => {
    const a = makeEvent({ title: 'A rumour', era: 'sometime after the fire' })
    const b = makeEvent({ title: 'A second rumour', era: 'a long while later' })
    const positioned = positionEvents([a, b])
    expect(positioned.map((p) => p.position)).toEqual([0, 1])
    expect(positioned.every((p) => p.dated === false)).toBe(true)
  })

  it('never crashes on unparseable eras', () => {
    const events = [
      makeEvent({ title: 'A', era: '???' }),
      makeEvent({ title: 'B', era: '' }),
      makeEvent({ title: 'C', era: 'the 99th century of nothing' }),
    ]
    expect(() => groupEventsByCentury(events)).not.toThrow()
    expect(() => positionEvents(events)).not.toThrow()
    expect(() => eraMarkers(events)).not.toThrow()
    expect(() => yearRange(events)).not.toThrow()
    expect(yearRange(events)).toBeNull()
    expect(eraMarkers(events)).toEqual([])
  })
})

describe('eraMarkers', () => {
  it('emits one marker per century in the dated span', () => {
    const events = [
      makeEvent({ title: 'Arrival in Dunmere', era: 'late 14th century' }),
      makeEvent({ title: 'The mill burns', era: 'around 1410', sortYear: 1410 }),
      makeEvent({ title: 'A new road', era: 'around 1520', sortYear: 1520 }),
    ]
    const markers = eraMarkers(events)
    expect(markers.map((m) => m.label)).toEqual(['14th century', '15th century', '16th century'])
    expect(markers[0].year).toBe(1385)
    expect(markers[1].year).toBe(1400)
    expect(markers[2].year).toBe(1500)
  })
})
