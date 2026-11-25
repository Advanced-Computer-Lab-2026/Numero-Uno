import { useEffect, useMemo, useRef, useState } from 'react'
import NavIcon from './NavIcon'
import { readRecentPages } from '../utils/recentPages'
import { NAV_GROUPS, NAV_ITEMS } from './navItems'

// Ctrl+K (Cmd+K on a Mac), or the search button in the top bar: type a few letters of any page you may open (its
// name, section or what it is for) and press Enter to go there. Arrow keys move, Escape closes.
// Mounted only while open, so every opening starts with an empty box and the first row highlighted.
function CommandPalette({ role, onClose, onNavigate, onLogout }) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef(null)
  const listRef = useRef(null)

  const entries = useMemo(() => {
    const pages = NAV_ITEMS
      .filter((item) => !item.roles || item.roles.includes(role))
      .map((item) => ({
        id: item.page,
        label: item.label,
        hint: item.description,
        section: NAV_GROUPS.find((group) => group.id === item.group)?.label ?? 'General',
        sectionId: item.group,
        icon: item.page,
        run: () => onNavigate(item.page),
      }))
    return [...pages, { id: 'logout', label: 'Log out', hint: 'End this session on this browser.', section: 'Account', icon: 'logout', run: onLogout }]
  }, [role, onNavigate, onLogout])

  // With nothing typed, the pages opened most recently come first, marked "Recent".
  const [recent] = useState(readRecentPages)
  const results = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (words.length === 0) {
      const recentEntries = recent
        .map((page) => entries.find((entry) => entry.id === page))
        .filter(Boolean)
        .map((entry) => ({ ...entry, recent: true }))
      return [...recentEntries, ...entries.filter((entry) => !recent.includes(entry.id))]
    }
    return entries
      .map((entry) => {
        const label = entry.label.toLowerCase()
        const haystack = `${label} ${entry.section.toLowerCase()} ${entry.hint.toLowerCase()}`
        if (!words.every((word) => haystack.includes(word))) return null
        // Names that start with what was typed come first, then names containing it, then description matches.
        const score = label.startsWith(words[0]) ? 0 : label.includes(words[0]) ? 1 : 2
        return { entry, score }
      })
      .filter(Boolean)
      .sort((a, b) => a.score - b.score)
      .map(({ entry }) => entry)
  }, [entries, query, recent])

  // Keep the highlighted row in view while moving with the arrow keys.
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [active])

  const choose = (entry) => {
    onClose()
    entry.run()
  }

  const onKeyDown = (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive((i) => Math.min(i + 1, results.length - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((i) => Math.max(i - 1, 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (results[active]) choose(results[active])
    } else if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    }
  }

  return (
    <div className="palette-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Go to a page">
        <div className="palette-search">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
          <input
            ref={inputRef}
            autoFocus
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-results"
            aria-activedescendant={results[active] ? `palette-${results[active].id}` : undefined}
            aria-label="Go to a page"
            placeholder="Where do you want to go? Try “transcript” or “requests”"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setActive(0)
            }}
            onKeyDown={onKeyDown}
          />
          <kbd>Esc</kbd>
        </div>
        <ul className="palette-results" id="palette-results" role="listbox" aria-label="Pages" ref={listRef}>
          {results.length === 0 && <li className="palette-none" role="presentation">No page matches “{query}”.</li>}
          {results.map((entry, index) => (
            <li
              key={entry.id}
              id={`palette-${entry.id}`}
              role="option"
              aria-selected={index === active}
              className="palette-item"
              data-section={entry.sectionId ?? 'account'}
              onMouseMove={() => setActive(index)}
              onClick={() => choose(entry)}
            >
              <span className="palette-icon"><NavIcon name={entry.icon} /></span>
              <span className="palette-text">
                <span className="palette-label">{entry.label}</span>
                <span className="palette-hint">{entry.hint}</span>
              </span>
              <span className={`palette-section${entry.recent ? ' is-recent' : ''}`}>{entry.recent ? 'Recent' : entry.section}</span>
            </li>
          ))}
        </ul>
        <div className="palette-footer" aria-hidden="true">
          <span><kbd>↑</kbd><kbd>↓</kbd> move</span>
          <span><kbd>Enter</kbd> open</span>
          <span><kbd>Ctrl</kbd><kbd>K</kbd> anywhere</span>
        </div>
      </div>
    </div>
  )
}

export default CommandPalette
