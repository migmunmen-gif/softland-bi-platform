/**
 * Componentes high-tech para el Executive Intelligence.
 * SOLO visual + interactividad — no calculan métricas: reciben los datos que ya
 * entrega /executive-intelligence y los pintan con estética sci-fi/HUD.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'

export const NEON = {
  cyan:   '#22d3ee',
  green:  '#34d399',
  blue:   '#3b82f6',
  purple: '#a855f7',
  amber:  '#f59e0b',
  red:    '#fb7185',
}

// ── Esquinas HUD ─────────────────────────────────────────────────────────────
function Corners({ color }: { color: string }) {
  const c = `${color}cc`
  const b = 'absolute w-3.5 h-3.5 pointer-events-none'
  return (
    <>
      <span className={`${b} top-0 left-0`}    style={{ borderTop: `1.5px solid ${c}`, borderLeft: `1.5px solid ${c}` }} />
      <span className={`${b} top-0 right-0`}    style={{ borderTop: `1.5px solid ${c}`, borderRight: `1.5px solid ${c}` }} />
      <span className={`${b} bottom-0 left-0`}  style={{ borderBottom: `1.5px solid ${c}`, borderLeft: `1.5px solid ${c}` }} />
      <span className={`${b} bottom-0 right-0`} style={{ borderBottom: `1.5px solid ${c}`, borderRight: `1.5px solid ${c}` }} />
    </>
  )
}

// ── Panel con glow + textura de circuito ─────────────────────────────────────
export function HudPanel({ title, icon, right, code, children, accent = NEON.cyan, className = '' }: {
  title?: ReactNode; icon?: ReactNode; right?: ReactNode; code?: string
  children: ReactNode; accent?: string; className?: string
}) {
  return (
    <div className={`relative rounded-xl overflow-hidden ${className}`} style={{
      background: 'linear-gradient(160deg,#04131f 0%,#06182b 55%,#040f1b 100%)',
      border: `1px solid ${accent}33`,
      boxShadow: `0 0 0 1px ${accent}10, 0 14px 50px -22px ${accent}77, inset 0 1px 0 ${accent}18`,
    }}>
      <div className="absolute inset-0 pointer-events-none" style={{
        opacity: 0.045,
        backgroundImage: `linear-gradient(${accent} 1px, transparent 1px), linear-gradient(90deg, ${accent} 1px, transparent 1px)`,
        backgroundSize: '32px 32px',
      }} />
      <div className="absolute inset-x-0 top-0 h-px pointer-events-none"
           style={{ background: `linear-gradient(90deg, transparent, ${accent}, transparent)` }} />
      <Corners color={accent} />
      {(title || right) && (
        <div className="relative flex items-center justify-between px-4 py-3" style={{ borderBottom: `1px solid ${accent}1f` }}>
          <div className="flex items-center gap-2 min-w-0">
            {icon && <span style={{ color: accent }}>{icon}</span>}
            {typeof title === 'string'
              ? <h3 className="text-sm font-semibold tracking-wide truncate" style={{ color: '#e2f6ff' }}>{title}</h3>
              : title}
            {code && <span className="text-[10px] font-mono ml-1" style={{ color: `${accent}99` }}>{code}</span>}
          </div>
          {right}
        </div>
      )}
      <div className="relative">{children}</div>
    </div>
  )
}

// ── Sparkline de área con glow ───────────────────────────────────────────────
export function SparkArea({ data, color = NEON.cyan, width = 130, height = 40, dots = false }: {
  data: number[]; color?: string; width?: number; height?: number; dots?: boolean
}) {
  const pts = (data ?? []).filter(v => typeof v === 'number' && isFinite(v))
  if (pts.length < 2) return <div style={{ width, height }} />
  const mn = Math.min(...pts), mx = Math.max(...pts), rng = mx - mn || 1
  const xs = pts.map((_, i) => (i / (pts.length - 1)) * width)
  const ys = pts.map(v => height - ((v - mn) / rng) * (height - 7) - 3.5)
  const line = xs.map((x, i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${ys[i].toFixed(1)}`).join(' ')
  const area = `${line} L${width},${height} L0,${height} Z`
  const uid = `ea-${color.replace(/[^a-z0-9]/gi, '')}-${Math.round(width)}`
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ overflow: 'visible' }}>
      <defs>
        <linearGradient id={uid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.5" />
          <stop offset="100%" stopColor={color} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${uid})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round"
            style={{ filter: `drop-shadow(0 0 3px ${color})` }} />
      {dots && xs.map((x, i) => (
        <circle key={i} cx={x} cy={ys[i]} r="1.6" fill={color} opacity={0.8} />
      ))}
      <circle cx={xs[xs.length - 1]} cy={ys[ys.length - 1]} r="2.8" fill={color}
              style={{ filter: `drop-shadow(0 0 5px ${color})` }} />
    </svg>
  )
}

// ── Tarjeta de métrica núcleo ────────────────────────────────────────────────
export function CoreMetric({ label, value, sub, varPct, accent = NEON.cyan, spark, onClick }: {
  label: string; value: string; sub?: string; varPct?: number | null
  accent?: string; spark?: number[]; onClick?: () => void
}) {
  const vc = varPct == null ? '#7c97ad' : varPct >= 0 ? NEON.green : NEON.red
  return (
    <div onClick={onClick}
      className={`relative rounded-lg px-3.5 py-3 overflow-hidden transition-all ${onClick ? 'cursor-pointer hover:-translate-y-0.5' : ''}`}
      style={{
        background: 'linear-gradient(150deg,#07203440 0%,#04121f80 100%)',
        border: `1px solid ${accent}33`,
        boxShadow: `inset 0 1px 0 ${accent}1a`,
      }}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[10px] font-bold uppercase tracking-[0.12em] truncate" style={{ color: accent }}>{label}</p>
        <span className="w-1.5 h-1.5 rounded-full flex-shrink-0 mt-1 animate-pulse" style={{ background: accent, boxShadow: `0 0 6px ${accent}` }} />
      </div>
      <p className="text-white text-[1.7rem] font-bold leading-tight mt-1" style={{ textShadow: `0 0 16px ${accent}55` }}>{value}</p>
      <div className="flex items-center gap-1.5 mt-0.5 min-h-[16px]">
        {varPct != null && <span className="text-[11px] font-bold" style={{ color: vc }}>{varPct >= 0 ? '▲' : '▼'} {Math.abs(varPct).toFixed(1)}%</span>}
        {sub && <span className="text-[10px] truncate" style={{ color: '#7c97ad' }}>{sub}</span>}
      </div>
      {spark && spark.length > 1 && (
        <div className="mt-2 -mx-1"><SparkArea data={spark} color={accent} width={150} height={34} /></div>
      )}
    </div>
  )
}

// ── Tarjeta grande YoY con área + animación de conteo ────────────────────────
function useCountUp(target: number, ms = 900) {
  const [v, setV] = useState(0)
  useEffect(() => {
    let raf = 0; const t0 = performance.now()
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / ms)
      setV(target * (1 - Math.pow(1 - p, 3)))
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, ms])
  return v
}

export function YoYCard({ label, code, value, fmt, spark, varPct, periodoLabel, accent = NEON.cyan }: {
  label: string; code?: string; value: number; fmt: (v: number) => string
  spark: number[]; varPct?: number | null; periodoLabel?: string; accent?: string
}) {
  const animated = useCountUp(value)
  const vc = varPct == null ? '#7c97ad' : varPct >= 0 ? NEON.green : NEON.red
  return (
    <HudPanel accent={accent}>
      <div className="px-4 pt-3.5 pb-1 flex items-center justify-between">
        <span className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: accent }}>{label}</span>
        {code && <span className="text-[10px] font-mono" style={{ color: `${accent}88` }}>{code}</span>}
      </div>
      <div className="px-4">
        <p className="text-white text-[2.1rem] font-bold leading-none" style={{ textShadow: `0 0 18px ${accent}66` }}>{fmt(animated)}</p>
      </div>
      <div className="mt-1"><SparkArea data={spark} color={accent} width={420} height={92} dots /></div>
      <div className="flex items-center justify-between px-4 pb-3 -mt-1">
        <span className="text-[10px]" style={{ color: '#7c97ad' }}>{periodoLabel ?? ''}</span>
        {varPct != null && (
          <span className="text-sm font-bold" style={{ color: vc }}>{varPct >= 0 ? '↑' : '↓'} {Math.abs(varPct).toFixed(1)}%</span>
        )}
      </div>
    </HudPanel>
  )
}

// ── Gauge radial (Risk Score) ────────────────────────────────────────────────
export function RadialGauge({ value, max = 100, label, size = 200 }: {
  value: number; max?: number; label?: string; size?: number
}) {
  const animated = useCountUp(value, 1100)
  const pct = Math.max(0, Math.min(1, animated / max))
  const color = value >= 80 ? NEON.green : value >= 60 ? NEON.amber : NEON.red
  const R = size / 2 - 16
  const cx = size / 2, cy = size / 2
  const startA = 135, sweep = 270
  const polar = (ang: number, r = R) => {
    const a = (ang - 90) * Math.PI / 180
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)]
  }
  const arc = (a0: number, a1: number, r = R) => {
    const [x0, y0] = polar(a0, r), [x1, y1] = polar(a1, r)
    const large = a1 - a0 > 180 ? 1 : 0
    return `M${x0},${y0} A${r},${r} 0 ${large} 1 ${x1},${y1}`
  }
  const ticks = Array.from({ length: 28 }, (_, i) => startA + (sweep * i) / 27)
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <defs>
        <linearGradient id="gauge-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.5" />
          <stop offset="100%" stopColor={color} />
        </linearGradient>
      </defs>
      {/* track */}
      <path d={arc(startA, startA + sweep)} fill="none" stroke="#13314a" strokeWidth="10" strokeLinecap="round" />
      {/* value arc */}
      <path d={arc(startA, startA + sweep * pct)} fill="none" stroke="url(#gauge-grad)" strokeWidth="10" strokeLinecap="round"
            style={{ filter: `drop-shadow(0 0 8px ${color})` }} />
      {/* ticks */}
      {ticks.map((a, i) => {
        const [x0, y0] = polar(a, R - 14); const [x1, y1] = polar(a, R - 8)
        const on = i / 27 <= pct
        return <line key={i} x1={x0} y1={y0} x2={x1} y2={y1} stroke={on ? color : '#1d3a52'} strokeWidth="1.6"
                     opacity={on ? 0.9 : 0.25} />
      })}
      {/* needle */}
      {(() => { const [nx, ny] = polar(startA + sweep * pct, R - 22); return (
        <line x1={cx} y1={cy} x2={nx} y2={ny} stroke={color} strokeWidth="2.5" strokeLinecap="round"
              style={{ filter: `drop-shadow(0 0 4px ${color})` }} />
      )})()}
      <circle cx={cx} cy={cy} r="6" fill={color} style={{ filter: `drop-shadow(0 0 6px ${color})` }} />
      <text x={cx} y={cy + 38} textAnchor="middle" fontSize={size * 0.26} fontWeight="800" fill="#ffffff"
            style={{ filter: `drop-shadow(0 0 10px ${color}88)` }}>{Math.round(animated)}</text>
      <text x={cx} y={cy + 58} textAnchor="middle" fontSize="11" fill="#7c97ad">/ {max}</text>
      {label && <text x={cx} y={cy + 76} textAnchor="middle" fontSize="10" fill={color} fontWeight="700">{label.toUpperCase()}</text>}
    </svg>
  )
}

// ── Grafo de red animado (Engine Status) ─────────────────────────────────────
export function EngineGraph({ height = 360 }: { height?: number }) {
  const W = 460, H = height
  const nodes = [
    { id: 0, x: 0.50, y: 0.10, r: 16, c: NEON.cyan,   pulse: true },
    { id: 1, x: 0.20, y: 0.32, r: 11, c: NEON.blue },
    { id: 2, x: 0.78, y: 0.30, r: 13, c: NEON.cyan },
    { id: 3, x: 0.40, y: 0.50, r: 9,  c: NEON.purple },
    { id: 4, x: 0.66, y: 0.56, r: 10, c: NEON.blue },
    { id: 5, x: 0.24, y: 0.70, r: 8,  c: NEON.cyan },
    { id: 6, x: 0.84, y: 0.74, r: 9,  c: NEON.purple },
    { id: 7, x: 0.50, y: 0.88, r: 18, c: NEON.cyan,   pulse: true },
  ]
  const edges = [[0,1],[0,2],[0,3],[1,3],[2,4],[3,4],[3,5],[4,6],[5,7],[4,7],[6,7],[1,5]]
  const px = (n: any) => n.x * W, py = (n: any) => n.y * H
  return (
    <svg width="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" style={{ display: 'block' }}>
      <defs>
        <radialGradient id="eg-node" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#bff6ff" />
          <stop offset="60%" stopColor={NEON.cyan} />
          <stop offset="100%" stopColor={NEON.blue} />
        </radialGradient>
      </defs>
      {/* edges + paquetes de datos */}
      {edges.map(([a, b], i) => {
        const na = nodes[a], nb = nodes[b]
        const d = `M${px(na)},${py(na)} L${px(nb)},${py(nb)}`
        return (
          <g key={i}>
            <path d={d} stroke={`${NEON.cyan}33`} strokeWidth="1.2" fill="none" />
            <circle r="2.6" fill={NEON.cyan} style={{ filter: `drop-shadow(0 0 4px ${NEON.cyan})` }}>
              <animateMotion dur={`${2.4 + (i % 4) * 0.7}s`} repeatCount="indefinite" path={d} begin={`${(i % 5) * 0.5}s`} />
            </circle>
          </g>
        )
      })}
      {/* nodos */}
      {nodes.map((n) => (
        <g key={n.id}>
          {n.pulse && (
            <circle cx={px(n)} cy={py(n)} r={n.r} fill="none" stroke={n.c} strokeWidth="1.5" opacity="0.6">
              <animate attributeName="r" values={`${n.r};${n.r + 14};${n.r}`} dur="2.6s" repeatCount="indefinite" />
              <animate attributeName="opacity" values="0.6;0;0.6" dur="2.6s" repeatCount="indefinite" />
            </circle>
          )}
          <circle cx={px(n)} cy={py(n)} r={n.r} fill={n.pulse ? 'url(#eg-node)' : n.c}
                  style={{ filter: `drop-shadow(0 0 ${n.pulse ? 10 : 5}px ${n.c})` }} />
          <circle cx={px(n)} cy={py(n)} r={n.r * 0.45} fill="#eaffff" opacity="0.85" />
        </g>
      ))}
    </svg>
  )
}
