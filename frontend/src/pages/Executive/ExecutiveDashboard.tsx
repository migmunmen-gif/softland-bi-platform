import { useEffect, useState, useCallback } from 'react'
import {
  RefreshCw, Loader2, AlertTriangle, TrendingUp, TrendingDown,
  Minus, Activity, DollarSign, Shield, BarChart2, Zap,
  ChevronRight, CheckCircle2, Info, ChevronDown,
} from 'lucide-react'
import clsx from 'clsx'
import { analyticsApi } from '../../services/analytics-api'
import { LineChart, WaterfallChart } from '../../components/charts/PlotlyChart'
import { fmtPct, fmtDays, fmtX, varTextClass } from '../../utils/formatters'
import { HudPanel, CoreMetric, YoYCard, RadialGauge, EngineGraph, NEON } from './ExecutiveNeonUI'

// Paleta por tarjeta de métrica núcleo (ciclo de acentos)
const CORE_ACCENTS = [NEON.cyan, NEON.green, NEON.blue, NEON.cyan, NEON.purple, NEON.amber]

// ─────────────────────────────────────────────────────────────────────────────
// Formatters
// ─────────────────────────────────────────────────────────────────────────────
function fmtCLP(v: number, digits = 1): string {
  if (!isFinite(v)) return '$0'
  const abs = Math.abs(v)
  const sign = v < 0 ? '-' : ''
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(digits)}T`
  if (abs >= 1e9)  return `${sign}$${(abs / 1e9).toFixed(digits)}B`
  if (abs >= 1e6)  return `${sign}$${(abs / 1e6).toFixed(digits)}M`
  if (abs >= 1e3)  return `${sign}$${(abs / 1e3).toFixed(0)}K`
  return `${sign}$${abs.toLocaleString('es-CL')}`
}

function fmtVal(value: number, unit: string): string {
  if (unit === '%')    return `${value.toFixed(1)}%`
  if (unit === 'x')    return `${value.toFixed(2)}x`
  if (unit === '/100') return `${Math.round(value)}`
  return fmtCLP(value)
}

// ─────────────────────────────────────────────────────────────────────────────
// Inline Sparkline (SVG)
// ─────────────────────────────────────────────────────────────────────────────
function Sparkline({ data, color = '#10b981', w = 72, h = 28 }: {
  data: number[]; color?: string; w?: number; h?: number
}) {
  if (!data || data.length < 2) return <div style={{ width: w, height: h }} />
  const min = Math.min(...data)
  const max = Math.max(...data)
  const range = max - min || 1
  const pts = data.map((v, i) => {
    const x = (i / (data.length - 1)) * w
    const y = h - ((v - min) / range) * (h - 4) - 2
    return `${x.toFixed(1)},${y.toFixed(1)}`
  }).join(' ')
  // fill area under line
  const first = `0,${h}`
  const last  = `${w},${h}`
  return (
    <svg width={w} height={h} className="overflow-visible opacity-90">
      <defs>
        <linearGradient id={`sg-${color.replace('#','')}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.25" />
          <stop offset="100%" stopColor={color} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <polygon
        points={`${first} ${pts} ${last}`}
        fill={`url(#sg-${color.replace('#','')})`}
      />
      <polyline
        points={pts}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Strategic KPI Card
// ─────────────────────────────────────────────────────────────────────────────
interface KpiDef {
  id: string; label: string; value: number; prev_value?: number | null
  variacion_pct?: number | null; unit: string; trend?: string
  performance?: string; sparkline?: number[]; description?: string
  tooltip?: string; alerta?: string | null
}

const SPARK_COLORS: Record<string, string> = {
  good: '#10b981', bad: '#ef4444', neutral: '#3b82f6',
}
const PERF_TEXT: Record<string, string> = {
  good: 'text-emerald-400', bad: 'text-red-400', neutral: 'text-text-primary',
}
const PERF_BORDER: Record<string, string> = {
  good: 'border-emerald-500/15', bad: 'border-red-500/15', neutral: 'border-bg-border',
}

function StrategicKPI({ kpi, onClick }: { kpi: KpiDef; onClick?: () => void }) {
  const perf    = kpi.performance ?? 'neutral'
  const spColor = SPARK_COLORS[perf] ?? '#3b82f6'
  const varPct  = kpi.variacion_pct
  const TrendIcon = kpi.trend === 'up' ? TrendingUp : kpi.trend === 'down' ? TrendingDown : Minus

  return (
    <div
      className={clsx(
        'bg-bg-card border rounded-xl p-4 flex flex-col gap-1 transition-all group',
        PERF_BORDER[perf],
        onClick && 'cursor-pointer hover:border-accent-blue/30 hover:bg-bg-elevated/50',
      )}
      onClick={onClick}
      title={kpi.tooltip}
    >
      {/* Label row */}
      <div className="flex items-center justify-between gap-1">
        <span className="text-[10px] font-semibold uppercase tracking-widest text-text-muted truncate">
          {kpi.label}
        </span>
        <div className="flex items-center gap-1 flex-shrink-0">
          {kpi.alerta && (
            <span title={kpi.alerta}>
              <AlertTriangle className="w-3 h-3 text-amber-400" />
            </span>
          )}
          <TrendIcon className={clsx('w-3 h-3', SPARK_COLORS[perf] ? '' : 'text-text-muted')}
                     style={{ color: spColor }} />
          {onClick && <ChevronRight className="w-3 h-3 text-text-muted opacity-0 group-hover:opacity-100 transition-opacity" />}
        </div>
      </div>

      {/* Value */}
      <p className={clsx('text-2xl font-bold leading-none mt-1', PERF_TEXT[perf])}>
        {fmtVal(kpi.value, kpi.unit)}
        {kpi.unit === '/100' && (
          <span className="text-sm font-normal text-text-muted ml-0.5">/100</span>
        )}
      </p>

      {/* Variation badge + description */}
      <div className="flex items-center gap-1.5 mt-0.5 min-h-[18px]">
        {varPct != null && (
          <span className={clsx(
            'text-[10px] font-bold px-1.5 py-0.5 rounded-md',
            perf === 'good' ? 'bg-emerald-500/10 text-emerald-400'
            : perf === 'bad' ? 'bg-red-500/10 text-red-400'
            : 'bg-bg-elevated text-text-muted',
          )}>
            {varPct > 0 ? '+' : ''}{varPct.toFixed(1)}%
          </span>
        )}
        {kpi.description && (
          <span className="text-[10px] text-text-muted truncate">{kpi.description}</span>
        )}
      </div>

      {/* Sparkline */}
      {kpi.sparkline && kpi.sparkline.length >= 2 && (
        <div className="mt-2 -mx-1">
          <Sparkline data={kpi.sparkline} color={spColor} w={120} h={28} />
        </div>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Data Quality Badge
// ─────────────────────────────────────────────────────────────────────────────
function DataQualityBadge({ dq }: { dq: any }) {
  if (!dq || !dq.n_total) return null
  const pct  = dq.pct_clasificadas ?? 0
  const good = pct >= 90
  return (
    <div className={clsx(
      'flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs',
      good ? 'border-emerald-500/20 bg-emerald-500/5 text-emerald-400'
           : 'border-amber-500/20 bg-amber-500/5 text-amber-400',
    )}>
      {good ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
      <span className="font-semibold">{pct}%</span>
      <span className="text-text-muted font-normal">cuentas clasificadas</span>
      {dq.n_pendientes > 0 && (
        <span className="text-text-muted">· {dq.n_pendientes} pendientes</span>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Situación Financiera — Horizontal stacked bars
// ─────────────────────────────────────────────────────────────────────────────
function SituacionFinanciera({ data }: { data: any }) {
  if (!data || (!data.activo?.length && !data.pasivo_patrimonio?.length)) {
    return <div className="h-40 flex items-center justify-center text-text-muted text-xs">Sin datos</div>
  }

  const total = data.activo_total || 1

  const Bar = ({ items, label }: { items: any[]; label: string }) => {
    const barTotal = items.reduce((s: number, i: any) => s + (i.valor || 0), 0) || 1
    return (
      <div className="mb-3">
        <div className="flex items-center justify-between mb-1">
          <span className="text-[10px] text-text-muted uppercase tracking-wider font-semibold">{label}</span>
          <span className="text-[10px] text-text-muted">{fmtCLP(barTotal)}</span>
        </div>
        <div className="flex h-5 rounded-lg overflow-hidden gap-px">
          {items.filter(i => i.valor > 0).map((item: any, idx: number) => (
            <div
              key={idx}
              className="relative group/bar transition-all"
              style={{ width: `${(item.valor / barTotal * 100).toFixed(1)}%`, backgroundColor: item.color }}
            >
              <div className="absolute bottom-full mb-1.5 left-1/2 -translate-x-1/2 pointer-events-none
                              opacity-0 group-hover/bar:opacity-100 transition-opacity z-20
                              bg-bg-card border border-bg-border rounded-lg px-2 py-1 whitespace-nowrap text-[10px] text-text-secondary shadow-lg">
                <div className="font-semibold">{item.nombre}</div>
                <div>{fmtCLP(item.valor)} · {(item.valor / barTotal * 100).toFixed(1)}%</div>
              </div>
            </div>
          ))}
        </div>
        {/* Legend */}
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1.5">
          {items.filter(i => i.valor > 0).map((item: any, idx: number) => (
            <div key={idx} className="flex items-center gap-1">
              <div className="w-2 h-2 rounded-sm flex-shrink-0" style={{ backgroundColor: item.color }} />
              <span className="text-[10px] text-text-muted truncate max-w-[90px]">{item.nombre}</span>
              <span className="text-[10px] text-text-muted font-medium">{fmtCLP(item.valor, 0)}</span>
            </div>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-1">
      <Bar items={data.activo ?? []} label="Activos" />
      <Bar items={data.pasivo_patrimonio ?? []} label="Pasivos y Patrimonio" />
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Compact Insights
// ─────────────────────────────────────────────────────────────────────────────
function CompactInsights({ insights }: { insights: any[] }) {
  if (!insights?.length) return (
    <div className="text-text-muted text-xs text-center py-4">
      Los insights se generan con datos contables disponibles.
    </div>
  )
  return (
    <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
      {insights.map((ins: any, i: number) => (
        <div key={i} className={clsx(
          'flex items-start gap-2.5 p-3 rounded-xl border text-xs',
          ins.impacto === 'positivo' ? 'border-emerald-500/20 bg-emerald-500/5'
          : ins.impacto === 'negativo' ? 'border-red-500/15 bg-red-500/5'
          : 'border-bg-border bg-bg-elevated',
        )}>
          <span className="text-base leading-none mt-0.5 flex-shrink-0">{ins.emoji}</span>
          <div className="min-w-0">
            <p className={clsx(
              'font-semibold text-[11px] leading-tight mb-0.5 truncate',
              ins.impacto === 'positivo' ? 'text-emerald-400'
              : ins.impacto === 'negativo' ? 'text-red-400'
              : 'text-text-primary',
            )}>
              {ins.titulo}
            </p>
            <p className="text-text-muted text-[10px] leading-snug line-clamp-2">{ins.texto}</p>
          </div>
        </div>
      ))}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// YoY Comparison Row
// ─────────────────────────────────────────────────────────────────────────────
function YoYRow({ yoy }: { yoy: any }) {
  if (!yoy?.hay_datos_yoy) return null

  const metrics = [
    { label: 'Ventas Netas',   curr: yoy.ventas?.actual,        prev: yoy.ventas?.anterior,        pct: yoy.ventas?.variacion_pct,        fmt: (v: number) => fmtCLP(v),      hib: true  },
    { label: 'EBITDA Margin',  curr: yoy.ebitda_margin?.actual, prev: yoy.ebitda_margin?.anterior, pct: yoy.ebitda_margin?.variacion_pct, fmt: (v: number) => fmtPct(v),      hib: true  },
    { label: 'Resultado Neto', curr: yoy.resultado_neto?.actual,prev: yoy.resultado_neto?.anterior,pct: yoy.resultado_neto?.variacion_pct,fmt: (v: number) => fmtCLP(v),      hib: true  },
  ]

  return (
    <div className="grid grid-cols-3 gap-3">
      {metrics.map((m, i) => (
        <div key={i} className="bg-bg-card border border-bg-border rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-widest text-text-muted">{m.label}</span>
            <span className="text-[9px] text-text-muted px-1.5 py-0.5 rounded bg-bg-elevated">
              {yoy.periodo_anterior} → {yoy.periodo_actual}
            </span>
          </div>
          <div className="flex items-end gap-3">
            <div>
              <p className="text-lg font-bold text-text-primary">{m.curr != null ? m.fmt(m.curr) : '—'}</p>
              <p className="text-[10px] text-text-muted">{m.prev != null ? m.fmt(m.prev) : '—'} año ant.</p>
            </div>
            {m.pct != null && (
              <span className={clsx('text-sm font-bold ml-auto', varTextClass(m.pct, m.hib))}>
                {m.pct > 0 ? '↑' : m.pct < 0 ? '↓' : '→'} {Math.abs(m.pct).toFixed(1)}%
              </span>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Extended KPIs (DSO, DPO, ROA, ROE, Debt Ratio, Equity Ratio)
// ─────────────────────────────────────────────────────────────────────────────
function ExtendedKPIs({ ext }: { ext: any }) {
  const [open, setOpen] = useState(false)
  if (!ext) return null

  const kpis = [
    { key: 'dso',          label: ext.dso?.label          ?? 'DSO',          value: ext.dso?.valor          ?? 0,  unit: ext.dso?.unit          ?? 'días',fmt: fmtDays, hib: false, tooltip: ext.dso?.tooltip },
    { key: 'dpo',          label: ext.dpo?.label          ?? 'DPO',          value: ext.dpo?.valor          ?? 0,  unit: ext.dpo?.unit          ?? 'días',fmt: fmtDays, hib: true,  tooltip: ext.dpo?.tooltip },
    { key: 'roa',          label: ext.roa?.label          ?? 'ROA',          value: ext.roa?.valor          ?? 0,  unit: ext.roa?.unit          ?? '%',   fmt: fmtPct,  hib: true,  tooltip: ext.roa?.tooltip },
    { key: 'roe',          label: ext.roe?.label          ?? 'ROE',          value: ext.roe?.valor          ?? 0,  unit: ext.roe?.unit          ?? '%',   fmt: fmtPct,  hib: true,  tooltip: ext.roe?.tooltip },
    { key: 'debt_ratio',   label: ext.debt_ratio?.label   ?? 'Deuda/Activos',value: ext.debt_ratio?.valor   ?? 0,  unit: ext.debt_ratio?.unit   ?? '%',   fmt: fmtPct,  hib: false, tooltip: ext.debt_ratio?.tooltip },
    { key: 'equity_ratio', label: ext.equity_ratio?.label ?? 'Equity Ratio', value: ext.equity_ratio?.valor ?? 0,  unit: ext.equity_ratio?.unit ?? '%',   fmt: fmtPct,  hib: true,  tooltip: ext.equity_ratio?.tooltip },
    { key: 'deuda_ebitda', label: ext.deuda_ebitda?.label ?? 'Deuda/EBITDA', value: ext.deuda_ebitda?.valor ?? 0,  unit: ext.deuda_ebitda?.unit ?? 'x',   fmt: fmtX,    hib: false, tooltip: ext.deuda_ebitda?.tooltip },
  ]

  return (
    <div className="bg-bg-card border border-bg-border rounded-xl overflow-hidden">
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between px-4 py-3 hover:bg-bg-elevated/50 transition-colors"
      >
        <div className="flex items-center gap-2">
          <Activity className="w-3.5 h-3.5 text-text-muted" />
          <span className="text-text-secondary text-xs font-semibold uppercase tracking-wider">KPIs Financieros Extendidos</span>
          <span className="text-[10px] text-text-muted ml-1">DSO · DPO · ROA · ROE · Endeudamiento</span>
        </div>
        <ChevronDown className={clsx('w-3.5 h-3.5 text-text-muted transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="grid grid-cols-3 md:grid-cols-4 xl:grid-cols-7 gap-px bg-bg-border border-t border-bg-border">
          {kpis.map(k => (
            <div key={k.key} className="bg-bg-card p-3.5 flex flex-col gap-0.5" title={k.tooltip ?? ''}>
              <span className="text-[9px] font-semibold uppercase tracking-widest text-text-muted">{k.label}</span>
              <span className="text-base font-bold text-text-primary">{k.fmt(k.value)}</span>
              <span className="text-[10px] text-text-muted">{ext[k.key]?.description ?? ''}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Aging CxC Panel
// ─────────────────────────────────────────────────────────────────────────────
function AgingCxCPanel({ aging }: { aging: any }) {
  if (!aging?.buckets?.length || !aging.total_cxc) return null

  return (
    <div className="bg-bg-card border border-bg-border rounded-xl p-4">
      <div className="flex items-center gap-2 mb-3">
        <DollarSign className="w-4 h-4 text-amber-400" />
        <h3 className="text-text-primary text-sm font-semibold">Aging Cuentas por Cobrar</h3>
        <span className="text-text-muted text-xs ml-auto">
          Total CxC: <span className="text-text-secondary font-semibold">{fmtCLP(aging.total_cxc)}</span>
        </span>
        <span className={clsx(
          'text-[10px] font-bold px-2 py-0.5 rounded-md',
          aging.pct_vencido > 40 ? 'bg-red-500/10 text-red-400'
          : aging.pct_vencido > 20 ? 'bg-amber-500/10 text-amber-400'
          : 'bg-emerald-500/10 text-emerald-400',
        )}>
          {aging.pct_vencido}% vencido
        </span>
      </div>

      {/* Stacked bar */}
      <div className="flex h-5 rounded-lg overflow-hidden gap-px mb-3">
        {(aging.buckets as any[]).filter((b: any) => b.valor > 0).map((b: any, i: number) => (
          <div
            key={i}
            className="relative group/aging transition-all"
            style={{ width: `${b.pct}%`, backgroundColor: b.color }}
          >
            <div className="absolute bottom-full mb-1.5 left-1/2 -translate-x-1/2 pointer-events-none
                            opacity-0 group-hover/aging:opacity-100 transition-opacity z-20
                            bg-bg-card border border-bg-border rounded-lg px-2 py-1 whitespace-nowrap text-[10px] shadow-lg">
              <div className="font-semibold text-text-primary">{b.tramo}</div>
              <div className="text-text-muted">{fmtCLP(b.valor)} · {b.pct}%</div>
            </div>
          </div>
        ))}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-x-5 gap-y-1">
        {(aging.buckets as any[]).map((b: any, i: number) => (
          <div key={i} className="flex items-center gap-1.5 text-[10px]">
            <div className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ backgroundColor: b.color }} />
            <span className="text-text-muted">{b.tramo}</span>
            <span className="text-text-secondary font-semibold">{fmtCLP(b.valor)}</span>
            <span className="text-text-muted">({b.pct}%)</span>
          </div>
        ))}
        {aging.total_vencido > 0 && (
          <div className="ml-auto flex items-center gap-1.5 text-[10px]">
            <span className="text-text-muted">Vencido:</span>
            <span className="text-red-400 font-bold">{fmtCLP(aging.total_vencido)}</span>
          </div>
        )}
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Risk Center
// ─────────────────────────────────────────────────────────────────────────────
const NIVEL_CFG: Record<string, { bg: string; border: string; text: string; badge: string }> = {
  crítico: { bg: 'bg-red-500/8',   border: 'border-red-500/25',   text: 'text-red-400',    badge: 'bg-red-500/15 text-red-400' },
  alto:    { bg: 'bg-red-500/5',   border: 'border-red-500/15',   text: 'text-red-400',    badge: 'bg-red-500/10 text-red-400' },
  medio:   { bg: 'bg-amber-500/5', border: 'border-amber-500/15', text: 'text-amber-400',  badge: 'bg-amber-500/10 text-amber-400' },
  bajo:    { bg: 'bg-emerald-500/5', border: 'border-emerald-500/20', text: 'text-emerald-400', badge: 'bg-emerald-500/10 text-emerald-400' },
}
const TEND_COLOR: Record<string, string> = {
  'Empeorando': 'text-red-400', 'Estable': 'text-text-muted', 'Mejorando': 'text-emerald-400',
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function RiskCenterLegacy({ rc }: { rc: any }) {
  const score  = rc?.score?.valor ?? 100
  const scoreColor = score >= 80 ? 'text-emerald-400' : score >= 60 ? 'text-amber-400' : 'text-red-400'

  return (
    <div className="flex flex-col gap-3 h-full">
      {/* Gauge + summary */}
      <div className="flex items-center gap-4">
        <div className="w-40 flex-shrink-0" />
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline gap-2 mb-1">
            <span className={clsx('text-4xl font-black', scoreColor)}>{score}</span>
            <span className="text-text-muted text-sm">/100</span>
          </div>
          <div className="flex gap-2 mb-2 flex-wrap">
            {rc?.criticos > 0 && (
              <span className="px-2 py-0.5 text-[10px] font-bold rounded-md bg-red-500/15 text-red-400">
                {rc.criticos} CRÍTICOS
              </span>
            )}
            {rc?.altos > 0 && (
              <span className="px-2 py-0.5 text-[10px] font-bold rounded-md bg-amber-500/10 text-amber-400">
                {rc.altos} ALTOS
              </span>
            )}
            {rc?.medios > 0 && (
              <span className="px-2 py-0.5 text-[10px] font-bold rounded-md bg-amber-500/8 text-amber-400/70">
                {rc.medios} MEDIOS
              </span>
            )}
          </div>
          <p className="text-text-muted text-xs">
            {!rc?.criticos && !rc?.altos ? 'Sin alertas críticas detectadas' : 'Requiere atención ejecutiva'}
          </p>
        </div>
      </div>

      {/* Risk list */}
      <div className="space-y-1.5 overflow-y-auto max-h-56 pr-0.5">
        {(rc?.top_risks ?? []).map((r: any, i: number) => {
          const cfg = NIVEL_CFG[r.nivel] ?? NIVEL_CFG.medio
          return (
            <div key={i} className={clsx('flex items-center gap-2 p-2.5 rounded-lg border text-xs', cfg.bg, cfg.border)}>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 mb-0.5">
                  <span className={clsx('font-semibold text-[11px] truncate', cfg.text)}>{r.titulo}</span>
                  <span className={clsx('text-[9px] font-bold px-1.5 py-0.5 rounded uppercase ml-auto flex-shrink-0', cfg.badge)}>
                    {r.nivel}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-text-muted text-[10px]">
                    Impacto: <span className={clsx('font-semibold', cfg.text)}>{r.impacto_financiero}</span>
                  </span>
                  {r.tendencia_riesgo && (
                    <span className={clsx('text-[10px] font-medium', TEND_COLOR[r.tendencia_riesgo] ?? 'text-text-muted')}>
                      {r.tendencia_riesgo === 'Empeorando' ? '↓' : r.tendencia_riesgo === 'Mejorando' ? '↑' : '→'} {r.tendencia_riesgo}
                    </span>
                  )}
                </div>
              </div>
            </div>
          )
        })}
        {(!rc?.top_risks || rc.top_risks.length === 0) && (
          <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-500/5 border border-emerald-500/20 text-xs text-emerald-400">
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
            Sin alertas críticas detectadas
          </div>
        )}
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Main Dashboard
// ─────────────────────────────────────────────────────────────────────────────
interface Props {
  onNavigate?: (page: string) => void
}

export function ExecutiveDashboard({ onNavigate }: Props = {}) {
  const [data,    setData]    = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState('')

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const d = await analyticsApi.executiveIntelligence()
      setData(d)
    } catch (e: any) {
      setError(e?.response?.data?.detail || 'Error al cargar Executive Intelligence Center.')
    }
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  // ── Loading ──────────────────────────────────────────────────────────────
  if (loading) return (
    <div className="flex flex-col items-center justify-center h-72 gap-4">
      <Loader2 className="w-7 h-7 text-accent-blue animate-spin" />
      <div className="text-center">
        <p className="text-text-secondary text-sm font-medium">Cargando Executive Intelligence Center</p>
        <p className="text-text-muted text-xs mt-1">Consultando Softland ERP y calculando métricas...</p>
      </div>
    </div>
  )

  // ── Error ────────────────────────────────────────────────────────────────
  if (error) return (
    <div className="flex flex-col items-center justify-center h-72 gap-3">
      <AlertTriangle className="w-8 h-8 text-amber-400" />
      <p className="text-text-secondary text-sm text-center max-w-md">{error}</p>
      <button onClick={load} className="text-accent-blue text-sm hover:underline flex items-center gap-1">
        <RefreshCw className="w-3.5 h-3.5" /> Reintentar
      </button>
    </div>
  )

  // ── Destructure data ─────────────────────────────────────────────────────
  const kpis      = data?.strategic_kpis ?? []
  const extKpis   = data?.extended_kpis ?? null
  const yoy       = data?.yoy_comparison ?? {}
  const agingCxc  = data?.aging_cxc ?? {}
  const wf        = data?.waterfall ?? {}
  const situacion = data?.situacion_financiera ?? {}
  const rc        = data?.risk_center ?? {}
  const trends    = data?.key_trends ?? {}
  const insights  = data?.insights ?? []
  const dq        = data?.data_quality ?? {}
  const periodo   = data?.periodo ?? ''

  // Waterfall arrays
  const wfLabels = wf.labels ?? []
  const wfValues = wf.values ?? []

  // Key Trends chart series
  const tPeriodos = trends.periodos ?? []
  const trendSeries = [
    { name: 'Ventas', x: tPeriodos, y: trends.ventas ?? [], color: '#3b82f6', dash: 'solid' as const },
    { name: 'Margen Bruto %', x: tPeriodos, y: trends.margen_bruto ?? [], color: '#10b981', dash: 'dash' as const },
    { name: 'EBITDA %', x: tPeriodos, y: trends.ebitda ?? [], color: '#8b5cf6', dash: 'dot' as const },
  ].filter(s => s.y.length > 0)

  // Drill-down navigation map (pageId values used by App.tsx setActivePage)
  const drillDown: Record<string, string> = {
    liquidez_corriente: 'accounting',
    capital_trabajo:    'accounting',
    ventas_netas:       'commercial',
    ebitda_margin:      'accounting',
    caja_disponible:    'accounting',
    risk_score:         'risk',
  }

  // ── Helpers para tarjetas YoY ──────────────────────────────────────────────
  const periodoLabel = yoy?.periodo_anterior && yoy?.periodo_actual
    ? `${yoy.periodo_anterior} → ${yoy.periodo_actual}` : (periodo || '')

  return (
    <div className="space-y-5 animate-fade-in">

      {/* ── Header ─────────────────────────────────────────────────────── */}
      <div className="relative flex items-center justify-between rounded-xl px-5 py-3 overflow-hidden"
        style={{
          background: 'linear-gradient(120deg,#05182b 0%,#072138 50%,#04111f 100%)',
          border: `1px solid ${NEON.cyan}33`,
          boxShadow: `0 0 0 1px ${NEON.cyan}10, 0 14px 50px -22px ${NEON.cyan}88`,
        }}>
        <div className="absolute inset-x-0 top-0 h-px" style={{ background: `linear-gradient(90deg,transparent,${NEON.cyan},transparent)` }} />
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg flex items-center justify-center"
               style={{ background: `${NEON.cyan}18`, border: `1px solid ${NEON.cyan}44` }}>
            <Zap className="w-5 h-5" style={{ color: NEON.cyan }} />
          </div>
          <div>
            <h1 className="font-bold text-lg tracking-wide" style={{ color: '#eafdff', textShadow: `0 0 18px ${NEON.cyan}55` }}>
              Executive Intelligence
            </h1>
            <p className="text-[11px] mt-0.5" style={{ color: '#7c97ad' }}>CEO · CFO · Directorio · FP&A · {periodo}</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <DataQualityBadge dq={dq} />
          <span className="flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-md"
                style={{ color: NEON.green, background: `${NEON.green}12`, border: `1px solid ${NEON.green}33` }}>
            <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: NEON.green, boxShadow: `0 0 6px ${NEON.green}` }} />
            Live Data Sync
          </span>
          <button onClick={load} className="flex items-center gap-1.5 text-xs transition-colors"
                  style={{ color: '#7c97ad' }}>
            <RefreshCw className="w-3.5 h-3.5" /> Actualizar
          </button>
        </div>
      </div>

      {/* ── Financial Core Metrics ─────────────────────────────────────── */}
      <HudPanel
        title="Financial Core Metrics" icon={<BarChart2 className="w-4 h-4" />} accent={NEON.cyan}
        right={
          <span className="flex items-center gap-1.5 text-[10px] font-semibold px-2 py-0.5 rounded"
                style={{ color: NEON.green, background: `${NEON.green}12`, border: `1px solid ${NEON.green}33` }}>
            <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: NEON.green }} /> Live Data Sync
          </span>
        }
      >
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 p-4">
          {kpis.map((kpi: KpiDef, i: number) => (
            <CoreMetric
              key={kpi.id}
              label={kpi.label}
              value={fmtVal(kpi.value, kpi.unit) + (kpi.unit === '/100' ? ' /100' : '')}
              sub={kpi.description}
              varPct={kpi.variacion_pct ?? null}
              accent={CORE_ACCENTS[i % CORE_ACCENTS.length]}
              spark={kpi.sparkline}
              onClick={drillDown[kpi.id] && onNavigate ? () => onNavigate(drillDown[kpi.id]) : undefined}
            />
          ))}
        </div>
      </HudPanel>

      {/* ── Comparativo Año a Año ──────────────────────────────────────── */}
      <div>
        <div className="flex items-center gap-2 mb-2">
          <TrendingUp className="w-3.5 h-3.5" style={{ color: NEON.cyan }} />
          <h2 className="text-xs font-semibold uppercase tracking-[0.2em]" style={{ color: '#9fc4d8' }}>Comparativo Año a Año</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <YoYCard label="Ventas Netas" code="// yoy.compare()" accent={NEON.cyan}
                   value={yoy?.ventas?.actual ?? kpis.find((k: KpiDef) => k.id === 'ventas_netas')?.value ?? 0}
                   fmt={(v) => fmtCLP(v)} spark={trends.ventas ?? []}
                   varPct={yoy?.ventas?.variacion_pct ?? null} periodoLabel={periodoLabel} />
          <YoYCard label="EBITDA Margin" code="// margin.calc(ebitda)" accent={NEON.green}
                   value={yoy?.ebitda_margin?.actual ?? kpis.find((k: KpiDef) => k.id === 'ebitda_margin')?.value ?? 0}
                   fmt={(v) => `${v.toFixed(1)}%`} spark={trends.ebitda ?? []}
                   varPct={yoy?.ebitda_margin?.variacion_pct ?? null} periodoLabel={periodoLabel} />
          <YoYCard label="Resultado Neto" code="// net.result()" accent={NEON.purple}
                   value={yoy?.resultado_neto?.actual ?? 0}
                   fmt={(v) => fmtCLP(v)} spark={trends.resultado_neto ?? []}
                   varPct={yoy?.resultado_neto?.variacion_pct ?? null} periodoLabel={periodoLabel} />
        </div>
      </div>

      {/* ── Extended KPIs (collapsible) ─────────────────────────────────── */}
      {extKpis && <ExtendedKPIs ext={extKpis} />}

      {/* ── Row: Risk Center + Situación Financiera + Engine Status ─────── */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">

        {/* Risk Center con gauge radial */}
        <HudPanel title="Risk Center" icon={<Shield className="w-4 h-4" />} accent={NEON.amber}>
          <div className="p-4 flex flex-col items-center gap-2">
            <RadialGauge value={rc?.score?.valor ?? 100} max={100} label={rc?.score?.nivel ?? ''} size={190} />
            <div className="flex gap-2 flex-wrap justify-center -mt-2">
              {rc?.criticos > 0 && <span className="px-2 py-0.5 text-[10px] font-bold rounded-md" style={{ color: NEON.red, background: `${NEON.red}18` }}>{rc.criticos} CRÍTICOS</span>}
              {rc?.altos > 0 && <span className="px-2 py-0.5 text-[10px] font-bold rounded-md" style={{ color: NEON.amber, background: `${NEON.amber}18` }}>{rc.altos} ALTOS</span>}
              {rc?.medios > 0 && <span className="px-2 py-0.5 text-[10px] font-bold rounded-md" style={{ color: NEON.amber, background: `${NEON.amber}10` }}>{rc.medios} MEDIOS</span>}
            </div>
            <p className="text-[11px] text-center" style={{ color: '#7c97ad' }}>
              {!rc?.criticos && !rc?.altos ? 'Sin alertas críticas detectadas' : 'Requiere atención ejecutiva'}
            </p>
          </div>
          <div className="px-3 pb-3 space-y-1.5 max-h-44 overflow-y-auto">
            {(rc?.top_risks ?? []).slice(0, 4).map((r: any, i: number) => (
              <div key={i} className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-[11px]"
                   style={{ background: '#0a1f33', border: `1px solid ${NEON.amber}1f` }}>
                <span className="truncate" style={{ color: '#cfe3f0' }}>{r.titulo}</span>
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded uppercase flex-shrink-0"
                      style={{ color: NEON.amber, background: `${NEON.amber}14` }}>{r.nivel}</span>
              </div>
            ))}
          </div>
        </HudPanel>

        {/* Situación Financiera */}
        <HudPanel title="Situación Financiera" icon={<BarChart2 className="w-4 h-4" />} accent={NEON.purple}
                  right={<span className="text-[10px]" style={{ color: '#7c97ad' }}>Composición del balance</span>}>
          <div className="p-4">
            <SituacionFinanciera data={situacion} />
            {(situacion.activo_total > 0 || situacion.pasivo_pat_total > 0) && (
              <div className="flex gap-4 mt-3 pt-3" style={{ borderTop: `1px solid ${NEON.purple}1f` }}>
                <span className="text-[11px]" style={{ color: '#7c97ad' }}>Activo: <span className="font-semibold" style={{ color: NEON.cyan }}>{fmtCLP(situacion.activo_total)}</span></span>
                <span className="text-[11px]" style={{ color: '#7c97ad' }}>P+P: <span className="font-semibold" style={{ color: NEON.green }}>{fmtCLP(situacion.pasivo_pat_total)}</span></span>
              </div>
            )}
          </div>
        </HudPanel>

        {/* Front-end Engine Status */}
        <HudPanel title="Engine Status" icon={<Activity className="w-4 h-4" />} accent={NEON.cyan}
                  right={<span className="text-[10px] font-mono" style={{ color: `${NEON.cyan}88` }}>// react + fastapi</span>}>
          <div className="relative p-2">
            <span className="absolute top-2 left-3 text-[10px] font-mono z-10" style={{ color: `${NEON.cyan}aa` }}>data packets →</span>
            <span className="absolute top-2 right-3 text-[10px] font-mono z-10" style={{ color: `${NEON.purple}aa` }}>hook: useDataStream</span>
            <EngineGraph height={300} />
            <div className="flex items-center justify-between px-3 pb-1 -mt-1">
              <span className="text-[10px] font-mono" style={{ color: '#7c97ad' }}>// api: v2/executive-intelligence</span>
              <span className="flex items-center gap-1.5 text-[10px] font-semibold" style={{ color: NEON.green }}>
                <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: NEON.green, boxShadow: `0 0 6px ${NEON.green}` }} />
                Connected
              </span>
            </div>
          </div>
        </HudPanel>
      </div>

      {/* ── Row: Waterfall + Key Trends ────────────────────────────────── */}
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        <HudPanel title="Construcción del Resultado" icon={<DollarSign className="w-4 h-4" />} accent={NEON.cyan} className="xl:col-span-2">
          <div className="p-4">
            {wfValues.length > 0
              ? <WaterfallChart labels={wfLabels} values={wfValues} height={230} />
              : <div className="h-52 flex items-center justify-center text-xs" style={{ color: '#7c97ad' }}>Sin datos financieros</div>}
          </div>
        </HudPanel>
        <HudPanel title="Tendencias Clave — 12 meses" icon={<TrendingUp className="w-4 h-4" />} accent={NEON.green} className="xl:col-span-3">
          <div className="p-4" style={{ filter: 'drop-shadow(0 0 6px rgba(34,211,238,0.2))' }}>
            {trendSeries.length > 0
              ? <LineChart area series={trendSeries} height={230} />
              : <div className="h-52 flex items-center justify-center text-xs" style={{ color: '#7c97ad' }}>Sin datos de tendencia</div>}
          </div>
        </HudPanel>
      </div>

      {/* ── Aging CxC ──────────────────────────────────────────────────── */}
      {agingCxc?.total_cxc > 0 && <AgingCxCPanel aging={agingCxc} />}

      {/* ── Insights Automáticos ────────────────────────────────────────── */}
      <HudPanel title="Insights Automáticos" icon={<Zap className="w-4 h-4" />} accent={NEON.purple}
                right={<span className="text-[10px]" style={{ color: '#7c97ad' }}>Lectura ejecutiva inmediata</span>}>
        <div className="p-4">
          <CompactInsights insights={insights} />
        </div>
      </HudPanel>

    </div>
  )
}
