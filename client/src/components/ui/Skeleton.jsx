import './ui.css'

// A grey placeholder block shown in the shape of content that is still loading. Purely visual, so it is
// hidden from screen readers; the page that uses it announces "loading" once (see ProfileSkeleton).
function Skeleton({ width = '100%', height = 16, className = '' }) {
  return (
    <span
      className={['skeleton', className].filter(Boolean).join(' ')}
      style={{ width, height }}
      aria-hidden="true"
    />
  )
}

export default Skeleton
