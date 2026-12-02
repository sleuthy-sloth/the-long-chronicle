// @vitest-environment node
// Feature 2: relationship map graph model — vampire node, alive/gone flags,
// relationship and place-link edges, empty input.
import { beforeEach, describe, expect, it } from 'vitest'
import { resetDb } from '../src/db/database'
import { buildGraph, layoutGraph } from '../src/lib/relationshipMap'
import type { Person, Place, Relationship } from '../src/db/types'
import { newId, nowIso } from '../src/db/types'

beforeEach(async () => {
  await resetDb()
})

function makePerson(overrides: Partial<Person> & { name: string }): Person {
  const now = nowIso()
  return {
    id: newId(),
    chronicleId: 'chronicle-1',
    createdAt: now,
    updatedAt: now,
    status: 'Alive',
    tags: [],
    memoryIds: [],
    journalEntryIds: [],
    ...overrides,
  }
}

function makePlace(overrides: Partial<Place> & { name: string }): Place {
  const now = nowIso()
  return {
    id: newId(),
    chronicleId: 'chronicle-1',
    createdAt: now,
    updatedAt: now,
    personIds: [],
    memoryIds: [],
    journalEntryIds: [],
    ...overrides,
  }
}

function makeRelationship(overrides: Partial<Relationship> & { personId: string }): Relationship {
  const now = nowIso()
  return {
    id: newId(),
    chronicleId: 'chronicle-1',
    createdAt: now,
    updatedAt: now,
    description: 'Owed a debt',
    era: 'late 14th century',
    ...overrides,
  }
}

describe('buildGraph', () => {
  it('always includes the vampire node, even with no people or places', () => {
    const graph = buildGraph([], [], [], 'Mireille')
    expect(graph.nodes).toHaveLength(1)
    expect(graph.nodes[0]).toMatchObject({ id: 'vampire', kind: 'vampire', label: 'Mireille' })
    expect(graph.edges).toHaveLength(0)
  })

  it('adds one node per person and per place', () => {
    const people = [makePerson({ name: 'Anselm the miller' }), makePerson({ name: 'Brigit the ferryman' })]
    const places = [makePlace({ name: 'The mill at the river bend' })]
    const graph = buildGraph(people, [], places, 'Mireille')
    expect(graph.nodes.filter((n) => n.kind === 'person')).toHaveLength(2)
    expect(graph.nodes.filter((n) => n.kind === 'place')).toHaveLength(1)
    expect(graph.nodes.map((n) => n.label)).toContain('Anselm the miller')
    expect(graph.nodes.map((n) => n.label)).toContain('The mill at the river bend')
  })

  it('marks living people alive and the gone as gone, from free-text status', () => {
    const people = [
      makePerson({ name: 'Anselm the miller', status: 'Alive' }),
      makePerson({ name: 'Old Tomas', status: 'Dead' }),
      makePerson({ name: 'A faded face', status: 'Unknown', forgotten: true }),
    ]
    const graph = buildGraph(people, [], [], 'Mireille')
    const byLabel = new Map(graph.nodes.map((n) => [n.label, n]))
    expect(byLabel.get('Anselm the miller')?.alive).toBe(true)
    expect(byLabel.get('Old Tomas')?.alive).toBe(false)
    expect(byLabel.get('Old Tomas')?.status).toBe('Dead')
    // Forgotten counts as gone even with a neutral status.
    expect(byLabel.get('A faded face')?.alive).toBe(false)
  })

  it('turns relationship notes into edges to the vampire, labelled with description and era', () => {
    const person = makePerson({ name: 'Anselm the miller' })
    const rel = makeRelationship({
      personId: person.id,
      description: 'Owed a debt for the mill roof',
      era: 'late 14th century',
    })
    const graph = buildGraph([person], [rel], [], 'Mireille')
    expect(graph.edges).toHaveLength(1)
    expect(graph.edges[0]).toMatchObject({
      from: `person:${person.id}`,
      to: 'vampire',
      kind: 'relationship',
    })
    expect(graph.edges[0].label).toContain('Owed a debt for the mill roof')
    expect(graph.edges[0].label).toContain('late 14th century')
  })

  it('turns place personIds into link edges, and skips unknown ids', () => {
    const person = makePerson({ name: 'Anselm the miller' })
    const place = makePlace({
      name: 'The mill at the river bend',
      personIds: [person.id, 'no-such-person'],
    })
    const graph = buildGraph([person], [], [place], 'Mireille')
    const linkEdges = graph.edges.filter((e) => e.kind === 'link')
    expect(linkEdges).toHaveLength(1)
    expect(linkEdges[0]).toMatchObject({ from: `person:${person.id}`, to: `place:${place.id}` })
    expect(linkEdges[0].label).toBeTruthy()
  })

  it('skips relationship notes for unknown people and never invents nodes', () => {
    const rel = makeRelationship({ personId: 'no-such-person' })
    const graph = buildGraph([], [rel], [], 'Mireille')
    expect(graph.nodes).toHaveLength(1)
    expect(graph.edges).toHaveLength(0)
  })

  it('is deterministic: the same input always yields the same node and edge order', () => {
    const people = [
      makePerson({ name: 'Brigit the ferryman' }),
      makePerson({ name: 'Anselm the miller' }),
    ]
    const places = [makePlace({ name: 'The old toll house' }), makePlace({ name: 'The mill at the river bend' })]
    const first = buildGraph(people, [], places, 'Mireille')
    const second = buildGraph([...people].reverse(), [], [...places].reverse(), 'Mireille')
    expect(second.nodes.map((n) => n.id)).toEqual(first.nodes.map((n) => n.id))
    expect(second.edges.map((e) => e.id)).toEqual(first.edges.map((e) => e.id))
  })
})

describe('layoutGraph', () => {
  it('places the vampire at the centre and people and places on rings around it', () => {
    const people = Array.from({ length: 6 }, (_, i) => makePerson({ name: `Person ${i}` }))
    const places = Array.from({ length: 3 }, (_, i) => makePlace({ name: `Place ${i}` }))
    const layout = layoutGraph(buildGraph(people, [], places, 'Mireille'))
    const vampire = layout.nodes.find((n) => n.kind === 'vampire')
    expect(vampire).toBeTruthy()
    expect(vampire!.x).toBe(layout.width / 2)
    expect(vampire!.y).toBe(layout.height / 2)
    const dist = (n: { x: number; y: number }) =>
      Math.hypot(n.x - layout.width / 2, n.y - layout.height / 2)
    const personDists = layout.nodes.filter((n) => n.kind === 'person').map(dist)
    const placeDists = layout.nodes.filter((n) => n.kind === 'place').map(dist)
    expect(new Set(personDists.map((d) => Math.round(d))).size).toBe(1)
    expect(new Set(placeDists.map((d) => Math.round(d))).size).toBe(1)
    expect(placeDists[0]).toBeGreaterThan(personDists[0])
  })

  it('stays inside its canvas with 25 people and 10 places', () => {
    const people = Array.from({ length: 25 }, (_, i) => makePerson({ name: `Person ${i}` }))
    const places = Array.from({ length: 10 }, (_, i) => makePlace({ name: `Place ${i}` }))
    const layout = layoutGraph(buildGraph(people, [], places, 'Mireille'))
    for (const node of layout.nodes) {
      expect(node.x).toBeGreaterThanOrEqual(0)
      expect(node.x).toBeLessThanOrEqual(layout.width)
      expect(node.y).toBeGreaterThanOrEqual(0)
      expect(node.y).toBeLessThanOrEqual(layout.height)
    }
  })
})
