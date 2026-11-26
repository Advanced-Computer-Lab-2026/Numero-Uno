import { useEffect, useRef, useState } from 'react'
import { networkActivity } from '../utils/networkActivity'
import { toast } from '../utils/toast'

// Small app-wide touches that make the system feel like one product: a loading bar while the server is working,
// keyboard shortcuts (with a "?" help card), a "Skip to content" link and a "Back to top" button.

const isTyping = (target) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

const SHORTCUTS = [
  [['Ctrl', 'K'], 'Find any page'],
  [['/'], 'Jump to this page’s search box'],
  [['G', 'H'], 'Go to Home'],
  [['G', 'N'], 'Go to Notifications'],
  [['G', 'P'], 'Go to My profile'],
  [['Alt', '←'], 'Back to the previous page, as you left it'],
  [['?'], 'Show this list'],
  [['Esc'], 'Close a dialog'],
]

// A thin bar across the top of the window while any request is in flight. It waits 150 ms before showing, so
// quick requests don't flash it.
function LoadingBar() {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    let timer = null
    const update = (count) => {
      window.clearTimeout(timer)
      if (count > 0) timer = window.setTimeout(() => setVisible(true), 150)
      else setVisible(false)
    }
    const unsubscribe = networkActivity.subscribe(update)
    return () => {
      window.clearTimeout(timer)
      unsubscribe()
    }
  }, [])
  return <div className={`app-loading-bar${visible ? ' is-active' : ''}`} aria-hidden="true" />
}

function Toasts() {
  const [items, setItems] = useState([])
  useEffect(() => toast.subscribe(setItems), [])
  return (
    <div className="toast-region no-print" role="region" aria-label="Recent notifications">
      {items.map((item) => (
        <div key={item.id} className={`toast toast-${item.tone}`} role={item.tone === 'error' ? 'alert' : 'status'}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4"
            aria-hidden="true" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" />{item.tone === 'error' ? <path d="M12 7v6m0 4h.01" /> : <path d="M8 12l3 3 5-6" />}</svg>
          <span className="toast-content">{item.tone === 'error' && <strong>Something needs your attention</strong>}<span>{item.message}</span></span>
          <button type="button" className="toast-dismiss" aria-label="Dismiss notification" onClick={() => toast.dismiss(item.id)}>×</button>
        </div>
      ))}
    </div>
  )
}

function BackToTop() {
  const [show, setShow] = useState(false)
  useEffect(() => {
    const onScroll = () => setShow(window.scrollY > 600)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  if (!show) return null
  return (
    <button type="button" className="app-back-to-top no-print" aria-label="Back to top"
      onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor"
        strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
    </button>
  )
}

function ShortcutsDialog({ onClose }) {
  const closeRef = useRef(null)
  useEffect(() => {
    closeRef.current?.focus()
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])
  return (
    <div className="palette-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div className="shortcuts-dialog" role="dialog" aria-modal="true" aria-labelledby="shortcuts-title">
        <div className="shortcuts-head">
          <h2 id="shortcuts-title">Keyboard shortcuts</h2>
          <button type="button" ref={closeRef} className="shortcuts-close" aria-label="Close" onClick={onClose}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor"
              strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <dl className="shortcuts-list">
          {SHORTCUTS.map(([keys, what]) => (
            <div key={what}>
              <dt>{keys.map((key, i) => <kbd key={i}>{key}</kbd>)}</dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  )
}

function ShellExtras({ onNavigate, onBack }) {
  const [helpOpen, setHelpOpen] = useState(false)

  // Single-key shortcuts, ignored while typing in a field. "G" then a letter within a second goes to a page.
  useEffect(() => {
    let pendingG = 0
    const onKeyDown = (event) => {
      // With no app page to go back to, Alt+Left is left to the browser (its normal Back).
      if (event.altKey && event.key === 'ArrowLeft') {
        if (onBack) {
          event.preventDefault()
          onBack()
        }
        return
      }
      if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return
      const key = event.key.toLowerCase()
      if (event.key === '?') {
        event.preventDefault()
        setHelpOpen(true)
      } else if (event.key === '/') {
        const search = document.querySelector(
          '.app-view:not([hidden]) :is(input[type="search"], input[id*="search" i], input[placeholder*="search" i])',
        )
        if (search) {
          event.preventDefault()
          search.focus()
        }
      } else if (key === 'g') {
        pendingG = Date.now()
      } else if (pendingG && Date.now() - pendingG < 1000 && ['h', 'n', 'p'].includes(key)) {
        pendingG = 0
        onNavigate({ h: 'home', n: 'notifications', p: 'profile' }[key])
      } else {
        pendingG = 0
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onNavigate, onBack])

  const skipToContent = () => {
    const main = document.querySelector('.app-view:not([hidden]) main')
    if (!main) return
    if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1')
    main.focus()
  }

  return (
    <>
      <button type="button" className="app-skip-link" onClick={skipToContent}>Skip to content</button>
      <LoadingBar />
      <BackToTop />
      <Toasts />
      {helpOpen && <ShortcutsDialog onClose={() => setHelpOpen(false)} />}
    </>
  )
}

export default ShellExtras
