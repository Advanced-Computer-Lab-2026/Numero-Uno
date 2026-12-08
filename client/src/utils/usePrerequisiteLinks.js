import { useEffect, useState } from 'react'

// Lines from each prerequisite to the course that needs it, for the courses in `chain`. Positions are measured
// from the cards after layout, relative to the map's inner grid.
export function usePrerequisiteLinks(gridRef, courses, chain) {
  const [links, setLinks] = useState([])

  useEffect(() => {
    const grid = gridRef.current
    if (!grid || !chain) return undefined
    let frame = requestAnimationFrame(function measure() {
      const box = grid.getBoundingClientRect()
      const at = (id) => grid.querySelector(`[data-course="${id}"]`)?.getBoundingClientRect()
      const next = []
      for (const course of courses) {
        if (!chain.has(course.id)) continue
        for (const prerequisite of course.prerequisites) {
          if (!chain.has(prerequisite)) continue
          const from = at(prerequisite)
          const to = at(course.id)
          if (!from || !to) continue
          next.push({
            key: `${prerequisite}-${course.id}`,
            x1: from.right - box.left,
            y1: from.top + from.height / 2 - box.top,
            x2: to.left - box.left,
            y2: to.top + to.height / 2 - box.top,
          })
        }
      }
      setLinks(next)
      frame = null
    })
    return () => frame && cancelAnimationFrame(frame)
  }, [gridRef, courses, chain])

  return chain ? links : []
}
