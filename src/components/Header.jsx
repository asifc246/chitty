import { NavLink } from 'react-router-dom'
import { useAuth } from '../auth'
import { initials } from '../lib/format'

export function Logo() {
  return (
    <div className="logo">
      <div className="logo-mark">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2.2"
          strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="8" />
          <path d="M12 4v8l5 3" />
        </svg>
      </div>
      <span>Chitty</span>
    </div>
  )
}

export default function Header() {
  const { profile, isAdmin, signOut } = useAuth()
  const name = profile?.full_name || ''
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Logo />
        <nav aria-label="Main" className="nav">
          <NavLink to="/" end>Dashboard</NavLink>
          <NavLink to="/spin">Spin</NavLink>
          <NavLink to="/payments">Payments</NavLink>
          {isAdmin && <NavLink to="/admin">Admin</NavLink>}
        </nav>
        <div className="who">
          <span className="who-name">{name}</span>
          <div className="avatar" aria-hidden="true">{initials(name)}</div>
          <button className="link-btn" onClick={signOut}>Sign out</button>
        </div>
      </div>
    </header>
  )
}

export function AdminHeader() {
  const { profile, signOut } = useAuth()
  return (
    <header className="topbar topbar-dark">
      <div className="topbar-inner">
        <div className="logo-row">
          <Logo />
          <span className="badge badge-amber">Admin</span>
        </div>
        <nav aria-label="Admin" className="nav nav-dark">
          <NavLink to="/admin" end>Overview</NavLink>
          <NavLink to="/admin/payments">Payments</NavLink>
          <NavLink to="/admin/members">Members</NavLink>
          <NavLink to="/admin/settings">Chit settings</NavLink>
          <NavLink to="/" end>Member view</NavLink>
        </nav>
        <div className="who">
          <span className="who-name">{profile?.full_name}</span>
          <button className="link-btn link-light" onClick={signOut}>Sign out</button>
        </div>
      </div>
    </header>
  )
}
