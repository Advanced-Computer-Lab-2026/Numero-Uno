# UI/UX audit: University Scheduling System

Audit date: 25 Nov 2026. Branch: `ui/ta-feedback-polish`. Method: every Coordinator page walked at 1366 px
(laptop) and 375 px (phone), plus a code read of the app shell (`App.jsx`, `AppHeader.jsx`, `App.css`, `ui/`).
Benchmarks are what users expect from modern admin products (Linear, Stripe Dashboard, GitHub, Notion).

## 1. Scorecard

| Area | Before | After this branch | What "excellent" needs |
|---|---|---|---|
| Layout and use of space | 3/10 | 8/10 | Page header component, denser tables |
| Wayfinding (where am I, how do I go back) | 3/10 | 9.5/10 | Detail-level breadcrumbs (e.g. "… › Ahmed Hassan") |
| Speed of getting anywhere | 4/10 | 9/10 | Student search inside the Ctrl+K finder |
| Mobile | 4/10 | 7/10 | Card view for tables, filter drawer |
| Visual hierarchy | 5/10 | 7.5/10 | One primary action per page, page headers |
| Consistency across pages | 5/10 | 7/10 | EmptyState and filter chips on every list page |
| Feedback (loading, empty, success) | 5/10 | 6.5/10 | Skeletons everywhere, toasts |
| Transcript and its PDF | 4/10 | 9/10 | Done |
| Accessibility | 7/10 | 7/10 | Already good: labels, focus rings, contrast |

## 2. Findings and fixes (TA feedback of 17 Nov 2026)

### Fixed in this branch

1. **Pages floated in the middle of the screen.** The `page-top` class was used on 33 pages but had no style
   of its own, so every card was centred vertically with an empty band above it, and capped at 640 px wide
   on a 1366 px screen. *Fix:* one shell rule. Content starts under the top bar and shares Home's 1200 px
   column. Data cards use the full width; short forms keep a readable 760 px.
2. **No sense of place.** The page title appeared twice (top bar and card heading). *Fix:* the top bar now
   shows a breadcrumb, **Home › Section › Page**, matching the sidebar sections. On a phone it shrinks to
   the page name.
3. **Back lost your work.** Every page unmounted when you left it, so returning meant retyping searches and
   re-choosing filters. *Fix:* the app keeps a history stack. The page Back returns to stays mounted (hidden),
   so it comes back exactly as it was left: typed search, chosen filters, opened record and scroll position.
   The in-app **Back** button, the browser's Back button and Alt+← all behave the same, and a page opened
   from the menu is always fresh. The test was to search "Ahmed" on Students, open Exit-exam requests and
   press Back; the search and its 2 results were still there.
4. **Log out was hidden** at the bottom of a long sidebar (below the fold for Coordinators). *Fix:* it is
   now at the top right, next to Notifications and the profile, where users look for it. On a phone it
   becomes an icon.
5. **Mobile.** Only a handful of rules covered small screens. *Fix:* the top bar stays visible while
   scrolling, page padding tightens, wide tables scroll inside their card instead of stretching the page,
   and form controls get a 40 px touch height. All 20 Coordinator pages were checked at 375 px with no
   horizontal page overflow.
6. **Transcript redesign.** The filters now sit in one row (search, student, year). The transcript reads
   like the official document: a university header, a student details strip (name, ID, major, year), the
   year at a glance (courses, credit hours, passed, failed or unattended), one striped table per season
   with its credit-hour total, and a colour-coded **Final** column (the latest recorded result). It also
   has an empty state that says what to do next, and a Print button with print styles.
7. **Transcript PDF redesign.** A navy university header band, a student details box, summary tiles,
   striped season tables with a coloured Final column, column headings repeated when a table breaks across
   pages, and "Generated on … · Page x of y" footers.

### Audit fixes also done in this branch (second pass)

8. **Ctrl+K page finder (command palette).** Press Ctrl+K (Cmd+K on a Mac) anywhere, or click "Find a page…"
   in the top bar. Type a few letters ("transcript", "requests", "pay") and press Enter. It searches page
   names, sections and descriptions, only lists pages your role may open, and works with the keyboard alone
   (arrow keys, Enter, Escape). Log out is in it too.
9. **(A) Filter wall on Students.** Search plus the four most-used filters (type, Advisor, workflow status,
   account) are visible; Major, Semester, Standing and Blocking step sit under **More filters**. Every
   filter in use shows as a removable chip ("Advisor: Dr. Nadia Farouk ×"), next to "Clear search and
   filters". The panel stays open while one of its filters is in use, so an active filter is never hidden.
10. **(B) Readable dates.** One shared `formatDateTime` helper ("17 Nov 2026, 12:26") replaces the 13 bare
    `toLocaleString()` calls ("11/17/2026, 12:26:05 PM"), so timestamps fit on one line.
11. **(D) Sidebar.** Slightly wider, one line per link (the full name shows on hover), and each section can
    be collapsed with its chevron. The choice is remembered, and the section holding the current page always
    stays open.
12. **(E) Empty states.** A shared `EmptyState` component (icon, title, explanation, next step), used on
    Exit-exam requests ("All caught up" → Show all requests), Schedule activity (→ Clear filters) and
    Pending work (→ Clear filters).
13. **(I) Tables.** Every table inside a card gets the same header style and row hover, without
    overriding teammates' own table classes.

### Still open (recommended next, in order of impact)

| # | Finding | Evidence | Recommendation | Effort |
|---|---|---|---|---|
| C | Two pages for one job | "Advising schedule draft" and "Extra hours & reopening" both edit the same draft | One "Student schedule" workspace with tabs (Courses, Slots, Extra hours, Reopen) | L |
| F | Inconsistent search | Some pages search on every keystroke, others need the Search button | Live search everywhere, debounced 300 ms; keep Enter | S |
| G | Text-only loading | "Loading students…" while Atlas takes 0.3–1 s per query | Skeleton rows (11 of 34 pages already have them) | S |
| H | No action feedback | Results appear inline and are easy to miss | Toasts ("Request approved · Undo") at the bottom right | M |
| I | Tables (rest) | Header style and row hover are done; long lists still have no sticky header, sorting or paging | Shared `DataTable`: sticky header, sortable columns, 25 rows per page | M |

## 3. From good to premium (what makes a TA say "phenomenal")

1. **Command palette (Ctrl+K).** Done for pages (item 8); the next step is to find students in it by
   typing "58-1001".
2. **Global student search in the top bar.** Coordinators and Advisors think in students, not pages.
3. **Student 360 page.** One page per student with tabs for profile, transcript, schedule, requests and
   activity timeline. Every student name across the app links there.
4. **Pending-work dashboard as the Coordinator's Home.** It already derives every status; add a small bar
   chart by workflow status and make each tile a filter.
5. **Design system file.** Tokens already exist in `index.css`; add `PageHeader`, `FilterBar`, `DataTable`,
   `EmptyState`, `StatTile` and `StatusBadge` components so every page looks built by one hand.
6. **Motion with purpose.** 150 ms fades on page switch and toasts only, respecting `prefers-reduced-motion`
   (already honoured in the CSS).
7. **Performance perception.** The shared Atlas cluster costs about 330 ms per round trip from Egypt.
   Prefetch the next likely page and show cached data instantly while refreshing it.

## 4. How to demo it to the TA (2 minutes)

1. Students page: search "Ahmed" and pick a major → open Exit-exam requests → press **Back**. The search
   and filters are still there.
2. Point at the breadcrumb (Home › Administration › Students) and Log out at the top right.
3. Academic transcript: pick Ahmed Hassan, 2025/2026. Show the summary tiles and the Final badges →
   **Download PDF** and show the header band and page footer.
4. Press **Ctrl+K**, type "exit" and press Enter: the page opens without touching the mouse.
5. Students page: open **More filters**, pick a standing, and remove it with the chip's ×.
6. Switch the browser to phone size: sticky top bar, Menu button, tables scrolling inside their cards.

## 5. Third pass: the "Campus" design and product polish

- **Colour-coded modules** (`client/src/theme.css`). Each sidebar section has its own colour: Schedule blue,
  Academics violet, Advising teal, Payments amber, Administration slate, Account pink, Home indigo. It carries
  through the sidebar, the breadcrumb chip, the page header band and label, primary buttons, focus rings,
  table hover and the Home cards. All text and button colours pass WCAG AA.
- **Home welcome banner** with flat geometric shapes (no gradients) and solid coloured icon tiles on the cards.
- **Zebra rows on every table**: white, then light grey, with the module tint on hover.
- **Loading bar.** A thin bar at the top of the window whenever the server is working, driven by the shared
  API client, so every page gets it.
- **Icon-rail sidebar.** "Collapse sidebar" shrinks it to icons (link names on hover) for more room; the
  choice is remembered.
- **Keyboard shortcuts.** Press `?` to see the list: `Ctrl K` find a page, `/` jump to the search box,
  `G` `H` / `G` `N` / `G` `P` go to Home / Notifications / Profile, `Alt ←` back.
- **Alerts with icons** (info, success, warning, error), so the tone reads at a glance.
- **Motion.** Pages and dialogs ease in over 200 ms; everything is switched off for users who ask for reduced
  motion.
- **Accessibility extras.** A "Skip to content" link for keyboard users and a "Back to top" button on long
  pages.
- **Pending-work chart.** One bar split by workflow status, coloured by meaning, with a legend.
