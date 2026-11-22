import { request } from './apiClient'
import { formatMoney } from '../utils/walletDisplay'

// Live figures for Home and the top bar's bell. They live in one module so the test setup can replace it:
// most tests feed the app a fixed sequence of fake responses, and these extra requests would use them up.

// Resolves with how many of the signed-in user's notifications are unread.
export const getUnreadCount = async (token) => (await request('/notifications', { token })).unreadCount ?? 0

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

// Resolves with { [page]: { text, needsAction } }: a short figure for each of this role's Home cards that has one.
// `needsAction` marks the ones waiting on this user (Home lists those under "Needs your attention").
// A figure whose request fails is left out; the card still opens its page, which shows the error.
export async function getHomeStatus(token, role) {
  const figures = {}

  if (role === 'advising_student') {
    figures.wallet = request('/wallet', { token })
      .then(({ balance, currency }) => ({ text: `${formatMoney(balance, currency)} balance` }))
    figures['extra-hours'] = request('/extra-hours', { token }).then(({ requests }) => {
      const n = requests.filter((r) => ['Awaiting Payment Choice', 'Awaiting Payment'].includes(r.settlementStatus)).length
      return n ? { text: plural(n, 'approved request to pay', 'approved requests to pay'), needsAction: true } : { text: 'Nothing to pay' }
    })
  }

  if (role === 'coordinator') {
    figures['extra-hours'] = request('/extra-hours?decision=Pending', { token }).then(({ requests }) => {
      const n = requests.length
      return n ? { text: plural(n, 'request waiting for your decision', 'requests waiting for your decision'), needsAction: true } : { text: 'No requests waiting' }
    })
    figures['mandatory-course-removals'] = request('/mandatory-course-removal-requests?status=pending', { token }).then(({ requests }) => {
      const n = requests.length
      return n ? { text: plural(n, 'request waiting for your decision', 'requests waiting for your decision'), needsAction: true } : { text: 'No requests waiting' }
    })
  }

  if (role === 'advisor') {
    figures['extra-hours'] = request('/extra-hours', { token }).then(({ requests }) => {
      const n = requests.filter((r) => r.decision === 'Pending').length
      return { text: n ? plural(n, 'request waiting for the Coordinator', 'requests waiting for the Coordinator') : 'No requests waiting' }
    })
  }

  const settled = await Promise.all(
    Object.entries(figures).map(([page, pending]) => pending.then((figure) => [page, figure], () => null)),
  )
  return Object.fromEntries(settled.filter(Boolean))
}
