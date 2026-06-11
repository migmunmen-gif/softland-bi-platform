/**
 * Componentes visuales "neón / circuito" para la pestaña Estado de Resultados.
 * SOLO estilo — no calculan nada: reciben los mismos valores que ya entrega el
 * backend (er.resumen / er.tendencia) y los pintan con estética sci-fi.
 */
import type { ReactNode } from 'react'

const NEON = {
  cyan:   '#22d3ee',
  green:  '#34d399',
  blue:   '#3b82f6',
  purple: '#a855f7',
  red:    '#fb7185',
}

// ── Mini sparkline de área con glow ──────────────────────────────────────────
export function SparkArea({ data, color = NEON.cyan, width = 96, height = 40 }: {
  data: number[]; color?: string; width?: number; height?: number
}) {
  const pts = (data ?? []).filter(v => typeof v === 'number' && isFinite(v))
  if (pts.length < 2) return <div style={{ width, height }} />
  const mn = Math.min(...pts), mx = Math.max(...pts), rng = mx - mn || 1
  const xs = pts.map((_, i) => (i / (pts.length - 1)) * width)
  const ys = pts.map(v => height - ((v - mn) / rng) * (height - 6) - 3)
  const line = xs.map((x, i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${ys[i].toFixed(1)}`).join(' ')
  const area = `${line} L${width},${height} L0,${height} Z`
  const uid = `spk-${color.replace(/[^a-z0-9]/gi, '')}`
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ overflow: 'visible' }}>
      <defs>
        <linearGradient id={uid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.45" />
          <stop offset="100%" stopColor={color} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${uid})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round"
            strokeLinecap="round" style={{ filter: `drop-shadow(0 0 3px ${color})` }} />
      <circle cx={xs[xs.length - 1]} cy={ys[ys.length - 1]} r="2.6" fill={color}
              style={{ filter: `drop-shadow(0 0 4px ${color})` }} />
    </svg>
  )
}

// ── Esquinas tipo HUD ────────────────────────────────────────────────────────
function Corners({ color }: { color: string }) {
  const c = `${color}aa`
  const base = 'absolute w-3 h-3 pointer-events-none'
  return (
    <>
      <span className={`${base} top-0 left-0`}   style={{ borderTop: `1.5px solid ${c}`, borderLeft: `1.5px solid ${c}` }} />
      <span className={`${base} top-0 right-0`}   style={{ borderTop: `1.5px solid ${c}`, borderRight: `1.5px solid ${c}` }} />
      <span className={`${base} bottom-0 left-0`} style={{ borderBottom: `1.5px solid ${c}`, borderLeft: `1.5px solid ${c}` }} />
      <span className={`${base} bottom-0 right-0`}style={{ borderBottom: `1.5px solid ${c}`, borderRight: `1.5px solid ${c}` }} />
    </>
  )
}

// ── Panel con fondo de circuito + glow ───────────────────────────────────────
export function NeonPanel({ title, right, children, accent = NEON.cyan, pad = true }: {
  title?: ReactNode; right?: ReactNode; children: ReactNode; accent?: string; pad?: boolean
}) {
  return (
    <div className="relative rounded-xl overflow-hidden" style={{
      background: 'linear-gradient(160deg,#04131f 0%,#06182b 55%,#040f1b 100%)',
      border: `1px solid ${accent}33`,
      boxShadow: `0 0 0 1px ${accent}10, 0 10px 44px -16px ${accent}66, inset 0 1px 0 ${accent}18`,
    }}>
      {/* textura circuito */}
      <div className="absolute inset-0 pointer-events-none" style={{
        opacity: 0.05,
        backgroundImage:
          `linear-gradient(${accent} 1px, transparent 1px), linear-gradient(90deg, ${accent} 1px, transparent 1px)`,
        backgroundSize: '34px 34px',
      }} />
      {/* halo superior */}
      <div className="absolute inset-x-0 top-0 h-px pointer-events-none"
           style={{ background: `linear-gradient(90deg, transparent, ${accent}cc, transparent)` }} />
      <Corners color={accent} />
      {(title || right) && (
        <div className="relative flex items-center justify-between px-4 py-3"
             style={{ borderBottom: `1px solid ${accent}1f` }}>
          {typeof title === 'string'
            ? <h3 className="text-sm font-semibold tracking-wide" style={{ color: '#e2f6ff' }}>{title}</h3>
            : title}
          {right}
        </div>
      )}
      <div className={`relative ${pad ? 'p-4' : ''}`}>{children}</div>
    </div>
  )
}

// ── Tarjeta KPI neón con sparkline ───────────────────────────────────────────
export function NeonKPI({ label, value, accent = NEON.cyan, spark, badge }: {
  label: string; value: string; accent?: string; spark?: number[]; badge?: string
}) {
  return (
    <div className="relative rounded-xl overflow-hidden px-4 py-4" style={{
      background: 'linear-gradient(150deg,#06192c 0%,#04121f 70%)',
      border: `1px solid ${accent}40`,
      boxShadow: `0 0 0 1px ${accent}12, 0 8px 30px -14px ${accent}88, inset 0 1px 0 ${accent}1f`,
    }}>
      <Corners color={accent} />
      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.15em]" style={{ color: `${accent}` }}>{label}</p>
          <p className="text-white text-[1.9rem] font-bold leading-tight mt-2"
             style={{ textShadow: `0 0 18px ${accent}66` }}>{value}</p>
        </div>
        <div className="flex flex-col items-end gap-1 flex-shrink-0">
          {spark && spark.length > 1 && <SparkArea data={spark} color={accent} />}
          {badge && (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded"
                  style={{ color: accent, background: `${accent}14`, border: `1px solid ${accent}33` }}>{badge}</span>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Cascada (waterfall) estilo circuito ──────────────────────────────────────
type WItem = { label: string; value: number; type: 'relative' | 'total' }

export function NeonWaterfall({ items, height = 300, fmt }: {
  items: WItem[]; height?: number; fmt: (v: number) => string
}) {
  const W = 1100
  const padT = 28, padB = 60, padL = 24, padR = 24
  const plotH = height - padT - padB
  const n = items.length
  const slot = (W - padL - padR) / n
  const barW = Math.min(slot * 0.52, 120)

  // posición acumulada (lógica de cascada estándar)
  let running = 0
  const bars = items.map(it => {
    let lo: number, hi: number
    if (it.type === 'total') { lo = Math.min(0, it.value); hi = Math.max(0, it.value); running = it.value }
    else { const s = running; running += it.value; lo = Math.min(s, running); hi = Math.max(s, running) }
    const isNeg = it.value < 0
    const color = it.type === 'total' ? NEON.cyan : isNeg ? NEON.red : NEON.green
    return { ...it, lo, hi, color }
  })

  const maxV = Math.max(...bars.map(b => b.hi), 0)
  const minV = Math.min(...bars.map(b => b.lo), 0)
  const span = (maxV - minV) || 1
  const yOf = (v: number) => padT + ((maxV - v) / span) * plotH
  const cx = (i: number) => padL + slot * i + slot / 2

  return (
    <svg width="100%" viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="xMidYMid meet"
         style={{ display: 'block' }}>
      <defs>
        {bars.map((b, i) => (
          <linearGradient key={i} id={`wf-${i}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={b.color} stopOpacity="0.95" />
            <stop offset="100%" stopColor={b.color} stopOpacity="0.35" />
          </linearGradient>
        ))}
      </defs>

      {/* baseline */}
      <line x1={padL} y1={yOf(0)} x2={W - padR} y2={yOf(0)} stroke="#1e3a52" strokeWidth="1" strokeDasharray="4 4" />

      {/* conectores tipo circuito */}
      {bars.map((b, i) => {
        if (i === 0) return null
        const prev = bars[i - 1]
        const y = yOf(prev.type === 'total' ? prev.value : (prev.value < 0 ? prev.lo : prev.hi))
        const x1 = cx(i - 1) + barW / 2
        const x2 = cx(i) - barW / 2
        const midX = (x1 + x2) / 2
        return (
          <g key={`c-${i}`}>
            <path d={`M${x1},${y} H${midX} V${yOf(b.type === 'total' ? Math.max(0, b.value) : b.hi)} `}
                  fill="none" stroke={`${NEON.cyan}55`} strokeWidth="1.4" />
            <path d={`M${midX},${yOf(b.type === 'total' ? Math.max(0, b.value) : b.hi)} H${x2}`}
                  fill="none" stroke={`${NEON.cyan}55`} strokeWidth="1.4" />
            <circle cx={midX} cy={y} r="2.4" fill={NEON.cyan} style={{ filter: `drop-shadow(0 0 4px ${NEON.cyan})` }} />
          </g>
        )
      })}

      {/* barras */}
      {bars.map((b, i) => {
        const x = cx(i) - barW / 2
        const yTop = yOf(b.hi)
        const h = Math.max(2, yOf(b.lo) - yOf(b.hi))
        return (
          <g key={`b-${i}`}>
            <title>{`${b.label}: ${fmt(b.value)}`}</title>
            <rect x={x} y={yTop} width={barW} height={h} rx="6"
                  fill={`url(#wf-${i})`} stroke={b.color} strokeWidth="1.2"
                  style={{ filter: `drop-shadow(0 0 10px ${b.color}66)` }} />
            {/* valor sobre la barra */}
            <text x={cx(i)} y={yTop - 8} textAnchor="middle"
                  fontSize="15" fontWeight="700" fill={b.color}
                  style={{ filter: `drop-shadow(0 0 6px ${b.color}88)` }}>{fmt(b.value)}</text>
            {/* etiqueta */}
            <text x={cx(i)} y={height - padB + 22} textAnchor="middle" fontSize="13" fill="#9fb6c9">{b.label}</text>
          </g>
        )
      })}
    </svg>
  )
}

export const NEON_PALETTE = NEON
