import { useEffect, useState } from 'react'
import './ui.css'

const VARIANTS = ['primary', 'secondary', 'destructive', 'link']
const SIZES = ['md', 'sm']

// Reassuring text for actions that may be slow, used when `loadingStages` is simply `true`.
const DEFAULT_LOADING_STAGES = [
  { after: 4000, text: 'Still working...' },
  { after: 8000, text: 'Almost there...' },
]
const NO_STAGES = []

// How many stages have been reached since `loading` turned on. Purely cosmetic: there is deliberately
// no timeout or error here; the request itself decides when the button finishes.
function useReachedStages(loading, stages) {
  const [reached, setReached] = useState(0)
  // Compared by value, so a caller passing an inline array doesn't restart the timers on every render.
  const stagesKey = JSON.stringify(stages)

  useEffect(() => {
    const parsed = JSON.parse(stagesKey)
    if (!loading || parsed.length === 0) return undefined
    const timers = parsed.map((stage, index) => setTimeout(() => setReached(index + 1), stage.after))
    return () => {
      timers.forEach(clearTimeout)
      setReached(0) // next time the button loads it starts from the first message again
    }
  }, [loading, stagesKey])

  return reached
}

// Shared button. `loading` disables it so a request in flight can't be triggered twice.
//   loadingText    — what the label says while loading, e.g. "Sending..."
//   loadingStages  — optional, for slow actions: `true` swaps the label to "Still working..." after 4s and
//                    "Almost there..." after 8s; or pass your own array of { after: ms, text }
// With no loadingText the button falls back to a small spinner next to its normal label.
// `size` is 'md' (the default) or 'sm', the compact version for buttons that sit in a header, a toolbar or
// a list row.
function Button({
  variant = 'primary',
  size = 'md',
  type = 'button',
  loading = false,
  loadingText,
  loadingStages,
  block = false,
  disabled = false,
  className = '',
  children,
  ...rest
}) {
  const stages = loadingStages === true ? DEFAULT_LOADING_STAGES : (loadingStages ?? NO_STAGES)
  const reached = useReachedStages(loading, stages)

  const classes = [
    'button',
    VARIANTS.includes(variant) && variant !== 'primary' ? `button-${variant}` : '',
    SIZES.includes(size) && size !== 'md' ? `button-${size}` : '',
    block ? 'button-block' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  const label = loading && loadingText ? (reached > 0 ? stages[reached - 1].text : loadingText) : children

  return (
    <button type={type} className={classes} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading && !loadingText && <span className="button-spinner" aria-hidden="true" />}
      {label}
    </button>
  )
}

export default Button
