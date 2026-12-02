// TagInput: a small chip editor for one record's tags.
//
// Shows existing tags as removable chips; type a new one and press Enter
// or comma (or blur) to add it. Input is normalized through parseTagInput,
// so casing, '#' prefixes and stray spaces never create near-duplicate tags.
import { useState } from 'react'
import { normalizeTag } from '../lib/tags'

export interface TagInputProps {
  value: string[]
  onChange: (tags: string[]) => void
  /** Accessible label for the text input. Defaults to "Tags". */
  label?: string
  placeholder?: string
  id?: string
}

export default function TagInput({ value, onChange, label = 'Tags', placeholder = 'Add a tag…', id }: TagInputProps) {
  const [draft, setDraft] = useState('')
  const inputId = id ?? 'tag-input'

  function commit(text: string) {
    const tag = normalizeTag(text)
    if (!tag) return
    if (!value.includes(tag)) onChange([...value, tag])
  }

  function commitDraft() {
    if (!draft.trim()) return
    commit(draft)
    setDraft('')
  }

  function remove(tag: string) {
    onChange(value.filter((t) => t !== tag))
  }

  return (
    <div>
      <label htmlFor={inputId} className="block text-sm font-semibold">
        {label}
      </label>
      <div className="mt-1 flex flex-wrap items-center gap-1.5 rounded border border-ink/25 bg-white/70 px-2 py-1.5 dark:border-gold/30 dark:bg-charcoal-panel">
        {value.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 rounded-full bg-parchment-deep px-2 py-0.5 text-xs dark:bg-charcoal-panel"
          >
            {tag}
            <button
              type="button"
              onClick={() => remove(tag)}
              aria-label={`Remove tag ${tag}`}
              className="rounded-full px-0.5 font-bold text-ink-faint hover:text-oxblood dark:text-parchment/60"
            >
              ×
            </button>
          </span>
        ))}
        <input
          id={inputId}
          type="text"
          value={draft}
          onChange={(e) => {
            const next = e.target.value
            // A typed comma finishes the tag, like Enter does.
            if (next.includes(',')) {
              const [head, ...rest] = next.split(',')
              commit(head)
              setDraft(rest.join(',').trimStart())
            } else {
              setDraft(next)
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault()
              commitDraft()
            } else if (e.key === 'Backspace' && !draft && value.length > 0) {
              remove(value[value.length - 1])
            }
          }}
          onBlur={commitDraft}
          placeholder={value.length === 0 ? placeholder : ''}
          aria-label={label}
          className="min-w-24 flex-1 bg-transparent px-1 py-1 text-sm outline-none"
        />
      </div>
      <p className="mt-1 text-xs text-ink-faint dark:text-parchment/60">
        Press Enter or comma to add a tag.
      </p>
    </div>
  )
}
