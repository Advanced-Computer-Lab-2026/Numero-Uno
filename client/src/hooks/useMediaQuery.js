import { useCallback, useSyncExternalStore } from 'react'

const canMatch = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function'

// Whether a CSS media query matches right now, e.g. useMediaQuery('(min-width: 900px)'). It updates when the window
// is resized or the user changes the setting. It is read during the first render (not in an effect), so anything
// rendered only when it matches is never rendered, and never downloaded, by mistake. Without matchMedia (the jsdom
// test environment) it returns false.
export function useMediaQuery(query) {
  const subscribe = useCallback(
    (onChange) => {
      if (!canMatch()) return () => {}
      const list = window.matchMedia(query)
      list.addEventListener('change', onChange)
      return () => list.removeEventListener('change', onChange)
    },
    [query],
  )
  return useSyncExternalStore(subscribe, () => canMatch() && window.matchMedia(query).matches)
}
