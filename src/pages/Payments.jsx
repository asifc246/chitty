import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth'
import { supabase } from '../supabase'
import { useChitData } from '../lib/useChitData'
import { inr, fmtDate, fmtDateTime } from '../lib/format'
import { ErrorBox, Loading, NotSetUp, PayBadge } from '../components/Status'

const METHODS = { upi: 'UPI', cash: 'Cash', bank: 'Bank transfer' }
const SHOWN = { ...METHODS, marked: 'Recorded' }

export default function Payments() {
  const { user } = useAuth()
  const d = useChitData()
  const [history, setHistory] = useState([])
  const [method, setMethod] = useState('upi')
  const [reference, setReference] = useState('')
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  const loadHistory = useCallback(async () => {
    const { data } = await supabase
      .from('payments')
      .select('*')
      .eq('member_id', user.id)
      .order('created_at', { ascending: false })
    setHistory(data || [])
  }, [user.id])

  useEffect(() => {
    loadHistory()
  }, [loadHistory, d.payments])

  if (d.loading) return <Loading />
  if (d.error) return <ErrorBox text={d.error} />
  if (d.noChit) return <NotSetUp />

  const { chit, cycles, payMonth, latest } = d
  const payCycle = cycles.find((c) => c.month_no === payMonth)
  const mine = latest[user.id]
  const canSubmit = payCycle && mine?.status !== 'confirmed' && mine?.status !== 'pending'

  async function submit(e) {
    e.preventDefault()
    setError('')
    if (method !== 'cash' && !reference.trim() && !file) {
      setError('Add the UPI/UTR reference number or a screenshot so it can be checked.')
      return
    }
    setBusy(true)
    let proof_path = null
    if (file) {
      if (file.size > 5 * 1024 * 1024) {
        setBusy(false)
        setError('The screenshot is too big. Please use one under 5 MB.')
        return
      }
      const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '')
      proof_path = `${user.id}/m${payMonth}-${Date.now()}.${ext}`
      const up = await supabase.storage.from('proofs').upload(proof_path, file)
      if (up.error) {
        setBusy(false)
        setError('Could not upload the screenshot: ' + up.error.message)
        return
      }
    }
    const { error } = await supabase.from('payments').insert({
      month_no: payMonth,
      member_id: user.id,
      amount: chit.monthly_amount,
      pay_method: method,
      reference: reference.trim() || null,
      proof_path,
    })
    setBusy(false)
    if (error) {
      setError(error.message)
      return
    }
    setReference('')
    setFile(null)
    setDone(true)
    d.reload()
    loadHistory()
  }

  return (
    <div className="stack-24">
      <div className="stack-6">
        <span className="eyebrow">{chit.name}</span>
        <h1 className="h1">Payments</h1>
        <p className="muted">Pay {inr(chit.monthly_amount)} each month by UPI, bank transfer or cash, then tell the group here.</p>
      </div>

      <div className="two-col">
        <section className="card main-col stack-16">
          <div className="row-between">
            <h2 className="h3">Month {payMonth}{payCycle && ` · due ${fmtDate(payCycle.pay_by)}`}</h2>
            <PayBadge payment={mine} payBy={payCycle?.pay_by} />
          </div>

          {!canSubmit && mine?.status === 'confirmed' && (
            <div className="alert alert-green">Your payment for this month is confirmed. Thank you!</div>
          )}
          {!canSubmit && mine?.status === 'pending' && (
            <div className="alert alert-amber">We've got your payment details. They'll be checked soon.</div>
          )}
          {done && canSubmit && <div className="alert alert-green">Sent.</div>}

          {canSubmit && (
            <form className="stack-16" onSubmit={submit}>
              {mine?.status === 'rejected' && (
                <div className="alert alert-red">Your last payment couldn't be confirmed. Please check and send it again.</div>
              )}
              <div className="field">
                <label htmlFor="method">How did you pay?</label>
                <select id="method" value={method} onChange={(e) => setMethod(e.target.value)}>
                  {Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              {method !== 'cash' && (
                <div className="field">
                  <label htmlFor="ref">UPI / UTR reference number</label>
                  <input id="ref" value={reference} onChange={(e) => setReference(e.target.value)}
                    placeholder="e.g. 4127 8890 1123" />
                </div>
              )}
              <div className="field">
                <label htmlFor="proof">Screenshot (optional)</label>
                <input id="proof" type="file" accept="image/*,application/pdf"
                  onChange={(e) => setFile(e.target.files?.[0] || null)} />
              </div>
              {error && <div className="alert alert-red" role="alert">{error}</div>}
              <button className="btn btn-primary btn-lg" disabled={busy}>
                {busy ? 'Sending…' : `I've paid ${inr(chit.monthly_amount)}`}
              </button>
            </form>
          )}
        </section>

        <aside className="side-col card flush">
          <div className="card-head"><h2 className="h3">Your history</h2></div>
          <div className="stack-0">
            {history.length === 0 && <p className="muted small pad">Nothing yet.</p>}
            {history.map((p) => (
              <div className="list-row" key={p.id}>
                <div className="stack-2">
                  <b>Month {p.month_no} · {inr(p.amount)}</b>
                  <span className="muted small">{SHOWN[p.pay_method] || p.pay_method} · {fmtDateTime(p.created_at)}</span>
                </div>
                <PayBadge payment={p} />
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  )
}
