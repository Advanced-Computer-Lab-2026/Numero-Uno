// How the profile page words and colours a value. Unknown values fall back to neutral rather than breaking.
const STANDING_TONES = {
  'Good Standing': 'success',
  'Academic Warning': 'warning',
  Probation: 'error',
}

export const standingTone = (standing) => STANDING_TONES[standing] ?? 'neutral'

// Shown instead of an empty cell when the database has no value for a field.
export const EMPTY_VALUE = '—'
