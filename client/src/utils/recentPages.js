// The last few pages this browser opened, newest first, for the "Recent" rows in the Ctrl+K finder.
// A convenience only: storage failures are ignored.
const KEY = 'guc.recentPages'
const MAX = 5

export function readRecentPages() {
  try {
    const list = JSON.parse(window.localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(list) ? list.filter((page) => typeof page === 'string') : []
  } catch {
    return []
  }
}

export function rememberPage(page) {
  if (!page || page === 'home') return
  try {
    const next = [page, ...readRecentPages().filter((entry) => entry !== page)].slice(0, MAX)
    window.localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // ignored
  }
}
