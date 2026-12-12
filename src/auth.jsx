import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from './supabase'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [session, setSession] = useState(undefined) // undefined = still checking
  const [profile, setProfile] = useState(null)
  const [isAdmin, setIsAdmin] = useState(false)
  const [profileFor, setProfileFor] = useState(null) // which user the profile/admin check belongs to

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session ?? null))
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s ?? null))
    return () => data.subscription.unsubscribe()
  }, [])

  const userId = session?.user?.id
  useEffect(() => {
    if (!userId) {
      setProfile(null)
      setIsAdmin(false)
      setProfileFor(null)
      return
    }
    let cancelled = false
    Promise.all([
      supabase.from('profiles').select('id, full_name, phone, active').eq('id', userId).maybeSingle(),
      supabase.rpc('is_admin'),
    ]).then(([p, a]) => {
      if (cancelled) return
      setProfile(p.data ?? null)
      setIsAdmin(a.data === true)
      setProfileFor(userId)
    })
    return () => {
      cancelled = true
    }
  }, [userId])

  const value = {
    session,
    user: session?.user ?? null,
    profile,
    isAdmin,
    // Still loading until we know the session AND have checked this user's profile/admin status.
    loading: session === undefined || (Boolean(userId) && profileFor !== userId),
    signOut: () => supabase.auth.signOut(),
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)
