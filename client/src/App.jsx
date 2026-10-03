import { useState } from 'react'
import { loadSession, saveSession } from './auth/session'
import HomePage from './pages/HomePage'
import LoginPage from './pages/LoginPage'
import './App.css'

function App() {
  const [session, setSession] = useState(loadSession)

  const handleLoggedIn = (newSession) => {
    saveSession(newSession)
    setSession(newSession)
  }

  return session ? (
    <HomePage user={session.user} />
  ) : (
    <LoginPage onLoggedIn={handleLoggedIn} />
  )
}

export default App
