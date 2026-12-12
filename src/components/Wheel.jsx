import { firstName } from '../lib/format'

const PALETTE = [
  ['#0F766E', '#FFFFFF'],
  ['#99F6E4', '#042F2E'],
  ['#14B8A6', '#042F2E'],
  ['#CCFBF1', '#042F2E'],
]

export const SPIN_MS = 4300

// Rotation (degrees) that puts segment `index` under the pointer at the top.
export function restingRotation(index, count) {
  if (index < 0 || !count) return 0
  const step = 360 / count
  return 360 - (index * step + step / 2)
}

// A rotation a few full turns past `from` that lands on segment `index`.
export function spinRotation(from, index, count) {
  const step = 360 / count
  const base = Math.ceil(from / 360) * 360 + 360 * 6
  return base - (index * step + step / 2)
}

export default function Wheel({ names = [], rotation = 0, spinning = false, highlight = -1, size = 320 }) {
  const n = names.length
  const cx = 160
  const cy = 160
  const r = 150
  const step = n ? 360 / n : 360
  const pt = (a) => {
    const rad = (a * Math.PI) / 180
    return `${(cx + r * Math.sin(rad)).toFixed(2)} ${(cy - r * Math.cos(rad)).toFixed(2)}`
  }
  const fontSize = n > 16 ? 11 : n > 12 ? 12 : 14

  return (
    <div className="wheel" style={{ width: size, height: size + 14 }}>
      <svg className="wheel-pointer" width="28" height="30" viewBox="0 0 28 30" aria-hidden="true"
        style={{ left: size / 2 - 14 }}>
        <path d="M2 2h24L14 28z" fill="#F59E0B" stroke="#0F172A" strokeWidth="2" strokeLinejoin="round" />
      </svg>
      <div
        className="wheel-disc"
        style={{
          width: size,
          height: size,
          transform: `rotate(${rotation}deg)`,
          transition: spinning ? `transform ${SPIN_MS - 100}ms cubic-bezier(0.17, 0.67, 0.12, 1)` : 'none',
        }}
      >
        <svg width={size} height={size} viewBox="0 0 320 320" role="img"
          aria-label={`Wheel with ${n} members`}>
          <circle cx={cx} cy={cy} r="156" fill="#1E293B" />
          {n === 1 && <circle cx={cx} cy={cy} r={r} fill={highlight === 0 ? '#F59E0B' : PALETTE[0][0]} />}
          {n > 1 &&
            names.map((name, i) => {
              const a0 = i * step
              const a1 = (i + 1) * step
              const win = i === highlight
              const [fill, ink] = PALETTE[i % 4]
              return (
                <g key={i}>
                  <path
                    d={`M ${cx} ${cy} L ${pt(a0)} A ${r} ${r} 0 ${step > 180 ? 1 : 0} 1 ${pt(a1)} Z`}
                    fill={win ? '#F59E0B' : fill}
                    stroke="#0F172A"
                    strokeWidth="2"
                  />
                  <text
                    x={cx}
                    y="62"
                    transform={`rotate(${a0 + step / 2} ${cx} ${cy})`}
                    textAnchor="middle"
                    fill={win ? '#1F1300' : ink}
                    style={{ font: `600 ${fontSize}px Inter, sans-serif` }}
                  >
                    {firstName(name).slice(0, 10)}
                  </text>
                </g>
              )
            })}
          {n === 1 && (
            <text x={cx} y="80" textAnchor="middle" fill="#FFFFFF" style={{ font: '600 16px Inter, sans-serif' }}>
              {firstName(names[0])}
            </text>
          )}
          <circle cx={cx} cy={cy} r="30" fill="#0F172A" stroke="#334155" strokeWidth="2" />
        </svg>
      </div>
    </div>
  )
}
