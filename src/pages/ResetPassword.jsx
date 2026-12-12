import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../auth'
import { supabase } from '../supabase'
import { Loading } from '../components/Status'

// Opened from the password-reset email (and the first-time invite email).
export default function ResetPassword() {
  const { session, loading } = useAuth()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  if (loading) return <Loading />

  async function save(e) {
    e.preventDefault()
    if (password.length < 8) {
      setError('Use at least 8 characters.')
      return
    }
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (error) setError(error.message)
    else navigate('/', { replace: true })
  }

  return (
    <div className="center-page">
      <div className="card narrow">
        <h1 className="h2">Set a new password</h1>
        {!session ? (
          <p className="muted">This link has expired. Go back to sign in and tap “Forgot password?” again.</p>
        ) : (
          <form className="stack-16" onSubmit={save}>
            <div className="field">
              <label htmlFor="newpw">New password</label>
              <input id="newpw" type="password" autoComplete="new-password" value={password}
                onChange={(e) => setPassword(e.target.value)} />
            </div>
            {error && <div className="alert alert-red" role="alert">{error}</div>}
            <button className="btn btn-primary btn-lg" disabled={busy}>Save password</button>
          </form>
        )}
      </div>
    </div>
  )
}
