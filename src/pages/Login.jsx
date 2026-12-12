import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth'
import { supabase } from '../supabase'
import { Logo } from '../components/Header'
import { Loading } from '../components/Status'

export default function Login() {
  const { session, isAdmin, loading } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  if (loading) return <Loading />
  // Same sign-in for everyone; where you land depends on who you are.
  if (session) return <Navigate to={isAdmin ? '/admin' : '/'} replace />

  async function signIn(e) {
    e.preventDefault()
    setError('')
    setInfo('')
    setBusy(true)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    setBusy(false)
    if (error) {
      console.log('Sign-in error:', error)
      setError(error.message === 'Invalid login credentials' ? 'Wrong email or password.' : error.message)
    }
  }

  async function forgot() {
    setError('')
    setInfo('')
    if (!email.trim()) {
      setError('Type your email first, then tap “Forgot password?”.')
      return
    }
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: window.location.origin + '/reset',
    })
    if (error) setError(error.message)
    else setInfo('If that email is in the group, a reset link is on its way.')
  }

  return (
    <div className="center-page">
      <div className="login-shell">
        <section className="login-side">
          <Logo />
          <div className="stack-14">
            <h1 className="login-title">Our family chit, in one place.</h1>
            <p className="login-lead">See who has paid, spin for this month's winner together, and keep every month on record.</p>
          </div>
          <ul className="ticks">
            <li>Invite-only: friends and family</li>
            <li>One spin a month, seen by everyone</li>
          </ul>
        </section>

        <section className="login-form">
          <div className="stack-6">
            <h2 className="h2">Sign in</h2>
            <p className="muted">Welcome back. Sign in to see your chit.</p>
          </div>
          <form className="stack-16" onSubmit={signIn}>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input id="email" type="email" autoComplete="email" required value={email}
                onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
            </div>
            <div className="field">
              <div className="row-between">
                <label htmlFor="password">Password</label>
                <button type="button" className="link-btn" onClick={forgot}>Forgot password?</button>
              </div>
              <input id="password" type="password" autoComplete="current-password" required value={password}
                onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
            </div>
            {error && <div className="alert alert-red" role="alert">{error}</div>}
            {info && <div className="alert alert-green" role="status">{info}</div>}
            <button className="btn btn-primary btn-lg" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          </form>
          <p className="muted small">New to the group? Ask for an invite.</p>
        </section>
      </div>
    </div>
  )
}