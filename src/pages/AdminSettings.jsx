import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../supabase'
import { useChitData } from '../lib/useChitData'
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
  const [editMonth, setEditMonth] = useState(null)
  const [editSpin, setEditSpin] = useState('')
  const [editPay, setEditPay] = useState('')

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
    } else if (activeCount > 1) {
      setMonths(String(activeCount))
    }
    setFirstSpin(first ? toLocalInput(first.spin_opens_at) : def.spin)
    setFirstPay(first ? first.pay_by : def.pay)
  }, [d])

  if (d.loading) return <Loading />
  if (d.error) return <ErrorBox text={d.error} />

  const firstTime = d.noChit
  const activeCount = (d.profiles || []).filter((p) => p.active).length
  const amount = parseInt(monthly, 10) || 0
  const total = parseInt(months, 10) || 0
  const doneCount = (d.cycles || []).filter((c) => c.status === 'done').length
  const nameOf = Object.fromEntries((d.profiles || []).map((p) => [p.id, p.full_name]))

  async function save(e) {
    e.preventDefault()
    setError('')
    setSaved('')
    setBusy(true)
    const { error } = await supabase.rpc('admin_save_chit', {
      p_name: name,
      p_monthly_amount: amount,
      p_total_months: total,
      p_first_spin: fromLocalInput(firstSpin),
      p_first_pay_by: firstPay || null,
    })
    setBusy(false)
    if (error) {
      setError(error.message)
      return
    }
    setSaved(firstTime ? 'The chit is set up.' : 'Saved.')
    d.reload()
  }

  async function saveMonth(m) {
    setError('')
    setSaved('')
    setBusy(true)
    const { error } = await supabase.rpc('admin_update_cycle', {
      p_month: m,
      p_spin_opens_at: fromLocalInput(editSpin),
      p_pay_by: editPay || null,
    })
    setBusy(false)
    if (error) {
      setError(error.message)
      return
    }
    setEditMonth(null)
    setSaved(`Month ${m} updated.`)
    d.reload()
  }

  return (
    <div className="stack-24">
      <div className="stack-6">
        <span className="eyebrow">Admin</span>
        <h1 className="h1">{firstTime ? 'Set up the chit' : 'Chit settings'}</h1>
        <p className="muted">
          {firstTime
            ? 'Enter the chit details. You can change them later.'
            : 'Change the chit details and the monthly schedule. Months that have already been spun stay as they are.'}
        </p>
      </div>

      {error && <div className="alert alert-red" role="alert">{error}</div>}
      {saved && (
        <div className="alert alert-green" role="status">
          {saved}{' '}
          {firstTime || activeCount < 2 ? <Link to="/admin/members">Now add the members →</Link> : null}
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
                <input id="c-months" type="number" min={Math.max(1, doneCount)} max="120" step="1" required value={months}
                  onChange={(e) => setMonths(e.target.value)} />
              </div>
            </div>
            <div className="grid-2 gap-16">
              <div className="field">
                <label htmlFor="c-spin">Month 1 spin opens</label>
                <input id="c-spin" type="datetime-local" required value={firstSpin}
                  onChange={(e) => setFirstSpin(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="c-pay">Month 1 payment due</label>
                <input id="c-pay" type="date" required value={firstPay} onChange={(e) => setFirstPay(e.target.value)} />
              </div>
            </div>
            <p className="muted small">Each later month opens one month after the one before, at the same time.</p>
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
            <span className="muted small">Change a single month here, e.g. to move a spin for a festival.</span>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Month</th>
                  <th scope="col">Spin opens</th>
                  <th scope="col">Payment due</th>
                  <th scope="col">Status</th>
                  <th scope="col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {d.cycles.map((c) =>
                  editMonth === c.month_no ? (
                    <tr key={c.month_no}>
                      <td>M{c.month_no}</td>
                      <td>
                        <input className="table-input" type="datetime-local" aria-label={`Month ${c.month_no} spin opens`}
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
                  ) : (
                    <tr key={c.month_no}>
                      <td>M{c.month_no}</td>
                      <td>{fmtDateTime(c.spin_opens_at)}</td>
                      <td>{fmtDate(c.pay_by)}</td>
                      <td>
                        {c.status === 'done'
                          ? <span className="badge badge-gray">Won by {nameOf[c.winner_id] || '—'}</span>
                          : <span className="badge badge-green">Open</span>}
                      </td>
                      <td>
                        {c.status === 'open' && (
                          <button className="link-btn" onClick={() => {
                            setEditMonth(c.month_no)
                            setEditSpin(toLocalInput(c.spin_opens_at))
                            setEditPay(c.pay_by)
                          }}>Edit</button>
                        )}
                      </td>
                    </tr>
                  )
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}
