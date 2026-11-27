import { useEffect, useRef, useState } from 'react'
import { getMyWallet } from '../api/walletApi'
import Alert from '../components/ui/Alert'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import Skeleton from '../components/ui/Skeleton'
import { formatMoney, formatTransactionDay, formatTransactionTime, referenceLabel, transactionType } from '../utils/walletDisplay'

// Req 89: the signed-in Advising Student's own wallet balance and transaction history (refund credits and
// payment debits, each with its amount, date, related request or payment, and the balance after it).
//   loading -> skeleton, then the balance and the table
//   empty   -> the balance plus an info Alert
//   error   -> an error Alert + "Try again"; a 401 logs the user out
function WalletPage({ token, onSessionExpired, active = true }) {
  const [state, setState] = useState({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const headingRef = useRef(null)

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!active) return undefined
    let cancelled = false
    const controller = new AbortController()
    getMyWallet(token, controller.signal)
      .then((wallet) => {
        if (!cancelled) setState({ status: 'loaded', ...wallet })
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setState({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [token, attempt, onSessionExpired, active])

  const retry = () => {
    headingRef.current?.focus()
    setState({ status: 'loading' })
    setAttempt((n) => n + 1)
  }

  return (
    <main className="page page-top">
      <Card wide className="card-wallet">
        <h1 ref={headingRef} tabIndex={-1}>
          My wallet
        </h1>

        {state.status === 'loading' && (
          <div role="status">
            <span className="visually-hidden">Loading your wallet...</span>
            <div aria-hidden="true">
              <Skeleton width={220} height={44} />
              <Skeleton height={160} className="wallet-skeleton-table" />
            </div>
          </div>
        )}

        {state.status === 'loaded' && (
          <>
            <div className="wallet-balance">
              <span className="wallet-balance-label">Current balance</span>
              <span className="wallet-balance-value">{formatMoney(state.balance, state.currency)}</span>
              <span className="wallet-balance-meta">
                {state.transactions.length} transaction{state.transactions.length === 1 ? '' : 's'}
              </span>
            </div>

            <h2 className="wallet-history-heading">Transaction history</h2>
            {state.transactions.length === 0 ? (
              <Alert tone="info">You have no wallet transactions yet. Refunds and wallet payments will appear here.</Alert>
            ) : (
              <div className="account-table-wrap">
                <table className="account-table wallet-table">
                  <thead>
                    <tr>
                      <th scope="col">Date</th>
                      <th scope="col">Type</th>
                      <th scope="col">Related to</th>
                      <th scope="col" className="wallet-amount">Amount</th>
                      <th scope="col" className="wallet-amount">Balance after</th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.transactions.map((t) => {
                      const type = transactionType(t.type)
                      return (
                        <tr key={t.id}>
                          <td className="wallet-date">
                            <time dateTime={t.createdAt}>
                              {formatTransactionDay(t.createdAt)}
                              <span className="details-meta">{formatTransactionTime(t.createdAt)}</span>
                            </time>
                          </td>
                          <td>
                            <Badge tone={type.tone}>{type.label}</Badge>
                          </td>
                          <td className="wallet-reference">
                            {referenceLabel(t.reference)}
                            {t.description && <span className="details-meta">{t.description}</span>}
                          </td>
                          <td className={`wallet-amount wallet-amount-${type.tone}`}>
                            {type.sign}
                            {formatMoney(t.amount, state.currency)}
                          </td>
                          <td className="wallet-amount">{formatMoney(t.balanceAfter, state.currency)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {state.status === 'error' && (
          <>
            <Alert tone="error">{state.message}</Alert>
            <Button variant="secondary" onClick={retry}>
              Try again
            </Button>
          </>
        )}
      </Card>
    </main>
  )
}

export default WalletPage
