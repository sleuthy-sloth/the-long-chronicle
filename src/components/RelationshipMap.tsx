// Relationship map — SVG graph of the vampire, the people they have known,
// and the places they have been.
//
// Radial layout (see lib/relationshipMap.ts): the vampire at the centre,
// people in an inner ring, places in an outer ring. Alive people are solid
// oxblood circles; the gone are faded with a dashed outline; places are
// gold diamonds; the vampire is a larger gold disc. Clicking a person or
// place node opens its detail page. Edge labels show the relationship note
// and era; link edges are plain lines.
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { EmptyState } from './ui'
import { buildGraph, layoutGraph, type GraphNode, type PositionedNode } from '../lib/relationshipMap'
import type { Person, Place, Relationship } from '../db/types'

const COLORS = {
  vampireFill: '#a8842c',
  vampireStroke: '#6e1f1f',
  personFill: '#6e1f1f',
  personStroke: '#4a1515',
  goneFill: '#8a7f6d',
  placeFill: '#c9a44a',
  placeStroke: '#a8842c',
  edge: '#8a7f6d',
  edgeLabel: '#5c5347',
  nodeLabel: '#2b241f',
}

interface Props {
  people: readonly Person[]
  relationships: readonly Relationship[]
  places: readonly Place[]
  vampireName: string
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}

export default function RelationshipMap({ people, relationships, places, vampireName }: Props) {
  const navigate = useNavigate()
  const [hoveredId, setHoveredId] = useState<string | null>(null)

  const layout = useMemo(
    () => layoutGraph(buildGraph(people, relationships, places, vampireName)),
    [people, relationships, places, vampireName],
  )

  if (people.length === 0 && places.length === 0) {
    return (
      <EmptyState title="No one and nowhere yet">
        <p>
          Add a person or a place and the map will grow around {vampireName} — people in the inner ring,
          places in the outer one.
        </p>
      </EmptyState>
    )
  }

  const byId = new Map(layout.nodes.map((n) => [n.id, n]))

  function openNode(node: PositionedNode) {
    if (node.kind === 'person' && node.entityId) navigate(`/people/${node.entityId}`)
    else if (node.kind === 'place' && node.entityId) navigate(`/places/${node.entityId}`)
  }

  function nodeShape(node: PositionedNode) {
    const isHovered = hoveredId === node.id
    const common = {
      onClick: () => openNode(node),
      onMouseEnter: () => setHoveredId(node.id),
      onMouseLeave: () => setHoveredId(null),
      style: { cursor: node.kind === 'vampire' ? 'default' : 'pointer' },
    }
    if (node.kind === 'vampire') {
      return (
        <g key={node.id} {...common}>
          <title>{node.label} — the vampire</title>
          <circle cx={node.x} cy={node.y} r={30} fill={COLORS.vampireFill} stroke={COLORS.vampireStroke} strokeWidth={2.5} />
          <text x={node.x} y={node.y + 4} textAnchor="middle" fontSize={13} fontWeight={700} fill="#fffdf7">
            {truncate(node.label, 14)}
          </text>
        </g>
      )
    }
    if (node.kind === 'place') {
      const s = 17
      const points = `${node.x},${node.y - s} ${node.x + s},${node.y} ${node.x},${node.y + s} ${node.x - s},${node.y}`
      return (
        <g key={node.id} {...common}>
          <title>{node.label} — place</title>
          <polygon
            points={points}
            fill={COLORS.placeFill}
            stroke={isHovered ? COLORS.vampireStroke : COLORS.placeStroke}
            strokeWidth={isHovered ? 2.5 : 1.5}
          />
        </g>
      )
    }
    const gone = node.alive === false
    return (
      <g key={node.id} {...common}>
        <title>
          {node.label}
          {node.status ? ` — ${node.status}` : ''}
          {gone ? ' (gone)' : ''}
        </title>
        <circle
          cx={node.x}
          cy={node.y}
          r={17}
          fill={gone ? COLORS.goneFill : COLORS.personFill}
          fillOpacity={gone ? 0.45 : 1}
          stroke={gone ? COLORS.goneFill : isHovered ? COLORS.vampireStroke : COLORS.personStroke}
          strokeWidth={isHovered ? 2.5 : 1.5}
          strokeDasharray={gone ? '4 3' : undefined}
        />
        <text x={node.x} y={node.y + 4} textAnchor="middle" fontSize={11} fontWeight={700} fill="#fffdf7">
          {initials(node.label)}
        </text>
      </g>
    )
  }

  function nodeLabel(node: PositionedNode) {
    if (node.kind === 'vampire') return null
    const dy = node.kind === 'place' ? 32 : 30
    return (
      <text
        key={`${node.id}-label`}
        x={node.x}
        y={node.y + dy}
        textAnchor="middle"
        fontSize={11}
        fill={COLORS.nodeLabel}
        opacity={node.kind === 'person' && node.alive === false ? 0.6 : 1}
        style={{ pointerEvents: 'none' }}
      >
        {truncate(node.label, 20)}
      </text>
    )
  }

  return (
    <div>
      <div className="overflow-x-auto rounded-lg border border-ink/15 bg-parchment-card dark:border-parchment/15 dark:bg-charcoal-card">
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          width={layout.width}
          height={layout.height}
          role="img"
          aria-label={`Relationship map for ${vampireName}: ${people.length} people and ${places.length} places`}
          className="mx-auto block max-w-none"
        >
          {layout.edges.map((edge) => {
            const from = byId.get(edge.from)
            const to = byId.get(edge.to)
            if (!from || !to) return null
            const midX = (from.x + to.x) / 2
            const midY = (from.y + to.y) / 2
            return (
              <g key={edge.id}>
                <line
                  x1={from.x}
                  y1={from.y}
                  x2={to.x}
                  y2={to.y}
                  stroke={COLORS.edge}
                  strokeWidth={edge.kind === 'relationship' ? 1.5 : 1}
                  strokeDasharray={edge.kind === 'link' ? '3 4' : undefined}
                  opacity={0.75}
                />
                {edge.kind === 'relationship' && (
                  <text
                    x={midX}
                    y={midY - 4}
                    textAnchor="middle"
                    fontSize={10}
                    fill={COLORS.edgeLabel}
                    style={{ paintOrder: 'stroke', stroke: '#faf6ee', strokeWidth: 3 }}
                  >
                    {truncate(edge.label, 26)}
                  </text>
                )}
              </g>
            )
          })}
          {layout.nodes.map(nodeShape)}
          {layout.nodes.map(nodeLabel)}
        </svg>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink-soft dark:text-parchment/70" aria-label="Map legend">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-full" style={{ background: COLORS.vampireFill }} /> The vampire
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-full" style={{ background: COLORS.personFill }} /> Living person
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="inline-block h-3 w-3 rounded-full border border-dashed"
            style={{ background: COLORS.goneFill, opacity: 0.45, borderColor: COLORS.goneFill }}
          />{' '}
          Gone
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="inline-block h-3 w-3 rotate-45"
            style={{ background: COLORS.placeFill, border: `1px solid ${COLORS.placeStroke}` }}
          />{' '}
          Place
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-px w-6" style={{ background: COLORS.edge }} /> Relationship note
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="inline-block h-px w-6"
            style={{ background: `repeating-linear-gradient(90deg, ${COLORS.edge} 0 3px, transparent 3px 7px)` }}
          />{' '}
          Linked to a place
        </span>
      </div>
      <p className="mt-2 text-xs text-ink-faint dark:text-parchment/50">
        Click a person or a place to open their page. Gone people are faded — the record keeps them, the
        vampire simply stops meeting them again.
      </p>
    </div>
  )
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}
