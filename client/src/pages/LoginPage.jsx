import LoginForm from '../components/LoginForm'

function LoginPage({ onLoggedIn }) {
  return (
    <main className="page">
      <section className="card">
        <h1>University Scheduling System</h1>
        <p className="subtitle">Log in with your GUC email and password.</p>
        <LoginForm onLoggedIn={onLoggedIn} />
      </section>
    </main>
  )
}

export default LoginPage
