export const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN')

export const firstName = (name = '') => name.trim().split(/\s+/)[0] || name

export const initials = (name = '') =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('')

export const fmtDateTime = (iso) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
      })
    : ''

export const fmtTime = (iso) =>
  iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : ''

export const fmtDate = (d) =>
  d ? new Date(d + (d.length === 10 ? 'T00:00:00' : '')).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''

// ISO timestamp -> value for <input type="datetime-local"> in the browser's time zone.
export const toLocalInput = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// <input type="datetime-local"> value -> ISO timestamp.
export const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null)

// A random easy-to-read password, e.g. "mango-4821".
export const makePassword = () => {
  const words = ['mango', 'lotus', 'tiger', 'river', 'pearl', 'cedar', 'amber', 'coral', 'maple', 'sunny']
  return `${words[Math.floor(Math.random() * words.length)]}-${Math.floor(1000 + Math.random() * 9000)}`
}

export const monthName = (iso) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { month: 'long' }) : ''
