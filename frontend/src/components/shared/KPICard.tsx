import clsx from 'clsx'
import { TrendingUp, TrendingDown, Minus, Loader2 } from 'lucide-react'

interface KPI {
  label: string
  value: number
  prev_value?: number | null
  variacion_pct?: number | null
  unit: string
  trend?: 'up' | 'down' | 'stable'
  performance?: 'good' | 'bad' | 'neutral'
  description?: string
}

function fmt(value: number, unit: string): string {
  if (unit === '%') return `${value.toFixed(1)}%`
  if (unit === 'x') return `${value.toFixed(2)}x`
  if (unit === '#') return value.toLocaleString('es-CL')
  if (unit === 'días') return `${Math.round(value)} días`
  // CLP currency
  if (Math.abs(value) >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(1)}B`
  if (Math.abs(value) >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`
  if (Math.abs(value) >= 1_000) return `$${(value / 1_000).toFixed(0)}K`
  return `$${value.toLocaleString('es-CL')}`
}

interface Props {
  kpi: KPI
  loading?: boolean
  colorOverride?: string
}

export function KPICard({ kpi, loading, colorOverride }: Props) {
  const good = kpi.performance === 'good'
  const bad = kpi.performance === 'bad'
  const varPct = kpi.variacion_pct

  const trendColor = good ? 'text-accent-green' : bad ? 'text-red-400' : 'text-text-muted'
  const cardBorder = good
    ? 'border-accent-green/10'
    : bad
    ? 'border-red-500/10'
    : 'border-bg-border'

  if (loading) {
    return (
      <div className="bg-bg-card border border-bg-border rounded-xl p-4 animate-pulse">
        <div className="h-3 bg-bg-elevated rounded w-24 mb-3" />
        <div className="h-7 bg-bg-elevated rounded w-32 mb-2" />
        <div className="h-3 bg-bg-elevated rounded w-16" />
      </div>
    )
  }

  return (
    <div className={clsx('bg-bg-card border rounded-xl p-4 hover:border-accent-blue/20 transition-all', cardBorder)}>
      <div className="flex items-start justify-between mb-1">
        <p className="text-text-muted text-xs font-medium uppercase tracking-wider leading-none">
          {kpi.label}
        </p>
        {kpi.trend && (
          <span className={clsx('flex-shrink-0', trendColor)}>
            {kpi.trend === 'up' ? <TrendingUp className="w-3.5 h-3.5" /> :
             kpi.trend === 'down' ? <TrendingDown className="w-3.5 h-3.5" /> :
             <Minus className="w-3.5 h-3.5" />}
          </span>
        )}
      </div>

      <p className={clsx(
        'text-2xl font-bold mt-2 leading-none',
        colorOverride ?? (good ? 'text-accent-green' : bad ? 'text-red-400' : 'text-text-primary')
      )}>
        {fmt(kpi.value, kpi.unit)}
      </p>

      <div className="mt-2 flex items-center gap-1.5">
        {varPct != null && (
          <span className={clsx(
            'text-xs font-semibold px-1.5 py-0.5 rounded-md',
            good ? 'bg-accent-green/10 text-accent-green' : bad ? 'bg-red-500/10 text-red-400' : 'bg-bg-elevated text-text-muted'
          )}>
            {varPct > 0 ? '+' : ''}{varPct.toFixed(1)}%
          </span>
        )}
        {kpi.description && (
          <span className="text-text-muted text-[10px] truncate">{kpi.description}</span>
        )}
      </div>
    </div>
  )
}
