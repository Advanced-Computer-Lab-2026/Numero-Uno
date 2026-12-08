import { useEffect, useId, useRef, useState } from 'react'
import { markTourSeen } from '../utils/guidedTour'
import './GuidedTour.css'

const GAP = 14 // between the lit-up part and the card
const EDGE = 12 // the card never touches the screen edge
const PADDING = 8 // around the lit-up part
const TALL_TOP = 96 // where the top of a part taller than the screen is scrolled to, below the app's top bar

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

// Where the card goes: below the lit-up part when it fits, else above, else beside it, always inside the screen.
function placeCard(spot, card, preferred) {
  const width = window.innerWidth
  const height = window.innerHeight
  const clampLeft = (left) => Math.min(Math.max(left, EDGE), Math.max(EDGE, width - card.width - EDGE))
  const clampTop = (top) => Math.min(Math.max(top, EDGE), Math.max(EDGE, height - card.height - EDGE))
  const below = { top: spot.top + spot.height + GAP, left: clampLeft(spot.left) }
  const above = { top: spot.top - GAP - card.height, left: clampLeft(spot.left) }
  const right = { top: clampTop(spot.top), left: spot.left + spot.width + GAP }
  const left = { top: clampTop(spot.top), left: spot.left - GAP - card.width }
  const fitsBelow = below.top + card.height <= height - EDGE
  const fitsAbove = above.top >= EDGE
  const fitsRight = right.left + card.width <= width - EDGE
  const fitsLeft = left.left >= EDGE

  if (preferred === 'right' && fitsRight) return right
  if (preferred === 'above' && fitsAbove) return above
  if (fitsBelow) return below
  if (fitsAbove) return above
  if (fitsRight) return right
  // A part in a right-hand column: the card goes beside it on the left rather than over it.
  if (fitsLeft) return left
  // A part taller than the screen: keep the card in the bottom-right corner of the light, over the part.
  return {
    top: clampTop(spot.top + spot.height - card.height - EDGE * 2),
    left: clampLeft(spot.left + spot.width - card.width - EDGE * 2),
  }
}

// The first match outside a hidden part: pages the app keeps open in the background sit in a `hidden` view, and
// their parts must not be lit up.
const findTarget = (selector) => [...document.querySelectorAll(selector)].find((element) => !element.closest('[hidden]'))

// A step-by-step tour: the page dims, one part at a time is lit up, and a card beside it explains it, with Back,
// Next and Skip (arrow keys and Esc work too). `steps` are { target: CSS selector, title, body, placement }; steps
// whose part is not on the page are left out. Closing (finished or skipped) remembers the tour as seen.

function GuidedTour({ tourId, userId, steps, open, onClose }) {
  const [index, setIndex] = useState(0)
  const [layout, setLayout] = useState(null)
  const cardRef = useRef(null)
  const nextRef = useRef(null)
  const titleId = useId()
  const bodyId = useId()

  // Only the steps whose part is on the page now, worked out when the tour opens.
  // null while the tour is opening: the parts are looked up once the page has drawn them.
  const [available, setAvailable] = useState(null)
  const [wasOpen, setWasOpen] = useState(false)
  if (open && !wasOpen) {
    setWasOpen(true)
    setAvailable(null)
    setIndex(0)
    setLayout(null)
  }
  if (!open && wasOpen) setWasOpen(false)

  useEffect(() => {
    if (!open || available !== null) return undefined
    const timer = setTimeout(() => setAvailable(steps.filter((step) => findTarget(step.target))), 0)
    return () => clearTimeout(timer)
  }, [open, available, steps])

  const step = open && available ? available[index] : null
  const last = Boolean(available) && index === available.length - 1

  const close = () => {
    markTourSeen(tourId, userId)
    onClose?.()
  }

  // Nothing to show (the parts are not on the page yet): close quietly.
  useEffect(() => {
    if (open && available?.length === 0) onClose?.()
  }, [open, available, onClose])

  // Bring the step's part into view, then keep the light and the card on it while the page scrolls or resizes.
  useEffect(() => {
    if (!step) return undefined
    const target = findTarget(step.target)
    if (!target) return undefined
    const behavior = reducedMotion() ? 'auto' : 'smooth'
    const first = target.getBoundingClientRect()
    if (first.height > window.innerHeight * 0.6) {
      // Taller than most of the screen: bring its top in, just under the app's top bar.
      window.scrollTo?.({ top: window.scrollY + first.top - TALL_TOP, behavior })
    } else {
      target.scrollIntoView?.({ block: 'center', inline: 'nearest', behavior })
    }

    let frame = null
    const measure = () => {
      frame = null
      const box = target.getBoundingClientRect()
      // The light stays inside the screen, so a tall part is lit only where it can be seen.
      const top = Math.max(box.top - PADDING, EDGE)
      const bottom = Math.min(box.bottom + PADDING, window.innerHeight - EDGE)
      const spot = {
        top,
        left: box.left - PADDING,
        width: box.width + PADDING * 2,
        height: Math.max(0, bottom - top),
      }
      const card = cardRef.current?.getBoundingClientRect() ?? { width: 320, height: 180 }
      setLayout({ spot, card: placeCard(spot, card, step.placement) })
    }
    // Scrolling and resizing fire often: measure at most about once a frame.
    const schedule = () => {
      if (frame === null) frame = setTimeout(measure, 16)
    }
    // Measure right away, then again once smooth scrolling has settled. Plain timers, not only animation frames,
    // because a browser pauses frames in a background tab.
    const timers = [0, 450, 900].map((delay) => setTimeout(measure, delay))
    window.addEventListener('scroll', schedule, true)
    window.addEventListener('resize', schedule)
    return () => {
      if (frame !== null) clearTimeout(frame)
      timers.forEach(clearTimeout)
      window.removeEventListener('scroll', schedule, true)
      window.removeEventListener('resize', schedule)
    }
  }, [step])

  // Keyboard: arrows move, Esc skips. Focus goes to Next so Enter moves on.
  useEffect(() => {
    if (!step) return undefined
    nextRef.current?.focus({ preventScroll: true })
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        if (last) close()
        else setIndex((value) => value + 1)
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault()
        setIndex((value) => Math.max(0, value - 1))
      } else if (event.key === 'Tab') {
        // Keep focus inside the card while the tour is open.
        const focusable = [...(cardRef.current?.querySelectorAll('button') ?? [])].filter((b) => !b.hidden)
        if (!focusable.length) return
        const first = focusable[0]
        const lastButton = focusable[focusable.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          lastButton.focus()
        } else if (!event.shiftKey && document.activeElement === lastButton) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }) // re-bound each render so `close` and `last` are current

  if (!step) return null

  return (
    <div className="tour" data-ready={layout ? 'true' : 'false'}>
      {/* Blocks the page while the tour is open; the light is a hole in this dim layer. */}
      <div className="tour-blocker" aria-hidden="true" />
      <div
        className="tour-spot"
        aria-hidden="true"
        style={layout ? { top: layout.spot.top, left: layout.spot.left, width: layout.spot.width, height: layout.spot.height } : undefined}
      />
      <div
        ref={cardRef}
        className="tour-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        style={layout ? { top: layout.card.top, left: layout.card.left } : undefined}
      >
        <div className="tour-card-head">
          <span className="tour-step">
            Step {index + 1} of {available.length}
          </span>
          <button type="button" className="tour-skip" onClick={close}>
            Skip tour
          </button>
        </div>
        <h2 id={titleId} className="tour-title">
          {step.title}
        </h2>
        <p id={bodyId} className="tour-body">
          {step.body}
        </p>
        <div className="tour-foot">
          <span className="tour-dots" aria-hidden="true">
            {available.map((item, dot) => (
              <span key={item.target + dot} className={dot === index ? 'is-on' : dot < index ? 'is-done' : ''} />
            ))}
          </span>
          <span className="tour-actions">
            <button
              type="button"
              className="tour-back"
              hidden={index === 0}
              onClick={() => setIndex((value) => Math.max(0, value - 1))}
            >
              Back
            </button>
            <button
              ref={nextRef}
              type="button"
              className="tour-next"
              onClick={() => (last ? close() : setIndex((value) => value + 1))}
            >
              {last ? 'Finish' : 'Next'}
            </button>
          </span>
        </div>
      </div>
    </div>
  )
}

export default GuidedTour
