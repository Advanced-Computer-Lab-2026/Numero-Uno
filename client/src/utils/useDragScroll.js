import { useEffect } from 'react'

// How far the mouse must move before a press becomes a drag; a shorter press stays a normal click.
const DRAG_THRESHOLD = 6
// After a quick flick the content glides on and slows down by this much every frame.
const GLIDE_FRICTION = 0.92
const GLIDE_MIN_SPEED = 0.05 // pixels per millisecond

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

// Grab-and-drag scrolling with the mouse, like a hand: hold the button over `ref`'s element and drag to scroll it
// left and right (and the page up and down). The element gets `is-dragging` while it is being dragged. Touch
// screens keep their own scrolling, and a press that hardly moves is still a click.
export function useDragScroll(ref) {
  useEffect(() => {
    const element = ref.current
    if (!element) return undefined

    let press = null // where the current press started
    let dragging = false
    let suppressClick = false
    let velocity = 0
    let last = null
    let glide = null

    const stopGlide = () => {
      if (glide !== null) cancelAnimationFrame(glide)
      glide = null
    }

    const onPointerDown = (event) => {
      if (event.pointerType !== 'mouse' || event.button !== 0) return
      stopGlide()
      press = { x: event.clientX, y: event.clientY, left: element.scrollLeft, top: window.scrollY, id: event.pointerId }
      last = { x: event.clientX, time: event.timeStamp }
      velocity = 0
      suppressClick = false
    }

    const onPointerMove = (event) => {
      if (!press || event.pointerId !== press.id) return
      const dx = event.clientX - press.x
      const dy = event.clientY - press.y
      if (!dragging) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return
        dragging = true
        suppressClick = true
        element.setPointerCapture?.(event.pointerId)
        element.classList.add('is-dragging')
        window.getSelection?.()?.removeAllRanges()
      }
      event.preventDefault()
      element.scrollLeft = press.left - dx
      window.scrollTo(window.scrollX, press.top - dy)
      const elapsed = event.timeStamp - last.time
      if (elapsed > 0) velocity = (event.clientX - last.x) / elapsed
      last = { x: event.clientX, time: event.timeStamp }
    }

    const onPointerUp = (event) => {
      if (!press || event.pointerId !== press.id) return
      press = null
      if (!dragging) return
      dragging = false
      element.classList.remove('is-dragging')
      if (element.hasPointerCapture?.(event.pointerId)) element.releasePointerCapture(event.pointerId)
      // A flick glides on; a slow drag stops where it was let go.
      if (reducedMotion() || Math.abs(velocity) < GLIDE_MIN_SPEED || event.type === 'pointercancel') return
      let previous = null
      const step = (time) => {
        const elapsed = previous === null ? 16 : time - previous
        previous = time
        element.scrollLeft -= velocity * elapsed
        velocity *= GLIDE_FRICTION
        glide = Math.abs(velocity) < GLIDE_MIN_SPEED ? null : requestAnimationFrame(step)
      }
      glide = requestAnimationFrame(step)
    }

    // The click that ends a drag must not press the button it was let go over.
    const onClick = (event) => {
      if (!suppressClick) return
      suppressClick = false
      event.preventDefault()
      event.stopPropagation()
    }
    const onDragStart = (event) => event.preventDefault()
    const onWheel = () => stopGlide()

    element.addEventListener('pointerdown', onPointerDown)
    element.addEventListener('pointermove', onPointerMove)
    element.addEventListener('pointerup', onPointerUp)
    element.addEventListener('pointercancel', onPointerUp)
    element.addEventListener('click', onClick, true)
    element.addEventListener('dragstart', onDragStart)
    element.addEventListener('wheel', onWheel, { passive: true })
    return () => {
      stopGlide()
      element.removeEventListener('pointerdown', onPointerDown)
      element.removeEventListener('pointermove', onPointerMove)
      element.removeEventListener('pointerup', onPointerUp)
      element.removeEventListener('pointercancel', onPointerUp)
      element.removeEventListener('click', onClick, true)
      element.removeEventListener('dragstart', onDragStart)
      element.removeEventListener('wheel', onWheel)
    }
  }, [ref])
}
