import './ui.css'

const TONES = ['neutral', 'accent', 'success', 'warning', 'error']

// Small status label (role, academic standing, ...). Colour is never the only signal: the text always says it.
function Badge({ tone = 'neutral', children }) {
  const safeTone = TONES.includes(tone) ? tone : 'neutral'
  return <span className={`badge badge-${safeTone}`}>{children}</span>
}

export default Badge
