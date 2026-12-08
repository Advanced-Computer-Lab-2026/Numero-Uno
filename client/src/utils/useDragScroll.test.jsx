import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEvent, fireEvent, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { useDragScroll } from './useDragScroll'

function Map({ onPress }) {
  const ref = useRef(null)
  useDragScroll(ref)
  return (
    <div ref={ref} data-testid="map">
      <button type="button" onClick={onPress}>
        I fail this
      </button>
    </div>
  )
}

// jsdom has no PointerEvent: build pointer events from mouse events with the fields the hook reads.
const pointer = (type, target, { x = 0, y = 0, pointerType = 'mouse', button = 0 } = {}) => {
  const event = createEvent[type](target, { clientX: x, clientY: y, button })
  Object.defineProperties(event, { pointerType: { value: pointerType }, pointerId: { value: 1 } })
  fireEvent(target, event)
}

beforeEach(() => {
  vi.stubGlobal('scrollTo', vi.fn())
  vi.stubGlobal('matchMedia', () => ({ matches: true })) // reduced motion: no glide, so the result is exact
})
afterEach(() => vi.unstubAllGlobals())

describe('grab-and-drag scrolling', () => {
  it('scrolls the map by how far the mouse is dragged, and the drag does not press the button under it', () => {
    const onPress = vi.fn()
    render(<Map onPress={onPress} />)
    const map = screen.getByTestId('map')
    const button = screen.getByRole('button', { name: 'I fail this' })
    map.scrollLeft = 300

    pointer('pointerDown', button, { x: 500, y: 200 })
    pointer('pointerMove', button, { x: 420, y: 200 })
    expect(map).toHaveClass('is-dragging')
    pointer('pointerMove', button, { x: 380, y: 200 })
    pointer('pointerUp', button, { x: 380, y: 200 })
    fireEvent.click(button)

    expect(map.scrollLeft).toBe(420)
    expect(map).not.toHaveClass('is-dragging')
    expect(onPress).not.toHaveBeenCalled()
  })

  it('keeps a short press as a normal click, and leaves touch screens to their own scrolling', () => {
    const onPress = vi.fn()
    render(<Map onPress={onPress} />)
    const map = screen.getByTestId('map')
    const button = screen.getByRole('button', { name: 'I fail this' })

    pointer('pointerDown', button, { x: 500, y: 200 })
    pointer('pointerMove', button, { x: 503, y: 201 })
    pointer('pointerUp', button, { x: 503, y: 201 })
    fireEvent.click(button)
    expect(onPress).toHaveBeenCalledTimes(1)

    pointer('pointerDown', button, { x: 500, y: 200, pointerType: 'touch' })
    pointer('pointerMove', button, { x: 300, y: 200, pointerType: 'touch' })
    expect(map).not.toHaveClass('is-dragging')
    expect(map.scrollLeft).toBe(0)
  })
})
