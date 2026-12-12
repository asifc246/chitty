import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../supabase'
import { useChitData } from '../lib/useChitData'
import { inr, fmtDate } from '../lib/format'
import { ErrorBox, Loading } from '../components/Status'

const PAY_METHOD = { upi: 'UPI', cash: 'Cash', bank: 'Bank', marked: 'Marked by you' }

// Latest payment per "month:member".
function latestByCell(rows) {
  const map = {}
  for (const p of rows) {
    const k = `${p.month_no}:${p.member_id}`
    if (!map[k] || new Date(p.created_at) > new Date(map[k].created_at)) map[k] = p
  }
  return map
}

export default function AdminPayments() {
  const d = useChitData()
  const [rows, setRows] = useState([])
  const [busyCell, setBusyCell] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('payments')
      .select('id, month_no, member_id, amount, pay_method, reference, proof_path, status, created_at')
      .order('created_at')
    if (error) setError(error.message)
    setRows(data || [])
  }, [])

  // Reload whenever the shared data reloads (it listens for live payment changes).
  useEffect(() => {
    load()
  }, [load, d.payments, d.cycles])

  async function toggle(member, cycle, cell) {
    const key = `${cycle.month_no}:${member.id}`
    const paid = cell?.status === 'confirmed'
    if (paid && !window.confirm(`Mark ${member.full_name} as NOT paid for month ${cycle.month_no}?`)) return
    setError('')
    setBusyCell(key)
    const { error } = await supabase.rpc('admin_mark_paid', {
      p_month: cycle.month_no,
      p_member: member.id,
      p_paid: !paid,
    })
    setBusyCell(null)
    if (error) setError(error.message)
    load()
  }

  async function viewProof(path) {
    const { data, error } = await supabase.storage.from('proofs').createSignedUrl(path, 120)
    if (error) setError(error.message)
    else window.open(data.signedUrl, '_blank', 'noopener')
  }

  if (d.loading) return <Loading />
  if (d.error) return <ErrorBox text={d.error} />
  if (d.noChit) {
    return (
      <div className="card narrow" style={{ margin: '48px auto' }}>
        <h1 className="h2">Set up the chit first</h1>
        <p className="muted">Add the chit details and schedule, then you can mark payments here.</p>
        <Link className="btn btn-primary" to="/admin/settings">Go to chit settings</Link>
      </div>
    )
  }

  const { chit, members, cycles, current } = d
  const cells = latestByCell(rows)
  const now = Date.now()
  const waiting = rows.filter((r) => r.status === 'pending')
  const memberName = Object.fromEntries(members.map((m) => [m.id, m.full_name]))

  return (
    <div className="stack-24">
      <div className="stack-6">
        <span className="eyebrow">Admin</span>
        <h1 className="h1">Payments</h1>
        <p className="muted">
          Tap a box to mark that member’s {inr(chit.monthly_amount)} as paid for the month. Tap a ✓ to undo it.
        </p>
      </div>

      {error && <div className="alert alert-red" role="alert">{error}</div>}

      <div className="legend small">
        <span><span className="pay-cell paid demo" aria-hidden="true">✓</span> Paid</span>
        <span><span className="pay-cell pending demo" aria-hidden="true">?</span> Member says paid: tap to confirm</span>
        <span><span className="pay-cell late demo" aria-hidden="true" /> Not paid, past due</span>
        <span><span className="pay-cell demo" aria-hidden="true" /> Not paid</span>
      </div>

      <section className="card flush">
        <div className="pay-grid-wrap">
          <table className="pay-grid">
            <thead>
              <tr>
                <th scope="col" className="sticky-col">Member</th>
                {cycles.map((c) => (
                  <th scope="col" key={c.month_no} className={current?.month_no === c.month_no ? 'is-current' : ''}>
                    <span className="m-no">M{c.month_no}</span>
                    <span className="m-date">due {fmtDate(c.pay_by)}</span>
                  </th>
                ))}
                <th scope="col">Paid</th>
              </tr>
            </thead>
            <tbody>
              {members.length === 0 && (
                <tr><td colSpan={cycles.length + 2} className="muted">No members yet. <Link to="/admin/members">Add members</Link></td></tr>
              )}
              {members.map((m) => {
                let paidCount = 0
                return (
                  <tr key={m.id}>
                    <th scope="row" className="sticky-col">{m.full_name}</th>
                    {cycles.map((c) => {
                      const key = `${c.month_no}:${m.id}`
                      const cell = cells[key]
                      const status = cell?.status
                      if (status === 'confirmed') paidCount++
                      const overdue = !status || status === 'rejected'
                        ? now > new Date(c.pay_by + 'T23:59:59').getTime()
                        : false
                      const cls = status === 'confirmed' ? 'paid' : status === 'pending' ? 'pending' : overdue ? 'late' : ''
                      const label =
                        status === 'confirmed' ? `${m.full_name}, month ${c.month_no}: paid. Tap to mark not paid.`
                          : status === 'pending' ? `${m.full_name}, month ${c.month_no}: waiting for your check. Tap to confirm.`
                            : `${m.full_name}, month ${c.month_no}: not paid. Tap to mark paid.`
                      return (
                        <td key={c.month_no} className={current?.month_no === c.month_no ? 'is-current' : ''}>
                          <button
                            className={`pay-cell ${cls}`}
                            aria-label={label}
                            title={cell ? `${PAY_METHOD[cell.pay_method] || cell.pay_method}${cell.reference ? ' · ' + cell.reference : ''}` : 'Not paid'}
                            disabled={busyCell === key}
                            onClick={() => toggle(m, c, cell)}
                          >
                            {status === 'confirmed' ? '✓' : status === 'pending' ? '?' : ''}
                          </button>
                        </td>
                      )
                    })}
                    <td className="paid-count">{paidCount}/{cycles.length}</td>
                  </tr>
                )
              })}
            </tbody>
            {members.length > 0 && (
              <tfoot>
                <tr>
                  <th scope="row" className="sticky-col">Collected</th>
                  {cycles.map((c) => {
                    const n = members.filter((m) => cells[`${c.month_no}:${m.id}`]?.status === 'confirmed').length
                    return (
                      <td key={c.month_no} className={current?.month_no === c.month_no ? 'is-current' : ''}>
                        <span className={n === members.length ? 'full' : ''}>{n}/{members.length}</span>
                      </td>
                    )
                  })}
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>

      {waiting.length > 0 && (
        <section className="card stack-12">
          <h2 className="h3">Sent by members, waiting for your check ({waiting.length})</h2>
          {waiting.map((p) => (
            <div className="row-between small pay-wait" key={p.id}>
              <span>
                <b>{memberName[p.member_id] || 'Member'}</b> · M{p.month_no} · {inr(p.amount)} · {PAY_METHOD[p.pay_method]}
                {p.reference && ` · ${p.reference}`}
              </span>
              {p.proof_path && (
                <button className="link-btn" onClick={() => viewProof(p.proof_path)}>View screenshot</button>
              )}
            </div>
          ))}
          <p className="muted small">
            Tap the “?” box in the grid to confirm. To reject one, use <Link to="/admin">Overview → Payments to confirm</Link>.
          </p>
        </section>
      )}
    </div>
  )
}
