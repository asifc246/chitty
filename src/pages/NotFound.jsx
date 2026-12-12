import { Link } from 'react-router-dom'

export default function NotFound() {
  return (
    <div className="card narrow" style={{ margin: '48px auto' }}>
      <h1 className="h2">Page not found</h1>
      <p className="muted">There's nothing at this address.</p>
      <Link className="btn btn-primary" to="/">Go to dashboard</Link>
    </div>
  )
}
