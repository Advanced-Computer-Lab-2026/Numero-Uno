import Button from './ui/Button'
import { formatDay, formatDeadline } from '../utils/termDisplay'

// The academic terms, newest first: each term's name with its Edit button (Req 17), its term and teaching
// periods, and its two deadlines.
function TermList({ terms, onEdit }) {
  return (
    <ul className="term-list">
      {terms.map((term) => (
        <li key={term.id} className="term">
          <div className="term-header">
            <h2>{term.label}</h2>
            <Button variant="secondary" size="sm" onClick={() => onEdit(term)} aria-label={`Edit ${term.label}`}>
              Edit
            </Button>
          </div>
          <dl className="details">
            <dt>Term</dt>
            <dd>
              <time dateTime={term.termStart}>{formatDay(term.termStart)}</time> –{' '}
              <time dateTime={term.termEnd}>{formatDay(term.termEnd)}</time>
            </dd>
            <dt>Teaching</dt>
            <dd>
              <time dateTime={term.teachingStart}>{formatDay(term.teachingStart)}</time> –{' '}
              <time dateTime={term.teachingEnd}>{formatDay(term.teachingEnd)}</time>
            </dd>
            <dt>Advising deadline</dt>
            <dd>
              <time dateTime={term.advisingDeadline}>{formatDeadline(term.advisingDeadline)}</time>
            </dd>
            <dt>Swap deadline</dt>
            <dd>
              <time dateTime={term.swapDeadline}>{formatDeadline(term.swapDeadline)}</time>
            </dd>
          </dl>
        </li>
      ))}
    </ul>
  )
}

export default TermList
