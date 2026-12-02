// Character portraits (Feature 1): preview, monogram fallback, and upload.
//
// Images render through blob: object URLs only (the same pattern as
// AttachmentList) — never as HTML — and the URL is revoked when the preview
// unmounts or the portrait changes. Clicking a portrait sets its focal
// point: the spot the cropped preview centres on.
import { useEffect, useRef, useState, type MouseEvent } from 'react'
import type { Portrait, PortraitSubjectType } from '../db/types'
import {
  createPortraitObjectUrl,
  deletePortrait,
  getPortrait,
  monogram as monogramText,
  revokePortraitObjectUrl,
  setPortrait,
  updatePortraitFocal,
} from '../lib/portraits'
import { Button } from './ui'

const SIZE_CLASSES = {
  lg: 'h-40 w-40 text-4xl',
  md: 'h-28 w-28 text-2xl',
  sm: 'h-20 w-20 text-xl',
} as const

export type PortraitSize = keyof typeof SIZE_CLASSES

/** Render one stored portrait, cropped to its focal point. */
export function PortraitImage({
  portrait,
  name,
  size = 'md',
  className = '',
}: {
  portrait: Portrait
  name: string
  size?: PortraitSize
  className?: string
}) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let current: string | null = null
    try {
      current = createPortraitObjectUrl(portrait.data)
      setUrl(current)
    } catch {
      setUrl(null)
    }
    return () => {
      if (current) revokePortraitObjectUrl(current)
    }
  }, [portrait])
  if (!url) return <Monogram name={name} size={size} className={className} />
  return (
    <img
      src={url}
      alt={`Portrait of ${name}`}
      className={`${SIZE_CLASSES[size]} shrink-0 rounded-full border-2 border-gold/60 object-cover ${className}`}
      style={{ objectPosition: `${portrait.focalX * 100}% ${portrait.focalY * 100}%` }}
    />
  )
}

/** Wax-seal-style monogram shown when no portrait is set. */
export function Monogram({
  name,
  size = 'md',
  className = '',
}: {
  name: string
  size?: PortraitSize
  className?: string
}) {
  return (
    <span
      aria-hidden="true"
      title={name}
      className={`${SIZE_CLASSES[size]} flex shrink-0 select-none items-center justify-center rounded-full bg-oxblood font-serif font-bold text-white ring-2 ring-gold/70 ${className}`}
    >
      {monogramText(name) || '?'}
    </span>
  )
}

export interface PortraitUploaderProps {
  chronicleId: string
  subjectType: PortraitSubjectType
  subjectId: string
  /** Name shown in the monogram fallback and the image alt text. */
  name: string
  size?: PortraitSize
  /** Shown while this subject has no portrait of its own (e.g. the
   *  chronicle's main portrait behind a snapshot). Read-only: clicking it
   *  does not set a focal point. */
  fallbackPortrait?: Portrait | null
  onPortraitChange?: (portrait: Portrait | null) => void
}

/**
 * A portrait with its upload/remove controls. Loads the subject's portrait
 * on mount; uploading replaces it, removing clears it back to the monogram
 * (or the fallback portrait). Clicking the portrait sets the focal point.
 */
export function PortraitUploader({
  chronicleId,
  subjectType,
  subjectId,
  name,
  size = 'md',
  fallbackPortrait = null,
  onPortraitChange,
}: PortraitUploaderProps) {
  const [portrait, setPortraitRow] = useState<Portrait | null>(null)
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void getPortrait(chronicleId, subjectType, subjectId)
      .then((row) => {
        if (!cancelled) setPortraitRow(row ?? null)
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load the portrait.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [chronicleId, subjectType, subjectId])

  async function handleFile(files: FileList | null) {
    const file = files?.[0]
    if (!file) return
    setError(null)
    setNotice(null)
    setUploading(true)
    try {
      const row = await setPortrait(chronicleId, subjectType, subjectId, file)
      setPortraitRow(row)
      setNotice('Portrait set.')
      onPortraitChange?.(row)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not set the portrait.')
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  async function handlePreviewClick(e: MouseEvent<HTMLDivElement>) {
    if (!portrait) return
    const rect = e.currentTarget.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    const focalX = (e.clientX - rect.left) / rect.width
    const focalY = (e.clientY - rect.top) / rect.height
    try {
      const row = await updatePortraitFocal(portrait.id, focalX, focalY)
      setPortraitRow(row)
      onPortraitChange?.(row)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not set the focal point.')
    }
  }

  async function handleRemove() {
    if (!portrait) return
    setError(null)
    try {
      await deletePortrait(portrait.id)
      setPortraitRow(null)
      setNotice('Portrait removed.')
      onPortraitChange?.(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove the portrait.')
    }
  }

  const shown = portrait ?? fallbackPortrait
  return (
    <div className="flex flex-wrap items-start gap-4">
      {loading ? (
        <span className={`${SIZE_CLASSES[size]} flex shrink-0 items-center justify-center rounded-full border border-ink/15 text-xs text-ink-faint dark:border-parchment/15 dark:text-parchment/50`}>
          Loading…
        </span>
      ) : portrait ? (
        <div
          role="button"
          tabIndex={0}
          title="Click to set the focal point — the preview centres on it"
          onClick={(e) => void handlePreviewClick(e)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              fileInputRef.current?.click()
            }
          }}
          className="cursor-crosshair"
        >
          <PortraitImage portrait={portrait} name={name} size={size} />
        </div>
      ) : shown ? (
        <PortraitImage portrait={shown} name={name} size={size} />
      ) : (
        <Monogram name={name} size={size} />
      )}
      <div className="min-w-0">
        <div className="flex flex-wrap gap-2">
          <label className="inline-block cursor-pointer rounded border border-ink/30 px-3 py-1.5 text-sm font-semibold">
            {uploading ? 'Setting…' : portrait ? 'Change portrait…' : 'Set a portrait…'}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="sr-only"
              disabled={uploading}
              onChange={(e) => void handleFile(e.target.files)}
            />
          </label>
          {portrait && (
            <Button size="sm" variant="ghost" onClick={() => void handleRemove()} disabled={uploading}>
              Remove
            </Button>
          )}
        </div>
        {portrait ? (
          <p className="mt-2 text-xs text-ink-faint dark:text-parchment/50">
            Click the portrait to set its focal point — the preview centres on that spot.
          </p>
        ) : fallbackPortrait ? (
          <p className="mt-2 text-xs text-ink-faint dark:text-parchment/50">
            Showing the chronicle portrait for now — set one here to give this its own face.
          </p>
        ) : (
          <p className="mt-2 text-xs text-ink-faint dark:text-parchment/50">
            No portrait yet — the monogram stands in until one is set.
          </p>
        )}
        {error && (
          <p role="alert" className="mt-2 text-sm font-semibold text-oxblood">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="mt-2 text-sm text-ink-soft dark:text-parchment/70">
            {notice}
          </p>
        )}
      </div>
    </div>
  )
}
