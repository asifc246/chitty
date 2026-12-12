import { Link } from 'react-router-dom'
import { useAuth } from '../auth'
import { useChitData } from '../lib/useChitData'
import { inr, fmtDateTime, fmtDate } from '../lib/format'
import { ErrorBox, Loading, NotSetUp } from '../components/Status'

const monthYear = (iso) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : ''

export default function Dashboard() {
  const { user } = useAuth()
  const d = useChitData()
  if (d.loading) return <Loading />
  if (d.error) return <ErrorBox text={d.error} />
  if (d.noChit) return <NotSetUp />

  const { chit, members, wonIn, cycles, current, payMonth, latest } = d
  const payCycle = cycles.find((c) => c.month_no === payMonth)
  const cycleOf = Object.fromEntries(cycles.map((c) => [c.month_no, c]))
  const pot = chit.monthly_amount * members.length
  const myPayment = latest[user.id]
  const myWin = wonIn[user.id]
  const stillIn = members.filter((m) => !wonIn[m.id]).length
  const wonCount = members.length - stillIn
  const spinOpenNow = current && new Date(current.spin_opens_at) <= new Date()

  // Winners first (in month order), then everyone still on the wheel (A–Z).
  const rows = [...members].sort((a, b) => {
    const wa = wonIn[a.id] || Infinity
    const wb = wonIn[b.id] || Infinity
    return wa !== wb ? wa - wb : a.full_name.localeCompare(b.full_name)
  })

  return (
    <div className="stack-24">
      <div className="page-head">
        <div className="stack-6">
          <span className="eyebrow">
            {current ? `Month ${current.month_no} of ${chit.total_months}` : 'All months finished'} · Spin chit
          </span>
          <h1 className="h1">{chit.name}</h1>
          <p className="muted">
            {members.length} members · {inr(chit.monthly_amount)} a month · {inr(pot)} pot
            {current && (spinOpenNow ? <> · the wheel is open now</> : <> · spin opens {fmtDateTime(current.spin_opens_at)}</>)}
          </p>
        </div>
        <div className="row-wrap">
          <Link className="btn btn-outline" to="/payments">Pay / upload proof</Link>
          <Link className="btn btn-primary" to="/spin">Go to spin room</Link>
        </div>
      </div>

      <section className="stats" aria-label="Summary">
        <div className="card stat">
          <span className="stat-label">Pot this month</span>
          <span className="stat-value">{inr(pot)}</span>
          <span className="stat-note">The winner takes the full pot</span>
        </div>
        <div className="card stat">
          <span className="stat-label">You pay this month</span>
          <span className="stat-value">{inr(chit.monthly_amount)}</span>
          <span className="stat-note">
            {myPayment?.status === 'confirmed' ? 'Paid, thank you' : payCycle ? `by ${fmtDate(payCycle.pay_by)} · UPI or cash` : ''}
          </span>
        </div>
        <div className="card stat">
          <span className="stat-label">Your status</span>
          <span className="stat-value">{myWin ? `Won in M${myWin}` : 'On the wheel'}</span>
          <span className="stat-note">{myWin ? 'You can still spin for others' : 'Good luck this month'}</span>
        </div>
      </section>

      <div className="two-col">
        <section className="card flush main-col">
          <div className="card-head">
            <h2 className="h3">Members and winners</h2>
            <span className="muted small">{wonCount} of {members.length} have won</span>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Member</th>
                  <th scope="col">Status</th>
                  <th scope="col">Won in</th>
                  <th scope="col">Received</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((m) => {
                  const won = wonIn[m.id]
                  return (
                    <tr key={m.id}>
                      <th scope="row">
                        {m.full_name} {m.id === user.id && <span className="muted">(you)</span>}
                      </th>
                      <td>
                        {won
                          ? <span className="badge badge-green">Won</span>
                          : <span className="badge badge-gray">Not yet</span>}
                      </td>
                      <td className={won ? '' : 'muted'}>
                        {won ? <>Month {won} <span className="muted">· {monthYear(cycleOf[won]?.spin_opens_at)}</span></> : 'Still on the wheel'}
                      </td>
                      <td className={won ? '' : 'muted'}>{won ? inr(pot) : '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>

        <aside className="side-col stack-24">
          <section className="card dark stack-14">
            <span className="eyebrow light">{spinOpenNow ? `Month ${current.month_no} spin` : 'Next spin'}</span>
            {current ? (
              <>
                <span className="dark-big">{spinOpenNow ? 'Open now' : fmtDateTime(current.spin_opens_at)}</span>
                <span className="dark-note">
                  {stillIn} members are on the wheel. Any member can spin. Once someone does, it's locked for the month.
                </span>
              </>
            ) : (
              <span className="dark-note">Every month has been spun. The chit is complete.</span>
            )}
            <Link className="btn btn-white" to="/spin">Go to spin room</Link>
          </section>
        </aside>
      </div>
    </div>
  )
}
