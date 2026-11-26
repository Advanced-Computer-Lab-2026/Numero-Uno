import { useEffect, useState } from 'react'

// Legacy detail pages already expose their own return controls. Reuse those handlers so filters,
// saved records and local list state survive instead of jumping through unrelated browser history.
export function usePageBackTarget(page) {
  const [target, setTarget] = useState(null)
  useEffect(() => {
    let cancelled = false
    const update = () => {
      if (cancelled) return
      const view = document.querySelector('.app-view:not([hidden])')
      const element = [...(view?.querySelectorAll('button, a') || [])].find(node =>
        !node.disabled && !node.closest('[hidden], dialog') && node.getClientRects().length &&
        (node.dataset.backLabel || /^[←\s]*Back to\s/i.test(node.textContent.trim())),
      )
      const label = element ? (element.dataset.backLabel || element.textContent.trim().replace(/^[←\s]*Back to\s+/i, '').replace(/^./, letter => letter.toUpperCase())) : ''
      setTarget(previous => previous?.element === element && previous?.label === label && previous?.currentLabel === element?.dataset.currentLabel ? previous : element ? { element, label, currentLabel: element.dataset.currentLabel } : null)
    }
    const observer = new MutationObserver(update)
    // Watch the whole body: the app's #root may not exist (tests draw the app into their own container),
    // and update() already limits its search to the visible .app-view.
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'disabled', 'data-back-label', 'data-current-label'] })
    queueMicrotask(update)
    return () => { cancelled = true; observer.disconnect() }
  }, [page])
  return target
}
