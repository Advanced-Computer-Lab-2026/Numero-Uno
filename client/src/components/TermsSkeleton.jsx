import Skeleton from './ui/Skeleton'

// Placeholder in the shape of TermList while the terms load: same rows and separators, a heading line and
// four detail lines each, so nothing jumps when the real list arrives.
const ROWS = 2
const HEADING_HEIGHT = 24
const LINE_HEIGHT = 26 // one line of real text (18px x 1.45)

function TermsSkeleton() {
  return (
    <div role="status">
      <span className="visually-hidden">Loading academic terms...</span>
      <ul className="term-list" aria-hidden="true">
        {Array.from({ length: ROWS }, (_, i) => (
          <li key={i} className="term">
            <Skeleton width={180} height={HEADING_HEIGHT} className="term-skeleton-heading" />
            {Array.from({ length: 4 }, (_, line) => (
              <Skeleton key={line} width={line % 2 ? '55%' : '75%'} height={LINE_HEIGHT} className="term-skeleton-line" />
            ))}
          </li>
        ))}
      </ul>
    </div>
  )
}

export default TermsSkeleton
