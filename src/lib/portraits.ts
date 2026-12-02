// Feature 1 — Character portraits.
//
// One portrait image per subject: the chronicle itself (the vampire), a
// person, or a character snapshot (one era's face). The image bytes live in
// IndexedDB as a Blob on the `portraits` table (Dexie v5), downscaled to at
// most 1024px on the longest side; backups carry them as base64 (see
// src/lib/export.ts `PortraitExport`), reusing the attachments base64
// helpers. Setting a portrait replaces any existing one for that subject.
//
// Security: portraits are the user's own images, rendered only through
// object URLs on <img> (see src/components/Portrait.tsx) — never injected
// as HTML — and the book export embeds them as data: URLs in an <img> src,
// never as markup.
import { db } from '../db/database'
import { portraitSchema } from '../db/validation'
import { newId, nowIso } from '../db/types'
import type { ID, Portrait, PortraitSubjectType } from '../db/types'
import {
  base64ToBytes,
  bytesToBase64,
  createAttachmentObjectUrl,
  isValidBase64,
  revokeAttachmentObjectUrl,
} from './attachments'
import type { PortraitExport } from './export'

/** Longest side of a stored portrait, in pixels. */
export const MAX_PORTRAIT_DIMENSION = 1024

// --- pure helpers ------------------------------------------------------------

/**
 * Target dimensions for an image scaled to fit within `max` on its longest
 * side. Never upscales: an image already smaller than `max` keeps its size.
 */
export function downscaleDimensions(
  width: number,
  height: number,
  max = MAX_PORTRAIT_DIMENSION,
): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('That image has no usable size, so it cannot be used as a portrait.')
  }
  const longest = Math.max(width, height)
  if (longest <= max) return { width, height }
  const scale = max / longest
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

/**
 * Initials for the monogram fallback: the first letter of each of the first
 * two words, uppercased. "Mireille" → "M", "Anselm the miller" → "AT".
 */
export function monogram(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  return words
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('')
}

// --- browser-only downscaling -------------------------------------------------

function isCanvasAvailable(): boolean {
  try {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return false
    const canvas = document.createElement('canvas')
    return canvas.getContext?.('2d') != null
  } catch {
    return false
  }
}

/**
 * Downscale an image to at most `max` on its longest side (never upscales),
 * returning a Blob in the original mime type (quality 0.85 for JPEG).
 * Browser-only: throws a plain-language error where canvas is unavailable
 * (for example in Node or a unit test) instead of failing obscurely.
 */
export async function downscaleImage(blob: Blob, max = MAX_PORTRAIT_DIMENSION): Promise<Blob> {
  if (!blob.type || !blob.type.toLowerCase().startsWith('image/')) {
    throw new Error('That file is not an image, so it cannot be used as a portrait.')
  }
  if (!isCanvasAvailable()) {
    throw new Error(
      'Portrait resizing needs a browser — image resizing is not available in this environment.',
    )
  }
  let source: ImageBitmap | HTMLImageElement
  let bitmap: ImageBitmap | null = null
  if (typeof createImageBitmap === 'function') {
    bitmap = await createImageBitmap(blob)
    source = bitmap
  } else {
    const url = URL.createObjectURL(blob)
    try {
      source = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image()
        img.onload = () => resolve(img)
        img.onerror = () => reject(new Error('That image could not be read. Try a different file.'))
        img.src = url
      })
    } finally {
      URL.revokeObjectURL(url)
    }
  }
  try {
    const naturalWidth = source.width
    const naturalHeight = source.height
    const target = downscaleDimensions(naturalWidth, naturalHeight, max)
    const canvas = document.createElement('canvas')
    canvas.width = target.width
    canvas.height = target.height
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new Error('Portrait resizing needs a browser — image resizing is not available in this environment.')
    }
    ctx.drawImage(source, 0, 0, target.width, target.height)
    const mimeType = blob.type
    const quality = mimeType === 'image/jpeg' || mimeType === 'image/webp' ? 0.85 : undefined
    const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mimeType, quality))
    if (!out) throw new Error('That image could not be resized. Try a different file.')
    return out
  } finally {
    bitmap?.close()
  }
}

// --- backup shape ------------------------------------------------------------

/** A stored portrait as it appears in a JSON backup: bytes as base64. */
export async function portraitToExport(portrait: Portrait): Promise<PortraitExport> {
  const bytes = new Uint8Array(await portrait.data.arrayBuffer())
  return {
    id: portrait.id,
    chronicleId: portrait.chronicleId,
    subjectType: portrait.subjectType,
    subjectId: portrait.subjectId,
    fileName: portrait.fileName,
    mimeType: portrait.mimeType,
    sizeBytes: portrait.data.size,
    dataBase64: bytesToBase64(bytes),
    focalX: portrait.focalX,
    focalY: portrait.focalY,
    createdAt: portrait.createdAt,
    updatedAt: portrait.updatedAt,
  }
}

/**
 * Restore a stored portrait from a backup row. The byte count is recomputed
 * from the decoded bytes — the backup's sizeBytes is never trusted.
 * Throws a plain Error when the base64 does not decode cleanly.
 */
export async function portraitFromExport(row: PortraitExport): Promise<Portrait> {
  if (!isValidBase64(row.dataBase64)) {
    throw new Error(
      `Portrait "${row.fileName}" has file data that is not valid base64, so it was skipped.`,
    )
  }
  const bytes = base64ToBytes(row.dataBase64)
  const blob = new Blob([bytes], { type: row.mimeType })
  return portraitSchema.parse({
    id: row.id,
    chronicleId: row.chronicleId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    subjectType: row.subjectType,
    subjectId: row.subjectId,
    fileName: row.fileName,
    mimeType: row.mimeType,
    sizeBytes: blob.size,
    data: blob,
    focalX: row.focalX ?? 0.5,
    focalY: row.focalY ?? 0.5,
  })
}

// --- CRUD --------------------------------------------------------------------

/**
 * Set the portrait for one subject, replacing any existing portrait for
 * that subject (the focal point carries over to the new image). The image
 * is downscaled in the browser; where resizing is unavailable (unit tests,
 * non-browser environments) the original bytes are stored unchanged.
 * Throws a plain-language error for non-image files.
 */
export async function setPortrait(
  chronicleId: ID,
  subjectType: PortraitSubjectType,
  subjectId: ID,
  file: File | Blob,
): Promise<Portrait> {
  if (!file.type || !file.type.toLowerCase().startsWith('image/')) {
    throw new Error('Portraits must be image files — pick a JPG, PNG, or similar image.')
  }
  // Downscale only where a canvas exists; otherwise keep the original bytes.
  const data = isCanvasAvailable() ? await downscaleImage(file) : file
  const now = nowIso()
  const fileName = (file instanceof File && file.name ? file.name : '') || 'portrait'
  const existing = await getPortrait(chronicleId, subjectType, subjectId)
  const record = portraitSchema.parse({
    id: existing?.id ?? newId(),
    chronicleId,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    subjectType,
    subjectId,
    fileName: fileName.slice(0, 255),
    mimeType: file.type.slice(0, 200),
    sizeBytes: data.size,
    data,
    focalX: existing?.focalX ?? 0.5,
    focalY: existing?.focalY ?? 0.5,
  })
  await db.portraits.put(record)
  return record
}

/** The portrait for one subject, or undefined when none is set. */
export async function getPortrait(
  chronicleId: ID,
  subjectType: PortraitSubjectType,
  subjectId: ID,
): Promise<Portrait | undefined> {
  return db.portraits
    .where('chronicleId')
    .equals(chronicleId)
    .filter((p) => p.subjectType === subjectType && p.subjectId === subjectId)
    .first()
}

/** Every portrait in a chronicle, oldest first. */
export async function listPortraits(chronicleId: ID): Promise<Portrait[]> {
  const rows = await db.portraits.where('chronicleId').equals(chronicleId).toArray()
  return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export async function deletePortrait(id: ID): Promise<void> {
  await db.portraits.delete(id)
}

/**
 * Move the focal point of a portrait — the spot the preview centres on.
 * Fractions of the image (0–1); values outside are clamped.
 */
export async function updatePortraitFocal(id: ID, focalX: number, focalY: number): Promise<Portrait> {
  const existing = await db.portraits.get(id)
  if (!existing) throw new Error(`Portrait not found: ${id}`)
  const clamp = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0.5))
  const next = portraitSchema.parse({
    ...existing,
    focalX: clamp(focalX),
    focalY: clamp(focalY),
    updatedAt: nowIso(),
  })
  await db.portraits.put(next)
  return next
}

// --- object URLs (previews) ---------------------------------------------------

/**
 * Build a blob: URL for a portrait's bytes, for the <img> preview.
 * Reuses the attachments object-URL helper. Throws a plain Error where
 * object URLs are unavailable — callers show the message instead of a
 * broken preview.
 */
export function createPortraitObjectUrl(data: Blob): string {
  return createAttachmentObjectUrl(data)
}

export function revokePortraitObjectUrl(url: string): void {
  revokeAttachmentObjectUrl(url)
}
