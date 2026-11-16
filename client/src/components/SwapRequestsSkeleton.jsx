import Skeleton from './ui/Skeleton'

// Placeholder in the shape of the swap requests page while it loads: a section heading, a line of details and a
// few table rows for each of its sections, so nothing jumps when the real content arrives.
const SECTIONS = 2
const ROWS = 4
const HEADING_HEIGHT = 24
const LINE_HEIGHT = 26 // one line of real text (18px x 1.45)

function SwapRequestsSkeleton() {
  return (
    <div role="status">
      <span className="visually-hidden">Loading your swap requests...</span>
      <div aria-hidden="true">
        {Array.from({ length: SECTIONS }, (_, section) => (
          <div key={section} className="schedule-swap-group">
            <Skeleton width={220} height={HEADING_HEIGHT} className="term-skeleton-heading" />
            {Array.from({ length: ROWS }, (_, row) => (
              <Skeleton key={row} width={row % 2 ? '70%' : '90%'} height={LINE_HEIGHT} className="term-skeleton-line" />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

export default SwapRequestsSkeleton
