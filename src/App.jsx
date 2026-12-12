import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './auth'
import Header from './components/Header'
import { Loading } from './components/Status'
import Login from './pages/Login'
import ResetPassword from './pages/ResetPassword'
import Dashboard from './pages/Dashboard'
import Spin from './pages/Spin'
import Payments from './pages/Payments'
import Admin from './pages/Admin'
import NotFound from './pages/NotFound'

// Every page except login needs a signed-in member.
function RequireMember({ children }) {
  const { session, profile, isAdmin, loading, signOut } = useAuth()
  if (loading) return <Loading />
  if (!session) return <Navigate to="/login" replace />
  // An admin who isn't taking part in the chit can still sign in.
  if (!profile || (!profile.active && !isAdmin)) {
    return (
      <div className="center-page">
        <div className="card narrow">
          <h1 className="h2">No access</h1>
          <p className="muted">This account is not part of the chit. Ask for an invite.</p>
          <button className="btn btn-outline" onClick={signOut}>Sign out</button>
        </div>
      </div>
    )
  }
  return children
}

// Non-admins get the same "page not found" as for any unknown address.
function AdminOnly({ children }) {
  const { isAdmin } = useAuth()
  return isAdmin ? children : <MemberPage><NotFound /></MemberPage>
}

function MemberPage({ children }) {
  return (
    <div className="page">
      <Header />
      <main className="container">{children}</main>
    </div>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/reset" element={<ResetPassword />} />
      <Route path="/" element={<RequireMember><MemberPage><Dashboard /></MemberPage></RequireMember>} />
      <Route path="/spin" element={<RequireMember><MemberPage><Spin /></MemberPage></RequireMember>} />
      <Route path="/payments" element={<RequireMember><MemberPage><Payments /></MemberPage></RequireMember>} />
      <Route path="/admin/*" element={<RequireMember><AdminOnly><Admin /></AdminOnly></RequireMember>} />
      <Route path="*" element={<RequireMember><MemberPage><NotFound /></MemberPage></RequireMember>} />
    </Routes>
  )
}
