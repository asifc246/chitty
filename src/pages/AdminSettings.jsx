import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../supabase'
import { useChitData, useEligible } from '../lib/useChitData'
import { inr, fmtDate, fmtDateTime, toLocalInput, fromLocalInput } from '../lib/format'
import { ErrorBox, Loading } from '../components/Status'

// Next month's 5th at 7 pm, and the 3rd for payments: sensible starting values.
function defaultDates() {
  const now = new Date()
  const spin = new Date(now.getFullYear(), now.getMonth() + 1, 5, 19, 0)
  const pay = new Date(now.getFullYear(), now.getMonth() + 1, 3)
  const pad = (n) => String(n).padStart(2, '0')
  return {
    spin: toLocalInput(spin.toISOString()),
    pay: `${pay.getFullYear()}-${pad(pay.getMonth() + 1)}-${pad(pay.getDate())}`,
  }
}

const isoDate = (iso) => (iso ? toLocalInput(iso).slice(0, 10) : '')

export default function AdminSettings() {
  const d = useChitData()
  const filled = useRef(false)
  const [name, setName] = useState('')
  const [monthly, setMonthly] = useState('5000')
  const [months, setMonths] = useState('10')
  const [firstSpin, setFirstSpin] = useState('')
  const [firstPay, setFirstPay] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')

  // Schedule row editing
  const [editMonth, setEditMonth] = useState(null)
  const [editSpin, setEditSpin] = useState('')
  const [editPay, setEditPay] = useState('')
  const [recMonth, setRecMonth] = useState(null)
  const [recMember, setRecMember] = useState('')
  const [recDate, setRecDate] = useState('')

  // Reset
  const [showReset, setShowReset] = useState(false)
  const [resetText, setResetText] = useState('')

  const firstOpen = (d.cycles || []).find((c) => c.status === 'open') || null
  const eligible = useEligible(firstOpen?.month_no)

  // Fill the form once, from the saved chit (or sensible defaults).
  useEffect(() => {
    if (d.loading || filled.current) return
    filled.current = true
    const first = (d.cycles || []).find((c) => c.month_no === 1)
    const def = defaultDates()
    const activeCount = (d.profiles || []).filter((p) => p.active).length
    if (d.chit) {
      setName(d.chit.name)
      setMonthly(String(d.chit.monthly_amount))
      setMonths(String(d.chit.total_months))
    } else {
      setName('')
      setMonthly('5000')
      setMonths(String(activeCount > 1 ? activeCount : 10))
    }
    setFirstSpin(first ? toLocalInput(first.spin_opens_at) : def.spin)
    setFirstPay(first ? first.pay_by : def.pay)
  }, [d])

  if (d.loading) return <Loading />
  if (d.error) return <ErrorBox text={d.error} />

  const firstTime = d.noChit
  const cycles = d.cycles || []
  const activeCount = (d.profiles || []).filter((p) => p.active).length
  const amount = parseInt(monthly, 10) || 0
  const total = parseInt(months, 10) || 0
  const doneCycles = cycles.filter((c) => c.status === 'done')
  const lastDone = doneCycles[doneCycles.length - 1] || null
  const nameOf = Object.fromEntries((d.profiles || []).map((p) => [p.id, p.full_name]))

  function clearMessages() {
    setError('')
    setSaved('')
  }

  async function rpc(fn, args, okMessage) {
    clearMessages()
    setBusy(true)
    const { error } = await supabase.rpc(fn, args)
    setBusy(false)
    if (error) {
      setError(error.message)
      return false
    }
    if (okMessage) setSaved(okMessage)
    d.reload()
    return true
  }

  async function save(e) {
    e.preventDefault()
    await rpc('admin_save_chit', {
      p_name: name,
      p_monthly_amount: amount,
      p_total_months: total,
      p_first_spin: fromLocalInput(firstSpin),
      p_first_pay_by: firstPay || null,
    }, firstTime ? 'The chit is set up.' : 'Saved.')
  }

  async function saveMonth(m) {
    if (await rpc('admin_update_cycle', {
      p_month: m,
      p_spin_opens_at: fromLocalInput(editSpin),
      p_pay_by: editPay || null,
    }, `Month ${m} dates updated.`)) setEditMonth(null)
  }

  async function recordWinner(m) {
    if (!recMember) {
      setError('Choose who won that month.')
      return
    }
    if (await rpc('admin_record_winner', {
      p_month: m,
      p_member: recMember,
      p_on: recDate || null,
    }, `Month ${m} recorded: ${nameOf[recMember]} won.`)) {
      setRecMonth(null)
      setRecMember('')
    }
  }

  async function undo(c) {
    if (!window.confirm(`Undo month ${c.month_no}? ${nameOf[c.winner_id]} goes back on the wheel and the month opens again.`)) return
    await rpc('admin_reopen', { p_month: c.month_no }, `Month ${c.month_no} is open again.`)
  }

  async function resetChit() {
    if (await rpc('admin_reset_chit', { p_confirm: resetText }, 'The chit has been reset. Set it up again below.')) {
      setShowReset(false)
      setResetText('')
      filled.current = false
    }
  }

  function startEdit(c) {
    setRecMonth(null)
    setEditMonth(c.month_no)
    setEditSpin(toLocalInput(c.spin_opens_at))
    setEditPay(c.pay_by)
  }

  function startRecord(c) {
    setEditMonth(null)
    setRecMonth(c.month_no)
    setRecMember('')
    setRecDate(isoDate(c.spin_opens_at))
  }

  return (
    <div className="stack-24">
      <div className="stack-6">
        <span className="eyebrow">Admin</span>
        <h1 className="h1">{firstTime ? 'Set up the chit' : 'Chit settings'}</h1>
        <p className="muted">
          {firstTime
            ? 'Enter the chit details. You can change them later.'
            : 'Change the chit details and the monthly schedule. Months that have already been won keep their winner.'}
        </p>
      </div>

      {error && <div className="alert alert-red" role="alert">{error}</div>}
      {saved && (
        <div className="alert alert-green" role="status">
          {saved}{' '}
          {!firstTime && activeCount < 2 ? <Link to="/admin/members">Now add the members →</Link> : null}
        </div>
      )}

      <div className="two-col">
        <section className="card main-col stack-16">
          <h2 className="h3">Chit details</h2>
          <form className="stack-16" onSubmit={save}>
            <div className="field">
              <label htmlFor="c-name">Chit name</label>
              <input id="c-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Family Chit 2027" />
            </div>
            <div className="grid-2 gap-16">
              <div className="field">
                <label htmlFor="c-amount">Monthly amount (₹)</label>
                <input id="c-amount" type="number" min="1" step="1" required value={monthly}
                  onChange={(e) => setMonthly(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="c-months">Number of months</label>
                <input id="c-months" type="number" min={Math.max(1, doneCycles.length)} max="120" step="1" required value={months}
                  onChange={(e) => setMonths(e.target.value)} />
              </div>
            </div>
            <div className="grid-2 gap-16">
              <div className="field">
                <label htmlFor="c-spin">Month 1 spin date and time</label>
                <input id="c-spin" type="datetime-local" required value={firstSpin}
                  onChange={(e) => setFirstSpin(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="c-pay">Month 1 payment due</label>
                <input id="c-pay" type="date" required value={firstPay} onChange={(e) => setFirstPay(e.target.value)} />
              </div>
            </div>
            <p className="muted small">
              Each later month is one month after the one before, at the same time. Started the chit earlier?
              Put the real month 1 date here (it can be in the past), then record the past winners in the schedule below.
            </p>
            <button className="btn btn-primary btn-lg self-start" disabled={busy}>
              {busy ? 'Saving…' : firstTime ? 'Set up the chit' : 'Save changes'}
            </button>
          </form>
        </section>

        <aside className="side-col stack-24">
          <section className="card stack-12">
            <h2 className="h3">How it adds up</h2>
            <div className="stack-10 small">
              <div className="row-between"><span className="muted">Members in the chit</span><b>{activeCount}</b></div>
              <div className="row-between"><span className="muted">Each pays every month</span><b>{inr(amount)}</b></div>
              <div className="row-between"><span className="muted">Winner gets each month</span><b>{inr(amount * activeCount)}</b></div>
              <div className="row-between"><span className="muted">Months</span><b>{total}</b></div>
            </div>
            {activeCount > 0 && total > 0 && activeCount !== total && (
              <div className="alert alert-amber small">
                You have {activeCount} member{activeCount === 1 ? '' : 's'} and {total} month{total === 1 ? '' : 's'}.
                Usually these match, so everyone wins exactly once.
              </div>
            )}
            {activeCount === 0 && (
              <p className="muted small">No members yet. <Link to="/admin/members">Add members</Link></p>
            )}
          </section>
        </aside>
      </div>

      {!firstTime && (
        <section className="card flush">
          <div className="card-head">
            <h2 className="h3">Schedule</h2>
            <span className="muted small">
              Change any month’s dates. For months that finished before you used this app, use “Record past winner”, in order.
            </span>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Month</th>
                  <th scope="col">Spin date</th>
                  <th scope="col">Payment due</th>
                  <th scope="col">Status</th>
                  <th scope="col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {cycles.map((c) => {
                  if (editMonth === c.month_no) {
                    return (
                      <tr key={c.month_no}>
                        <td>M{c.month_no}</td>
                        <td>
                          <input className="table-input" type="datetime-local" aria-label={`Month ${c.month_no} spin date`}
                            value={editSpin} onChange={(e) => setEditSpin(e.target.value)} />
                        </td>
                        <td>
                          <input className="table-input" type="date" aria-label={`Month ${c.month_no} payment due`}
                            value={editPay} onChange={(e) => setEditPay(e.target.value)} />
                        </td>
                        <td colSpan="2">
                          <div className="row-actions">
                            <button className="btn btn-primary" onClick={() => saveMonth(c.month_no)} disabled={busy}>Save</button>
                            <button className="btn btn-outline" onClick={() => setEditMonth(null)}>Cancel</button>
                          </div>
                        </td>
                      </tr>
                    )
                  }
                  if (recMonth === c.month_no) {
                    return (
                      <tr key={c.month_no} className="row-highlight">
                        <td>M{c.month_no}</td>
                        <td colSpan="4">
                          <div className="inline-form">
                            <div className="field">
                              <label htmlFor={`rw-${c.month_no}`}>Who won month {c.month_no}?</label>
                              <select id={`rw-${c.month_no}`} value={recMember} onChange={(e) => setRecMember(e.target.value)}>
                                <option value="">Choose a member…</option>
                                {(eligible || []).map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
                              </select>
                            </div>
                            <div className="field">
                              <label htmlFor={`rd-${c.month_no}`}>Date it happened</label>
                              <input id={`rd-${c.month_no}`} type="date" value={recDate} onChange={(e) => setRecDate(e.target.value)} />
                            </div>
                            <div className="row-wrap">
                              <button className="btn btn-primary" onClick={() => recordWinner(c.month_no)} disabled={busy}>Save winner</button>
                              <button className="btn btn-outline" onClick={() => setRecMonth(null)}>Cancel</button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )
                  }
                  const isFirstOpen = firstOpen && c.month_no === firstOpen.month_no
                  const isLastDone = lastDone && c.month_no === lastDone.month_no
                  return (
                    <tr key={c.month_no}>
                      <td>M{c.month_no}</td>
                      <td>{fmtDateTime(c.spin_opens_at)}</td>
                      <td>{fmtDate(c.pay_by)}</td>
                      <td>
                        {c.status === 'done'
                          ? <span className="badge badge-gray">Won by {nameOf[c.winner_id] || '—'}</span>
                          : isFirstOpen
                            ? <span className="badge badge-green">Current</span>
                            : <span className="badge badge-blue">Upcoming</span>}
                      </td>
                      <td>
                        <div className="row-actions">
                          <button className="link-btn" onClick={() => startEdit(c)}>Edit dates</button>
                          {isFirstOpen && (
                            <button className="link-btn" onClick={() => startRecord(c)}>Record past winner</button>
                          )}
                          {isLastDone && (
                            <button className="link-btn link-danger" onClick={() => undo(c)} disabled={busy}>Undo</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {!firstTime && (
        <section className="card danger-zone stack-12">
          <h2 className="h3">Reset the whole chit</h2>
          <p className="muted small">
            Deletes the chit details, every month, every winner and every payment record, so you can start a new chit.
            Members and their logins are kept. This can’t be undone.
          </p>
          {!showReset ? (
            <button className="btn btn-danger-outline self-start" onClick={() => { clearMessages(); setShowReset(true) }}>
              Reset chit…
            </button>
          ) : (
            <div className="inline-form">
              <div className="field">
                <label htmlFor="reset-word">Type RESET to confirm</label>
                <input id="reset-word" value={resetText} onChange={(e) => setResetText(e.target.value)} autoComplete="off" />
              </div>
              <div className="row-wrap">
                <button className="btn btn-danger" onClick={resetChit} disabled={busy || resetText !== 'RESET'}>
                  Delete everything and reset
                </button>
                <button className="btn btn-outline" onClick={() => { setShowReset(false); setResetText('') }}>Cancel</button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
