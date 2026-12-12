import { Link } from 'react-router-dom'
import { useAuth } from '../auth'
import { useChitData } from '../lib/useChitData'
import { inr, fmtDateTime, fmtDate, monthName } from '../lib/format'
import { ErrorBox, Loading, NotSetUp, PayBadge } from '../components/Status'

export default function Dashboard() {
  const { user } = useAuth()
  const d = useChitData()
  if (d.loading) return <Loading />
  if (d.error) return <ErrorBox text={d.error} />
  if (d.noChit) return <NotSetUp />

  const { chit, members, nameOf, wonIn, cycles, current, payMonth, latest } = d
  const payCycle = cycles.find((c) => c.month_no === payMonth)
  const pot = chit.monthly_amount * members.length
  const paidCount = members.filter((m) => latest[m.id]?.status === 'confirmed').length
  const myPayment = latest[user.id]
  const myWin = wonIn[user.id]
  const stillIn = members.filter((m) => !wonIn[m.id]).length
  const winners = cycles.filter((c) => c.status === 'done').reverse()
  const spinOpenNow = current && new Date(current.spin_opens_at) <= new Date()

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
          <span className="stat-label">Collected</span>
          <span className="stat-value">{paidCount} / {members.length}</span>
          <div className="bar"><div style={{ width: `${members.length ? (paidCount / members.length) * 100 : 0}%` }} /></div>
        </div>
        <div className="card stat">
          <span className="stat-label">You pay this month</span>
          <span className="stat-value">{inr(chit.monthly_amount)}</span>
          <span className="stat-note">
            {myPayment?.status === 'confirmed' ? 'Paid, thank you' : `by ${fmtDate(payCycle?.pay_by)} · UPI or cash`}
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
            <h2 className="h3">{payCycle ? `${monthName(payCycle.spin_opens_at)} contributions` : 'Contributions'}</h2>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Member</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Status</th>
                  <th scope="col">Took the pot</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.id}>
                    <th scope="row">
                      {m.full_name} {m.id === user.id && <span className="muted">(you)</span>}
                    </th>
                    <td>{inr(chit.monthly_amount)}</td>
                    <td><PayBadge payment={latest[m.id]} payBy={payCycle?.pay_by} /></td>
                    <td className={wonIn[m.id] ? '' : 'muted'}>{wonIn[m.id] ? `Month ${wonIn[m.id]}` : 'Not yet'}</td>
                  </tr>
                ))}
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

          <section className="card stack-14">
            <h2 className="h3">Past winners</h2>
            {winners.length === 0 && <p className="muted small">No winners yet.</p>}
            <div className="stack-12">
              {winners.slice(0, 6).map((c) => (
                <div className="row-between small" key={c.month_no}>
                  <span><b>M{c.month_no}</b> · {nameOf[c.winner_id]}</span>
                  <span className="muted">{inr(pot)}</span>
                </div>
              ))}
            </div>
          </section>
        </aside>
      </div>
    </div>
  )
}
