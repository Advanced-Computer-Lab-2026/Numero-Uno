import { useState } from 'react'
import { useSession } from './auth/useSession'
import AppHeader from './components/AppHeader'
import HomePage from './pages/HomePage'
import LoginPage from './pages/LoginPage'
import './App.css'

// The auth gate: signed-out users only ever get the login page, signed-in users get the header
// (with Log out) around whichever page is showing.
function App() {
  const { session, signIn, signOut } = useSession()
  const [logoutNotice, setLogoutNotice] = useState('')

  const handleLoggedIn = (newSession) => {
    setLogoutNotice('')
    signIn(newSession)
  }

  const handleLogout = () => {
    signOut()
    setLogoutNotice('You have been logged out.')
  }

  if (!session) return <LoginPage onLoggedIn={handleLoggedIn} initialNotice={logoutNotice} />

  return (
    <>
      <AppHeader user={session.user} onLogout={handleLogout} />
      <HomePage user={session.user} />
    </>
  )
}

export default App
