import { useEffect, useRef, useState } from 'react'
import { getAccountManagementUsers, setAccountActiveStatus } from '../api/userApi'
import Alert from '../components/ui/Alert'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import ConfirmAction from '../components/ConfirmAction'
import { roleLabel } from '../utils/roles'

// Req 10 (Administrator): account access changes are explicit, and the page keeps the user record
// in its list after deactivation to make clear that no academic or scheduling history was deleted.
// The signed-in administrator's own row has no button: they can't lock themselves out (the server refuses too).
function AccountManagementPage({ user: currentUser, token, onSessionExpired }) {
  const [state, setState] = useState({ status: 'loading' })
  const [updatingId, setUpdatingId] = useState(null)
  const [notice, setNotice] = useState(null)
  const headingRef = useRef(null)
  const noticeRef = useRef(null)

  const load = () => {
    setState({ status: 'loading' })
    getAccountManagementUsers(token)
      .then(({ users }) => setState({ status: 'loaded', users }))
      .catch((error) => {
        if (error.status === 401) onSessionExpired(error.message)
        else setState({ status: 'error', message: error.message })
      })
  }

  useEffect(() => {
    let cancelled = false
    getAccountManagementUsers(token)
      .then(({ users }) => {
        if (!cancelled) setState({ status: 'loaded', users })
      })
      .catch((error) => {
        if (cancelled) return
        if (error.status === 401) onSessionExpired(error.message)
        else setState({ status: 'error', message: error.message })
      })
    return () => {
      cancelled = true
    }
  }, [token, onSessionExpired]) // Navigation does not re-mount this page; the header switches pages independently.

  useEffect(() => {
    if (notice) noticeRef.current?.focus()
    else headingRef.current?.focus()
  }, [notice])

  // `confirmed`: run from the deactivation panel, which shows the error itself and stays open.
  const changeStatus = async (user, confirmed = false) => {
    const nextStatus = !user.isActive
    setNotice(null)
    setUpdatingId(user.id)
    try {
      const { user: updated } = await setAccountActiveStatus(token, user.id, nextStatus)
      setState((current) => ({
        status: 'loaded',
        users: current.users.map((entry) => (entry.id === updated.id ? updated : entry)),
      }))
      setNotice(`${updated.fullName}'s account was ${updated.isActive ? 'activated' : 'deactivated'}.`)
    } catch (error) {
      if (error.status === 401) onSessionExpired(error.message)
      else if (confirmed) throw error
      else setNotice({ error: error.message })
    } finally {
      setUpdatingId(null)
    }
  }

  return (
    <main className="page page-top">
      <Card wide>
        <h1 ref={headingRef} tabIndex={-1}>Account management</h1>
        <p className="subtitle">Activate or deactivate accounts. Deactivation blocks sign-in but keeps the user&apos;s records and history.</p>

        {notice && (
          <Alert tone={typeof notice === 'string' ? 'success' : 'error'} ref={noticeRef}>
            {typeof notice === 'string' ? notice : notice.error}
          </Alert>
        )}

        {state.status === 'loading' && <p>Loading accounts...</p>}
        {state.status === 'error' && (
          <>
            <Alert tone="error">{state.message}</Alert>
            <Button onClick={load}>Try again</Button>
          </>
        )}
        {state.status === 'loaded' && (
          <div className="account-table-wrap">
            <table className="account-table">
              <thead>
                <tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th><span className="visually-hidden">Action</span></th></tr>
              </thead>
              <tbody>
                {state.users.map((user) => (
                  <tr key={user.id}>
                    <th scope="row">{user.fullName}</th>
                    <td data-label="Email">{user.email}</td>
                    <td data-label="Role">{roleLabel(user.role)}</td>
                    <td data-label="Status">{user.isActive ? 'Active' : 'Inactive'}</td>
                    <td className="account-table-action">
                      {user.id === currentUser?.id ? (
                        <span className="field-hint">Your account</span>
                      ) : user.isActive ? (
                        <ConfirmAction
                          label="Deactivate"
                          variant="destructive"
                          disabled={updatingId !== null}
                          title={`Deactivate ${user.fullName}'s account?`}
                          confirmLabel="Deactivate account"
                          loadingText="Deactivating..."
                          onConfirm={() => changeStatus(user, true)}
                        >
                          <p>They can&apos;t sign in until the account is activated again. Their records and history are kept.</p>
                        </ConfirmAction>
                      ) : (
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={updatingId === user.id}
                          loadingText="Activating..."
                          onClick={() => changeStatus(user)}
                        >
                          Activate
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </main>
  )
}

export default AccountManagementPage
