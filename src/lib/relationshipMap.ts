// Relationship map (Features: relationship graph) — pure functions, no Dexie, no DOM.
//
// One node per person, one per place, and one central node for the vampire.
// Edges come from relationship-history notes (person -> vampire) and from
// person/place links (a place's personIds). The model is deterministic:
// inputs are sorted by name before any node or edge is emitted, so the
// same chronicle always draws the same map.

import { isMortalGone } from './mortals'
import type { Person, Place, Relationship } from '../db/types'

export type GraphNodeKind = 'vampire' | 'person' | 'place'

export interface GraphNode {
  /** Prefixed id: "vampire", "person:<id>", "place:<id>". */
  id: string
  kind: GraphNodeKind
  label: string
  /** The underlying person/place id, for navigation. Undefined for the vampire. */
  entityId?: string
  /** People only: false when the mortal is gone (see mortals.ts). */
  alive?: boolean
  /** People only: the free-text status as recorded. */
  status?: string
}

export type GraphEdgeKind = 'relationship' | 'link'

export interface GraphEdge {
  id: string
  from: string
  to: string
  label: string
  kind: GraphEdgeKind
}

export interface RelationshipGraph {
  nodes: GraphNode[]
  edges: GraphEdge[]
}

const MAX_EDGE_LABEL = 64

function shortLabel(text: string): string {
  const trimmed = text.trim()
  return trimmed.length > MAX_EDGE_LABEL ? `${trimmed.slice(0, MAX_EDGE_LABEL - 1).trimEnd()}…` : trimmed
}

function byName<T extends { name: string }>(a: T, b: T): number {
  return a.name.localeCompare(b.name)
}

/**
 * Build the graph. The vampire node is always present, even for an empty
 * chronicle. People and places with no links still appear as lone nodes.
 * Unknown person/place ids in relationships or links are skipped, never
 * turned into phantom nodes.
 */
export function buildGraph(
  people: readonly Person[],
  relationships: readonly Relationship[],
  places: readonly Place[],
  vampireName: string,
): RelationshipGraph {
  const nodes: GraphNode[] = [{ id: 'vampire', kind: 'vampire', label: vampireName.trim() || 'The vampire' }]
  const edges: GraphEdge[] = []

  const sortedPeople = [...people].sort(byName)
  const sortedPlaces = [...places].sort(byName)
  const personById = new Map(sortedPeople.map((p) => [p.id, p]))

  for (const person of sortedPeople) {
    nodes.push({
      id: `person:${person.id}`,
      kind: 'person',
      label: person.name,
      entityId: person.id,
      alive: !isMortalGone(person),
      status: person.status,
    })
  }
  for (const place of sortedPlaces) {
    nodes.push({ id: `place:${place.id}`, kind: 'place', label: place.name, entityId: place.id })
  }

  const seenEdges = new Set<string>()
  const addEdge = (from: string, to: string, label: string, kind: GraphEdgeKind) => {
    const key = `${kind}|${from}|${to}|${label}`
    if (seenEdges.has(key)) return
    seenEdges.add(key)
    edges.push({ id: `edge-${edges.length}`, from, to, label, kind })
  }

  // Relationship-history notes: person -> vampire, labelled with the note
  // and the era it was written in.
  const sortedRelationships = [...relationships].sort(
    (a, b) =>
      a.personId.localeCompare(b.personId) ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.description.localeCompare(b.description),
  )
  for (const rel of sortedRelationships) {
    if (!personById.has(rel.personId)) continue
    const era = rel.era.trim()
    const label = era ? `${rel.description.trim()} (${era})` : rel.description.trim()
    if (!label) continue
    addEdge(`person:${rel.personId}`, 'vampire', shortLabel(label), 'relationship')
  }

  // Person/place links: a place names the people tied to it.
  for (const place of sortedPlaces) {
    for (const personId of place.personIds ?? []) {
      if (!personById.has(personId)) continue
      addEdge(`person:${personId}`, `place:${place.id}`, 'linked to', 'link')
    }
  }

  return { nodes, edges }
}

// ---------------------------------------------------------------------------
// Deterministic radial layout
// ---------------------------------------------------------------------------
//
// The vampire sits at the centre, people form an inner ring, places an
// outer ring. Ring radii grow with the node count so labels keep breathing
// room even past 20 nodes. Angles are evenly spaced from the top, so the
// same graph always lands in the same places.

export interface PositionedNode extends GraphNode {
  x: number
  y: number
}

export interface GraphLayout {
  nodes: PositionedNode[]
  edges: GraphEdge[]
  width: number
  height: number
}

const MIN_WIDTH = 720
const MIN_HEIGHT = 520
const NODE_SPACING = 46
const LABEL_MARGIN = 110

export function layoutGraph(graph: RelationshipGraph): GraphLayout {
  const people = graph.nodes.filter((n) => n.kind === 'person')
  const places = graph.nodes.filter((n) => n.kind === 'place')
  const vampire = graph.nodes.find((n) => n.kind === 'vampire')

  const innerRadius = Math.max(150, (people.length * NODE_SPACING) / (2 * Math.PI))
  const outerRadius = Math.max(innerRadius + 130, (places.length * NODE_SPACING) / (2 * Math.PI))
  const radius = outerRadius + LABEL_MARGIN
  const width = Math.max(MIN_WIDTH, Math.ceil(radius * 2))
  const height = Math.max(MIN_HEIGHT, Math.ceil(radius * 2))
  const cx = width / 2
  const cy = height / 2

  const positioned: PositionedNode[] = []
  if (vampire) positioned.push({ ...vampire, x: cx, y: cy })

  const ring = (items: GraphNode[], r: number, offset: number) => {
    items.forEach((node, i) => {
      const angle = -Math.PI / 2 + offset + (i / Math.max(items.length, 1)) * 2 * Math.PI
      positioned.push({ ...node, x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) })
    })
  }
  ring(people, innerRadius, 0)
  // Offset the outer ring by half a step so places sit between people.
  ring(places, outerRadius, places.length > 0 ? Math.PI / Math.max(places.length, 1) : 0)

  // Preserve a stable order: vampire first, then people, then places.
  const order = new Map(graph.nodes.map((n, i) => [n.id, i]))
  positioned.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))

  return { nodes: positioned, edges: graph.edges, width, height }
}
