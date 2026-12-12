import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, Route, Routes } from 'react-router-dom'
import { supabase } from '../supabase'
import AdminMembers from './AdminMembers'
import AdminSettings from './AdminSettings'
import AdminPayments from './AdminPayments'
import { useChitData, useEligible } from '../lib/useChitData'
import { inr, firstName, fmtDate, fmtDateTime } from '../lib/format'
import Wheel, { SPIN_MS, restingRotation, spinRotation } from '../components/Wheel'
import { AdminHeader } from '../components/Header'
import { ErrorBox, Loading } from '../components/Status'

const METHOD_LABEL = {
  member_spin: ['Member spin', 'badge-blue'],
  admin_random: ['Admin random', 'badge-purple'],
  admin_set: ['Admin set', 'badge-amber'],
  recorded: ['Recorded (past month)', 'badge-gray'],
}
const PAY_METHOD = { upi: 'UPI', cash: 'Cash', bank: 'Bank', marked: 'Marked by you' }

export default function Admin() {
  return (
    <div className="page">
      <AdminHeader />
      <main className="container">
        <Routes>
          <Route index element={<AdminBody />} />
          <Route path="payments" element={<AdminPayments />} />
          <Route path="members" element={<AdminMembers />} />
          <Route path="settings" element={<AdminSettings />} />
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Routes>
      </main>
    </div>
  )
}

function AdminBody() {
  const d = useChitData()
  const [adminRows, setAdminRows] = useState({})
  const [pending, setPending] = useState([])
  const [focus, setFocus] = useState(null)
  const [mode, setMode] = useState('random')
  const [chosen, setChosen] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [anim, setAnim] = useState({ month: null, rotation: 0, spinning: false })
  const animMonth = useRef(null)
  const timer = useRef(null)

  const loadAdmin = useCallback(async () => {
    const [ca, pp] = await Promise.all([
      supabase.from('cycle_admin').select('*'),
      supabase.from('payments').select('*').eq('status', 'pending').order('created_at'),
    ])
    setAdminRows(Object.fromEntries((ca.data || []).map((r) => [r.month_no, r])))
    setPending(pp.data || [])
  }, [])

  useEffect(() => {
    loadAdmin()
  }, [loadAdmin, d.cycles, d.payments])
  useEffect(() => () => clearTimeout(timer.current), [])

  const viewCycle = useMemo(() => {
    if (d.loading || d.error) return null
    if (focus) return d.cycles.find((c) => c.month_no === focus) || null
    return d.current || d.lastDone
  }, [d, focus])
  const month = viewCycle?.month_no
  const eligible = useEligible(month)

  const startSpin = useCallback((m, winnerId, list) => {
    if (animMonth.current === m) return
    const idx = list.findIndex((e) => e.id === winnerId)
    if (idx < 0) return
    animMonth.current = m
    setFocus(m)
    setAnim((a) => ({ month: m, spinning: true, rotation: spinRotation(a.rotation, idx, list.length) }))
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setAnim((a) => ({ ...a, spinning: false })), SPIN_MS)
  }, [])

  // A member spun while the admin had this page open.
  const prev = useRef(null)
  useEffect(() => {
    if (!viewCycle || !eligible) return
    const p = prev.current
    prev.current = { month: viewCycle.month_no, status: viewCycle.status }
    if (p && p.month === viewCycle.month_no && p.status === 'open' && viewCycle.status === 'done') {
      startSpin(viewCycle.month_no, viewCycle.winner_id, eligible)
    }
  }, [viewCycle, eligible, startSpin])

  async function call(fn, args) {
    setError('')
    setBusy(true)
    const res = await supabase.rpc(fn, args)
    setBusy(false)
    if (res.error) setError(res.error.message)
    return res
  }

  async function spinNow() {
    const { data, error } = await call('spin_wheel', { p_month: month })
    if (!error) startSpin(month, data, eligible)
    d.reload()
    loadAdmin()
  }
  async function setWinner() {
    if (!chosen) return
    const { error } = await call('admin_set_winner', { p_month: month, p_member: chosen })
    if (!error) setChosen(null)
    loadAdmin()
  }
  async function clearWinner() {
    await call('admin_clear_winner', { p_month: month })
    setMode('pick')
    loadAdmin()
  }
  async function reopen() {
    if (!window.confirm(`Undo the spin for month ${month}? The wheel will open again for everyone.`)) return
    const { error } = await call('admin_reopen', { p_month: month })
    if (!error) {
      animMonth.current = null
      setAnim((a) => ({ ...a, month: null, spinning: false }))
      setFocus(null)
      prev.current = null
    }
    d.reload()
    loadAdmin()
  }
  async function review(id, status) {
    await call('admin_review_payment', { p_id: id, p_status: status })
    d.reload()
    loadAdmin()
  }
  async function viewProof(path) {
    const { data, error } = await supabase.storage.from('proofs').createSignedUrl(path, 120)
    if (error) setError(error.message)
    else window.open(data.signedUrl, '_blank', 'noopener')
  }

  if (d.loading) return <Loading />
  if (d.error) return <ErrorBox text={d.error} />
  if (d.noChit) return <Navigate to="/admin/settings" replace />

  const { chit, members, nameOf, wonIn, cycles, current, lastDone, latest } = d
  const pot = chit.monthly_amount * members.length
  const list = eligible || []
  const row = month ? adminRows[month] : null
  const done = viewCycle?.status === 'done'
  const isAnim = anim.month === month
  const spinning = isAnim && anim.spinning
  const winnerIdx = done ? list.findIndex((e) => e.id === viewCycle.winner_id) : -1
  const rotation = isAnim ? anim.rotation : done ? restingRotation(winnerIdx, list.length) : 0
  const preset = !done && row?.preset_winner_id ? row.preset_winner_id : null
  const phase = !viewCycle ? 'none' : spinning ? 'spinning' : done ? 'done' : preset ? 'set' : 'open'
  const isLatestDone = done && lastDone?.month_no === month
  const paidCount = members.filter((m) => latest[m.id]?.status === 'confirmed').length
  const unpaid = members.filter((m) => !latest[m.id] || latest[m.id].status === 'rejected')
  const history = cycles.filter((c) => c.status === 'done').reverse()

  const status = {
    none: ['No months set up', 'badge-gray'],
    open: ['Spin open · no one has spun yet', 'badge-green'],
    set: ['Winner set · waiting for spin', 'badge-amber'],
    spinning: ['Spinning…', 'badge-blue'],
    done: ['Spin closed', 'badge-gray'],
  }[phase]

  return (
    <div className="stack-24">
      <div className="page-head">
        <div className="stack-6">
          <span className="eyebrow">{chit.name} · {current ? `Month ${current.month_no} of ${chit.total_months}` : 'Finished'}</span>
          <h1 className="h1">Admin panel</h1>
          <p className="muted">
            {members.length} members · {inr(chit.monthly_amount)} a month · {inr(pot)} pot · {members.filter((m) => !wonIn[m.id]).length} still to win
          </p>
        </div>
      </div>

      {error && <div className="alert alert-red" role="alert">{error}</div>}

      <div className="two-col">
        <div className="main-col stack-24">
          <section className="card stack-18">
            <div className="row-between">
              <h2 className="h3">{viewCycle ? `Month ${month} winner` : "This month's winner"}</h2>
              <span className={`badge ${status[1]}`}>{status[0]}</span>
            </div>

            {viewCycle && (
              <div className="admin-spin">
                <div className="card dark wheel-box">
                  {eligible ? (
                    <Wheel names={list.map((e) => e.full_name)} rotation={rotation} spinning={spinning}
                      highlight={phase === 'done' ? winnerIdx : -1} size={260} />
                  ) : (
                    <div className="wheel-placeholder small">Loading wheel…</div>
                  )}
                  <span className="dark-note small">
                    {phase === 'done' ? `${firstName(nameOf[viewCycle.winner_id])} won` : phase === 'spinning' ? 'Spinning…' : 'Same wheel members see'}
                  </span>
                </div>

                <div className="admin-controls stack-16">
                  {phase === 'open' && (
                    <>
                      <div className="segmented" role="group" aria-label="How to choose">
                        <button className={mode === 'random' ? 'on' : ''} onClick={() => setMode('random')}>Random spin</button>
                        <button className={mode === 'pick' ? 'on' : ''} onClick={() => setMode('pick')}>Set winner</button>
                      </div>
                      {mode === 'random' ? (
                        <>
                          <p className="muted small">
                            Spins now and lands on one of the {list.length} eligible members at random. Members see the same spin live.
                            {new Date(viewCycle.spin_opens_at) > new Date() && ` (Members can spin from ${fmtDateTime(viewCycle.spin_opens_at)}.)`}
                          </p>
                          <button className="btn btn-primary btn-lg self-start" onClick={spinNow} disabled={busy || !eligible}>
                            Spin randomly
                          </button>
                        </>
                      ) : (
                        <>
                          <p className="muted small">
                            Choose who takes this month's pot. The spin still happens as normal, and the wheel lands on this person.
                          </p>
                          <div className="chips">
                            {list.map((e) => (
                              <button key={e.id} className={`chip-btn ${chosen === e.id ? 'on' : ''}`} onClick={() => setChosen(e.id)}>
                                {e.full_name}
                              </button>
                            ))}
                          </div>
                          <button className="btn btn-primary btn-lg self-start" onClick={setWinner} disabled={busy || !chosen}>
                            {chosen ? `Set ${firstName(list.find((e) => e.id === chosen)?.full_name)} as winner` : 'Choose a member first'}
                          </button>
                        </>
                      )}
                    </>
                  )}

                  {phase === 'set' && (
                    <>
                      <div className="callout callout-amber">
                        <span className="callout-label">Set to win · waiting for the spin</span>
                        <span className="callout-big">{nameOf[preset]}</span>
                        <span className="small">
                          Whoever spins next, you here or any member in the spin room, the wheel will land on {firstName(nameOf[preset])}.
                          Members see a normal spin.
                        </span>
                      </div>
                      <div className="row-wrap">
                        <button className="btn btn-primary btn-lg" onClick={spinNow} disabled={busy || !eligible}>Spin now</button>
                        <button className="btn btn-outline btn-lg" onClick={clearWinner} disabled={busy}>Change winner</button>
                      </div>
                    </>
                  )}

                  {phase === 'spinning' && <div className="callout">The wheel is spinning for everyone…</div>}

                  {phase === 'done' && (
                    <>
                      <div className="callout callout-teal">
                        <span className="callout-label">Winner for month {month}</span>
                        <span className="callout-big">{nameOf[viewCycle.winner_id]}</span>
                        <span className="small">
                          Receives {inr(pot)} · {METHOD_LABEL[row?.method]?.[0] || 'Recorded'}
                          {viewCycle.spun_by && ` · spun by ${nameOf[viewCycle.spun_by]}`}
                        </span>
                      </div>
                      <p className="muted small">
                        Members only see the spin and the winner. How the winner was chosen is shown to admins only.
                      </p>
                      <div className="row-wrap">
                        {current && current.month_no !== month && (
                          <button className="btn btn-primary" onClick={() => { setFocus(null); animMonth.current = null }}>
                            Go to month {current.month_no}
                          </button>
                        )}
                        {isLatestDone && (
                          <button className="btn btn-outline" onClick={reopen} disabled={busy}>Reopen spin</button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}
          </section>

          <section className="card flush">
            <div className="card-head">
              <h2 className="h3">Winner history</h2>
              <span className="admin-only-note">“How chosen” is visible to admins only</span>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Month</th>
                    <th scope="col">Winner</th>
                    <th scope="col">Amount</th>
                    <th scope="col">How chosen</th>
                  </tr>
                </thead>
                <tbody>
                  {history.length === 0 && (
                    <tr><td colSpan="4" className="muted">No spins yet.</td></tr>
                  )}
                  {history.map((c) => {
                    const m = METHOD_LABEL[adminRows[c.month_no]?.method]
                    return (
                      <tr key={c.month_no}>
                        <td>M{c.month_no}</td>
                        <th scope="row">{nameOf[c.winner_id]}</th>
                        <td>{inr(pot)}</td>
                        <td>
                          {m && <span className={`badge ${m[1]}`}>{m[0]}</span>}{' '}
                          <span className="muted">
                            {c.spun_by && `${adminRows[c.month_no]?.method === 'admin_set' ? 'spun' : 'by'} ${nameOf[c.spun_by]}`}
                            {c.spun_at && ` · ${fmtDate(c.spun_at.slice(0, 10))}`}
                          </span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <aside className="side-col stack-24">
          <section className="card stack-14">
            <div className="row-between">
              <h2 className="h3">Payments to confirm</h2>
              <span className="muted small">{paidCount} / {members.length} paid</span>
            </div>
            {pending.length === 0 && <p className="muted small">Nothing waiting.</p>}
            {pending.map((p) => (
              <div className="pay-card" key={p.id}>
                <div className="row-between small">
                  <b>{nameOf[p.member_id]}</b>
                  <span>{inr(p.amount)} · M{p.month_no}</span>
                </div>
                <span className="muted small">
                  {PAY_METHOD[p.pay_method]}{p.reference && ` · ${p.reference}`}
                  {p.proof_path && (
                    <> · <button className="link-btn" onClick={() => viewProof(p.proof_path)}>View screenshot</button></>
                  )}
                </span>
                <div className="grid-2">
                  <button className="btn btn-primary" onClick={() => review(p.id, 'confirmed')} disabled={busy}>Confirm</button>
                  <button className="btn btn-outline" onClick={() => review(p.id, 'rejected')} disabled={busy}>Reject</button>
                </div>
              </div>
            ))}
            {unpaid.length > 0 && (
              <div className="stack-6">
                <span className="small"><b>Not paid yet:</b></span>
                <span className="muted small">{unpaid.map((m) => m.full_name).join(', ')}</span>
              </div>
            )}
          </section>

          <section className="card stack-14">
            <h2 className="h3">Members</h2>
            <div className="stack-10 small">
              <div className="row-between"><span className="muted">Total</span><b>{members.length}</b></div>
              <div className="row-between"><span className="muted">Already won</span><b>{Object.keys(wonIn).length}</b></div>
            </div>
            <Link className="btn btn-outline" to="/admin/payments">Mark payments month by month</Link>
            <Link className="btn btn-outline" to="/admin/members">Add or manage members</Link>
            <Link className="btn btn-outline" to="/admin/settings">Chit settings &amp; schedule</Link>
          </section>
        </aside>
      </div>
    </div>
  )
}
