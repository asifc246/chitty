import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../supabase'
import { useChitData, useEligible } from '../lib/useChitData'
import { inr, firstName, fmtDateTime, fmtTime, monthName } from '../lib/format'
import Wheel, { SPIN_MS, restingRotation, spinRotation } from '../components/Wheel'
import { ErrorBox, Loading, NotSetUp } from '../components/Status'

export default function Spin() {
  const d = useChitData()
  const [now, setNow] = useState(Date.now())
  const [pinned, setPinned] = useState(null) // month kept on screen while/after it spins
  const [anim, setAnim] = useState({ month: null, rotation: 0, spinning: false })
  const animMonth = useRef(null)
  const timer = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000)
    return () => {
      clearInterval(t)
      clearTimeout(timer.current)
    }
  }, [])

  // Which month to show: the open month once its spin time has come,
  // otherwise the last finished month (its result stays up until next month).
  const viewCycle = useMemo(() => {
    if (d.loading || d.error) return null
    if (pinned) return d.cycles.find((c) => c.month_no === pinned) || null
    const { current, lastDone } = d
    if (current && new Date(current.spin_opens_at).getTime() <= now) return current
    return lastDone || current
  }, [d, pinned, now])

  const month = viewCycle?.month_no
  const eligible = useEligible(month)

  const startSpin = useCallback((m, winnerId, list) => {
    if (animMonth.current === m) return // already spinning this month
    const idx = list.findIndex((e) => e.id === winnerId)
    if (idx < 0) return
    animMonth.current = m
    setPinned(m)
    setAnim((a) => ({ month: m, spinning: true, rotation: spinRotation(a.rotation, idx, list.length) }))
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setAnim((a) => ({ ...a, spinning: false })), SPIN_MS)
  }, [])

  // Someone else spun while this screen was open: play the same spin here.
  const prev = useRef(null)
  useEffect(() => {
    if (!viewCycle || !eligible) return
    const p = prev.current
    prev.current = { month: viewCycle.month_no, status: viewCycle.status }
    if (p && p.month === viewCycle.month_no && p.status === 'open' && viewCycle.status === 'done') {
      startSpin(viewCycle.month_no, viewCycle.winner_id, eligible)
    }
  }, [viewCycle, eligible, startSpin])

  async function spin() {
    setError('')
    setBusy(true)
    const { data, error } = await supabase.rpc('spin_wheel', { p_month: month })
    setBusy(false)
    if (error) {
      setError(error.message)
      d.reload()
      return
    }
    startSpin(month, data, eligible)
    d.reload()
  }

  if (d.loading) return <Loading />
  if (d.error) return <ErrorBox text={d.error} />
  if (d.noChit) return <NotSetUp />
  if (!viewCycle) return <ErrorBox text="No months have been set up yet." />

  const { chit, members, nameOf, cycles, current } = d
  const pot = chit.monthly_amount * members.length
  const done = viewCycle.status === 'done'
  const isAnim = anim.month === month
  const spinning = isAnim && anim.spinning
  const list = eligible || []
  const winnerIdx = done ? list.findIndex((e) => e.id === viewCycle.winner_id) : -1
  const rotation = isAnim ? anim.rotation : done ? restingRotation(winnerIdx, list.length) : 0
  const opensAt = new Date(viewCycle.spin_opens_at).getTime()
  const phase = spinning ? 'spinning' : done ? 'done' : opensAt <= now ? 'ready' : 'waiting'
  const nextOpen = current && current.month_no !== month ? current : null
  const nextIsOpen = nextOpen && new Date(nextOpen.spin_opens_at).getTime() <= now
  const winnerName = nameOf[viewCycle.winner_id] || ''
  const alreadyWon = cycles.filter((c) => c.winner_id && c.month_no < month)

  let label, headline, sub
  if (phase === 'ready') {
    label = `Wheel is open · ${list.length} names`
    headline = `Who takes ${monthName(viewCycle.spin_opens_at)}’s pot?`
    sub = 'Whoever presses Spin first starts it for the whole group. After that, the button disappears for everyone.'
  } else if (phase === 'waiting') {
    label = `Month ${month} · ${list.length} names`
    headline = 'The wheel opens soon'
    sub = `Spinning opens on ${fmtDateTime(viewCycle.spin_opens_at)}.`
  } else if (phase === 'spinning') {
    label = 'Spinning…'
    headline = 'Good luck, everyone'
    sub = 'Everyone in the group is watching this spin live.'
  } else {
    label = `Month ${month} winner`
    headline = winnerName
    sub = viewCycle.spun_by
      ? `Spun by ${nameOf[viewCycle.spun_by] || 'a member'} at ${fmtTime(viewCycle.spun_at)}. ${firstName(winnerName)} receives ${inr(pot)}.`
      : `${firstName(winnerName)} took month ${month}'s pot of ${inr(pot)}.`
  }

  return (
    <div className="stack-24">
      <div className="stack-6">
        <span className="eyebrow">{chit.name} · Month {month} of {chit.total_months}</span>
        <h1 className="h1">Spin room</h1>
        <p className="muted">Any member can spin once a month. As soon as someone spins, the wheel locks for everyone.</p>
      </div>

      <div className="two-col">
        <section className="card dark spin-stage main-col">
          {eligible ? (
            <Wheel names={list.map((e) => e.full_name)} rotation={rotation} spinning={spinning}
              highlight={phase === 'done' ? winnerIdx : -1} />
          ) : (
            <div className="wheel-placeholder">Loading wheel…</div>
          )}
          <div className="spin-copy">
            <span className="eyebrow light">{label}</span>
            <span className="spin-headline">{headline}</span>
            <span className="dark-note">{sub}</span>
            {phase === 'ready' && (
              <button className="btn btn-mint btn-lg" onClick={spin} disabled={busy || !eligible}>
                {busy ? 'Starting…' : 'Spin the wheel'}
              </button>
            )}
            {phase === 'done' && (
              <div className="locked">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#99F6E4" strokeWidth="2"
                  strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" />
                </svg>
                <span>
                  {nextOpen
                    ? nextIsOpen ? 'This month is done. Next month’s wheel is open.' : `Spinning is closed until ${fmtDateTime(nextOpen.spin_opens_at)}.`
                    : 'That was the last month of the chit.'}
                </span>
              </div>
            )}
            {phase === 'done' && nextIsOpen && (
              <button className="btn btn-ghost" onClick={() => { setPinned(null); animMonth.current = null }}>
                Go to next month’s wheel
              </button>
            )}
            {error && <div className="alert alert-red" role="alert">{error}</div>}
          </div>
        </section>

        <aside className="side-col stack-24">
          <section className="card stack-14">
            <h2 className="h3">How the spin works</h2>
            <ol className="steps">
              <li>Only members who haven't won yet are on the wheel.</li>
              <li>Any one member presses Spin. Everyone watching sees the same wheel turn.</li>
              <li>The winner takes the full pot of {inr(pot)} and comes off the wheel for good.</li>
            </ol>
          </section>
          <section className="card stack-12">
            <h2 className="h3">Already won ({alreadyWon.length})</h2>
            <div className="chips">
              {alreadyWon.length === 0 && <span className="muted small">Nobody yet.</span>}
              {alreadyWon.map((c) => (
                <span className="chip" key={c.month_no}>{firstName(nameOf[c.winner_id])} · M{c.month_no}</span>
              ))}
            </div>
          </section>
        </aside>
      </div>
    </div>
  )
}
