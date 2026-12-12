import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabase'

// Latest payment row per member (a member may resubmit after a rejection).
export function latestByMember(payments = []) {
  const map = {}
  for (const p of payments) {
    const prev = map[p.member_id]
    if (!prev || new Date(p.created_at) > new Date(prev.created_at)) map[p.member_id] = p
  }
  return map
}

// Loads the chit, members, months and this month's payments, and reloads
// whenever a month or payment changes (live, for everyone).
export function useChitData() {
  const [state, setState] = useState({ loading: true })

  const load = useCallback(async () => {
    const [chit, profiles, cycles] = await Promise.all([
      supabase.from('chit').select('*').maybeSingle(),
      supabase.from('profiles').select('id, full_name, active').order('full_name'),
      supabase.from('cycles').select('*').order('month_no'),
    ])
    const error = chit.error || profiles.error || cycles.error
    if (error) {
      setState({ loading: false, error: error.message })
      return
    }
    if (!chit.data) {
      setState({ loading: false, noChit: true, profiles: profiles.data || [], cycles: cycles.data || [] })
      return
    }
    const all = cycles.data || []
    const current = all.find((c) => c.status === 'open') || null
    const lastDone = [...all].reverse().find((c) => c.status === 'done') || null
    const payMonth = current?.month_no ?? lastDone?.month_no ?? null
    let payments = []
    if (payMonth) {
      const res = await supabase.from('payments').select('*').eq('month_no', payMonth).order('created_at')
      payments = res.data || []
    }
    const members = (profiles.data || []).filter((p) => p.active)
    const nameOf = Object.fromEntries((profiles.data || []).map((p) => [p.id, p.full_name]))
    const wonIn = {}
    for (const c of all) if (c.winner_id) wonIn[c.winner_id] = c.month_no
    setState({
      loading: false,
      noChit: false,
      profiles: profiles.data || [],
      chit: chit.data,
      members,
      nameOf,
      wonIn,
      cycles: all,
      current,
      lastDone,
      payMonth,
      payments,
      latest: latestByMember(payments),
    })
  }, [])

  useEffect(() => {
    load()
    const channel = supabase
      .channel('chit-live-' + Math.random().toString(36).slice(2))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cycles' }, () => load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payments' }, () => load())
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [load])

  return { ...state, reload: load }
}

// The members on the wheel for a month, in the same order for everyone.
export function useEligible(monthNo) {
  const [list, setList] = useState(null)
  useEffect(() => {
    if (!monthNo) {
      setList([])
      return
    }
    let cancelled = false
    setList(null)
    supabase.rpc('eligible_members', { p_month: monthNo }).then(({ data }) => {
      if (!cancelled) setList(data || [])
    })
    return () => {
      cancelled = true
    }
  }, [monthNo])
  return list
}
