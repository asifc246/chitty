export function Loading({ text = 'Loading…' }) {
  return <div className="center-msg">{text}</div>
}

export function NotSetUp() {
  return (
    <div className="card narrow" style={{ margin: '48px auto' }}>
      <h1 className="h2">Not started yet</h1>
      <p className="muted">The chit hasn't been set up yet. Check back soon.</p>
    </div>
  )
}

export function ErrorBox({ text }) {
  return <div className="alert alert-red" role="alert">{text}</div>
}

// Shows one member's payment status for the month.
export function PayBadge({ payment, payBy }) {
  if (payment?.status === 'confirmed') return <span className="badge badge-green">Paid</span>
  if (payment?.status === 'pending') return <span className="badge badge-amber">Waiting for check</span>
  if (payment?.status === 'rejected') return <span className="badge badge-red">Rejected · pay again</span>
  if (payBy && new Date() > new Date(payBy + 'T23:59:59')) {
    const days = Math.floor((Date.now() - new Date(payBy + 'T23:59:59').getTime()) / 86400000) + 1
    return <span className="badge badge-red">Late · {days} day{days === 1 ? '' : 's'}</span>
  }
  return <span className="badge badge-gray">Not paid</span>
}
