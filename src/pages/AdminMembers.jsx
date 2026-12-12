import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth'
import { supabase } from '../supabase'
import { makePassword } from '../lib/format'
import { Loading } from '../components/Status'

export default function AdminMembers() {
  const { user } = useAuth()
  const [list, setList] = useState(null)
  const [wonIn, setWonIn] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  // Add form
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState(makePassword())
  const [created, setCreated] = useState(null)
  const [copied, setCopied] = useState(false)

  // Row editing
  const [editId, setEditId] = useState(null)
  const [editName, setEditName] = useState('')
  const [editPhone, setEditPhone] = useState('')
  const [pwId, setPwId] = useState(null)
  const [newPw, setNewPw] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    const [m, c] = await Promise.all([
      supabase.rpc('admin_list_members'),
      supabase.from('cycles').select('month_no, winner_id').not('winner_id', 'is', null),
    ])
    if (m.error) setError(m.error.message)
    setList(m.data || [])
    setWonIn(Object.fromEntries((c.data || []).map((r) => [r.winner_id, r.month_no])))
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function addMember(e) {
    e.preventDefault()
    setError('')
    setNotice('')
    setCopied(false)
    setCreated(null)
    setBusy(true)
    const { error } = await supabase.rpc('admin_create_member', {
      p_email: email,
      p_password: password,
      p_full_name: name,
      p_phone: phone || null,
    })
    setBusy(false)
    if (error) {
      setError(error.message)
      return
    }
    setCreated({ name: name.trim(), email: email.trim().toLowerCase(), password })
    setName('')
    setEmail('')
    setPhone('')
    setPassword(makePassword())
    load()
  }

  async function copyDetails() {
    if (!created) return
    const text = `Chitty sign-in for ${created.name}\nWebsite: ${window.location.origin}\nEmail: ${created.email}\nPassword: ${created.password}`
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  async function update(m, changes) {
    setError('')
    setNotice('')
    setBusy(true)
    const { error } = await supabase.rpc('admin_update_member', {
      p_id: m.id,
      p_full_name: changes.full_name ?? m.full_name,
      p_phone: changes.phone !== undefined ? changes.phone : m.phone,
      p_active: changes.active !== undefined ? changes.active : m.active,
    })
    setBusy(false)
    if (error) setError(error.message)
    return !error
  }

  async function saveEdit(m) {
    if (await update(m, { full_name: editName, phone: editPhone })) {
      setEditId(null)
      load()
    }
  }

  async function toggleActive(m) {
    const isMe = m.id === user.id
    const msg = m.active
      ? isMe
        ? 'Leave the chit? You stay admin, but you won’t be on the wheel or pay each month.'
        : `Remove ${m.full_name} from the chit? They won’t be able to sign in, and they’ll come off the wheel and the payments list.`
      : isMe
        ? 'Take part in the chit? You’ll be on the wheel and pay each month.'
        : `Bring ${m.full_name} back into the chit?`
    if (!window.confirm(msg)) return
    if (await update(m, { active: !m.active })) load()
  }

  async function savePassword(m) {
    setError('')
    setNotice('')
    setBusy(true)
    const { error } = await supabase.rpc('admin_set_password', { p_id: m.id, p_password: newPw })
    setBusy(false)
    if (error) {
      setError(error.message)
      return
    }
    setNotice(`New password for ${m.full_name}: ${newPw}`)
    setPwId(null)
  }

  if (!list) return <Loading />

  const inChit = list.filter((m) => m.active).length
  const removed = list.filter((m) => !m.active && !m.is_admin).length

  return (
    <div className="stack-24">
      <div className="stack-6">
        <span className="eyebrow">Admin</span>
        <h1 className="h1">Members</h1>
        <p className="muted">
          {inChit} in the chit{removed > 0 && ` · ${removed} removed`}. Everyone here signs in with their email and password.
        </p>
      </div>

      {error && <div className="alert alert-red" role="alert">{error}</div>}
      {notice && <div className="alert alert-green" role="status">{notice}</div>}

      <div className="two-col">
        <section className="card flush main-col">
          <div className="card-head">
            <h2 className="h3">Everyone</h2>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Email</th>
                  <th scope="col">Phone</th>
                  <th scope="col">Status</th>
                  <th scope="col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {list.length === 0 && (
                  <tr><td colSpan="5" className="muted">No members yet. Add the first one.</td></tr>
                )}
                {list.map((m) => {
                  const isMe = m.id === user.id
                  if (editId === m.id) {
                    return (
                      <tr key={m.id}>
                        <td colSpan="5">
                          <div className="inline-form">
                            <div className="field">
                              <label htmlFor={`en-${m.id}`}>Name</label>
                              <input id={`en-${m.id}`} value={editName} onChange={(e) => setEditName(e.target.value)} />
                            </div>
                            <div className="field">
                              <label htmlFor={`ep-${m.id}`}>Phone</label>
                              <input id={`ep-${m.id}`} value={editPhone} onChange={(e) => setEditPhone(e.target.value)} />
                            </div>
                            <div className="row-wrap">
                              <button className="btn btn-primary" onClick={() => saveEdit(m)} disabled={busy}>Save</button>
                              <button className="btn btn-outline" onClick={() => setEditId(null)}>Cancel</button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )
                  }
                  if (pwId === m.id) {
                    return (
                      <tr key={m.id}>
                        <td colSpan="5">
                          <div className="inline-form">
                            <div className="field">
                              <label htmlFor={`pw-${m.id}`}>New password for {m.full_name}</label>
                              <div className="input-with-btn">
                                <input id={`pw-${m.id}`} value={newPw} onChange={(e) => setNewPw(e.target.value)} />
                                <button type="button" className="btn btn-outline" onClick={() => setNewPw(makePassword())}>New</button>
                              </div>
                            </div>
                            <div className="row-wrap">
                              <button className="btn btn-primary" onClick={() => savePassword(m)} disabled={busy}>Set password</button>
                              <button className="btn btn-outline" onClick={() => setPwId(null)}>Cancel</button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )
                  }
                  return (
                    <tr key={m.id} className={m.active ? '' : 'row-faded'}>
                      <th scope="row">
                        {m.full_name} {isMe && <span className="muted">(you)</span>}
                        {wonIn[m.id] && <div className="muted small">Won month {wonIn[m.id]}</div>}
                      </th>
                      <td>{m.email}</td>
                      <td>{m.phone || <span className="muted">—</span>}</td>
                      <td>
                        {m.is_admin && <span className="badge badge-amber">Admin</span>}{' '}
                        {m.active
                          ? <span className="badge badge-green">In the chit</span>
                          : <span className="badge badge-gray">{isMe ? 'Not in the chit' : 'Removed'}</span>}
                      </td>
                      <td>
                        <div className="row-actions">
                          <button className="link-btn" onClick={() => { setEditId(m.id); setEditName(m.full_name); setEditPhone(m.phone || ''); setPwId(null) }}>Edit</button>
                          {!isMe && (
                            <button className="link-btn" onClick={() => { setPwId(m.id); setNewPw(makePassword()); setEditId(null) }}>Password</button>
                          )}
                          <button className="link-btn" onClick={() => toggleActive(m)} disabled={busy}>
                            {m.active ? (isMe ? 'Leave chit' : 'Remove') : isMe ? 'Join chit' : 'Restore'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>

        <aside className="side-col stack-24">
          <section className="card stack-16">
            <h2 className="h3">Add a member</h2>
            <form className="stack-14" onSubmit={addMember}>
              <div className="field">
                <label htmlFor="m-name">Full name</label>
                <input id="m-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Priya Sharma" />
              </div>
              <div className="field">
                <label htmlFor="m-email">Email (used to sign in)</label>
                <input id="m-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="priya@gmail.com" />
              </div>
              <div className="field">
                <label htmlFor="m-phone">Phone (optional)</label>
                <input id="m-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210" />
              </div>
              <div className="field">
                <label htmlFor="m-pw">Starting password</label>
                <div className="input-with-btn">
                  <input id="m-pw" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} />
                  <button type="button" className="btn btn-outline" onClick={() => setPassword(makePassword())}>New</button>
                </div>
              </div>
              <button className="btn btn-primary btn-lg" disabled={busy}>{busy ? 'Adding…' : 'Add member'}</button>
            </form>
          </section>

          {created && (
            <section className="card stack-12 created-box">
              <h2 className="h3">{created.name} can sign in now</h2>
              <p className="muted small">Send them these details (they can change the password later with “Forgot password?”):</p>
              <div className="creds">
                <div><span className="muted">Website</span> {window.location.origin}</div>
                <div><span className="muted">Email</span> {created.email}</div>
                <div><span className="muted">Password</span> {created.password}</div>
              </div>
              <button className="btn btn-outline" onClick={copyDetails}>{copied ? 'Copied ✓' : 'Copy details'}</button>
            </section>
          )}
        </aside>
      </div>
    </div>
  )
}
