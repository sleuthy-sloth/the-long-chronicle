// Recaps: the vampire forgets, so the chronicle has to be re-read.
//
// No AI, no guessing. The app only counts — entries written since the last
// recap, memories lost since, and how long it has been — and says when it has
// been long enough that a recap is worth writing.
import type { Recap } from '../db/types'

export interface RecapInputs {
  recaps: Recap[]
  entriesSinceRecap: number
  memoriesLostSinceRecap: number
  daysSinceJump?: number | null
}

export const RECAP_ENTRY_THRESHOLD = 10
export const RECAP_LOSS_THRESHOLD = 3

/**
 * Why a recap is due, or null when it is not. Losses count double: forgetting
 * is exactly when a vampire needs to be reminded who she is.
 */
export function recapReason(input: RecapInputs): string | null {
  if (input.memoriesLostSinceRecap >= RECAP_LOSS_THRESHOLD) {
    return `${input.memoriesLostSinceRecap} memories lost since the last recap — write down who she is now.`
  }
  if (input.entriesSinceRecap >= RECAP_ENTRY_THRESHOLD) {
    return `${input.entriesSinceRecap} entries since the last recap — the years need reading back.`
  }
  if (input.recaps.length === 0 && input.entriesSinceRecap >= 3) {
    return 'No recap yet. Three entries in, it is worth writing down what she still remembers.'
  }
  return null
}

/** The era the next recap should be dated to: the current one. */
export function recapEraFor(currentEra: string): string {
  return currentEra.trim()
}
