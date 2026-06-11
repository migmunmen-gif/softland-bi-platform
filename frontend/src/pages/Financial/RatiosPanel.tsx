/**
 * Ratios Financieros — CFO / FP&A Panel
 * Displays 20+ financial ratios across four dimensions with
 * semáforo (traffic-light) scoring and trend sparklines.
 */
import { useEffect, useState } from 'react'
import { Loader2, AlertTriangle, RefreshCw, Info } from 'lucide-react'
import { accountingApi } from '../../services/accounting-api'
import { LineChart } from '../../components/charts/PlotlyChart'

function fmtVal(v: number, unit: string) {
  if (unit === '$') {
    if (Math.abs(v) >= 1e9) return `$${(v / 1e9).toFixed(1)}B`
    if (Math.abs(v) >= 1e6) return `$${(v / 1e6).toFixed(1)}M`
    if (Math.abs(v) >= 1e3) return `$${(v / 1e3).toFixed(0)}K`
    return `$${v.toFixed(0)}`
  }
  if (unit === '%')    return `${v.toFixed(1)}%`
  if (unit === 'x')    return `${v.toFixed(2)}x`
  if (unit === 'días') return `${Math.round(v)} días`
  return `${v.toFixed(2)}`
}

const SEMAFORO_COLORS: Record<string, string> = {
  verde:    'text-accent-green  bg-accent-green/10  border-accent-green/20',
  amarillo: 'text-amber-400     bg-amber-400/10     border-amber-400/20',
  rojo:     'text-red-400       bg-red-400/10       border-red-400/20',
  gris:     'text-text-muted    bg-bg-elevated      border-bg-border',
}
const SEMAFORO_DOT: Record<string, string> = {
  verde:    'bg-accent-green',
  amarillo: 'bg-amber-400',
  rojo:     'bg-red-400',
  gris:     'bg-text-disabled',
}

// ── Ratio Card ────────────────────────────────────────────────────────────────
function RatioCard({ ratio }: { ratio: any }) {
  const [showDetail, setShowDetail] = useState(false)
  const sem = ratio.semaforo || 'gris'
  const cls = SEMAFORO_COLORS[sem] || SEMAFORO_COLORS.gris

  return (
    <div className={`border rounded-xl p-4 transition-all ${cls}`}>
      <div className="flex items-start justify-between mb-2">
        <div className="flex items-center gap-1.5">
          <div className={`w-2 h-2 rounded-full flex-shrink-0 ${SEMAFORO_DOT[sem]}`} />
          <span className="text-xs font-semibold text-text-secondary">{ratio.label}</span>
        </div>
        <button onClick={() => setShowDetail(d => !d)} className="opacity-40 hover:opacity-100">
          <Info className="w-3.5 h-3.5 text-text-muted" />
        </button>
      </div>

      <div className="flex items-baseline gap-2">
        <span className="text-2xl font-bold font-mono">{fmtVal(ratio.value, ratio.unit)}</span>
        {ratio.prev_value != null && (
          <span className="text-[10px] text-text-muted">vs {fmtVal(ratio.prev_value, ratio.unit)}</span>
        )}
      </div>

      {ratio.variacion_pct != null && (
        <span className={`text-[10px] font-semibold mt-1 inline-block px-1.5 py-0.5 rounded
          ${ratio.variacion_pct >= 0 ? 'bg-accent-green/10 text-accent-green' : 'bg-red-500/10 text-red-400'}`}>
          {ratio.variacion_pct > 0 ? '+' : ''}{ratio.variacion_pct?.toFixed(1)}%
        </span>
      )}

      {/* Reference thresholds */}
      {(ratio.reference_verde != null) && (
        <div className="mt-2 flex gap-3 text-[9px] text-text-disabled">
          <span>✓ ≥{ratio.reference_verde}{ratio.unit}</span>
          {ratio.reference_amarillo != null && <span>⚠ ≥{ratio.reference_amarillo}{ratio.unit}</span>}
        </div>
      )}

      {showDetail && (
        <div className="mt-2 pt-2 border-t border-current/20 space-y-0.5">
          {ratio.description && <p className="text-[10px] text-text-muted">{ratio.description}</p>}
          {ratio.formula && <p className="text-[10px] font-mono text-text-disabled">{ratio.formula}</p>}
        </div>
      )}
    </div>
  )
}

// ── Section ───────────────────────────────────────────────────────────────────
function RatioSection({ title, ratios, icon }: any) {
  if (!ratios?.length) return null
  return (
    <div>
      <h3 className="text-xs font-semibold text-text-disabled uppercase tracking-widest mb-3 flex items-center gap-2">
        <span>{icon}</span> {title}
      </h3>
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
        {ratios.map((r: any) => <RatioCard key={r.key} ratio={r} />)}
      </div>
    </div>
  )
}

// ── Main ──────────────────────────────────────────────────────────────────────
export function RatiosPanel() {
  const [data, setData]     = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError]   = useState('')

  const load = async () => {
    setLoading(true); setError('')
    try { setData(await accountingApi.ratios(13)) }
    catch (e: any) { setError(e?.response?.data?.detail || 'Error al calcular ratios.') }
    setLoading(false)
  }

  useEffect(() => { load() }, [])

  if (loading) return (
    <div className="flex items-center justify-center h-52 gap-3">
      <Loader2 className="w-5 h-5 text-accent-purple animate-spin" />
      <span className="text-text-secondary text-sm">Calculando ratios financieros...</span>
    </div>
  )
  if (error || data?.error) return (
    <div className="flex flex-col items-center justify-center h-52 gap-3">
      <AlertTriangle className="w-6 h-6 text-amber-400" />
      <p className="text-text-secondary text-sm">{error || data?.error}</p>
      <button onClick={load} className="text-accent-blue text-xs hover:underline">Reintentar</button>
    </div>
  )
  if (!data) return null

  const tend = data.tendencia_margenes || []

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Period chip */}
      <div className="flex items-center justify-between">
        <span className="text-[10px] bg-bg-card border border-bg-border rounded-full px-3 py-1 text-text-muted">
          Período: <strong className="text-text-primary">{data.periodo || '—'}</strong>
          <span className="ml-2">· Últimos 13 meses</span>
        </span>
        <button onClick={load} className="flex items-center gap-1.5 text-text-muted text-xs hover:text-text-secondary">
          <RefreshCw className="w-3.5 h-3.5" /> Actualizar
        </button>
      </div>

      {/* Ratio sections */}
      <RatioSection title="Liquidez"      ratios={data.liquidez}      icon="💧" />
      <RatioSection title="Endeudamiento" ratios={data.endeudamiento} icon="🏦" />
      <RatioSection title="Rentabilidad"  ratios={data.rentabilidad}  icon="📈" />
      <RatioSection title="Actividad / Eficiencia" ratios={data.actividad} icon="⚙️" />

      {/* Trend chart */}
      {tend.length > 0 && (
        <div className="bg-bg-card border border-bg-border rounded-xl p-4">
          <h3 className="text-sm font-semibold text-text-primary mb-1">Evolución de Márgenes</h3>
          <p className="text-xs text-text-muted mb-3">Margen Bruto · EBITDA · Margen Neto — últimos períodos</p>
          <LineChart
            series={[
              { name: 'Margen Bruto %',   x: tend.map((t: any) => t.periodo), y: tend.map((t: any) => t.margen_bruto_pct),  color: '#3b82f6' },
              { name: 'EBITDA %',         x: tend.map((t: any) => t.periodo), y: tend.map((t: any) => t.ebitda_margin),     color: '#10b981' },
              { name: 'Margen Neto %',    x: tend.map((t: any) => t.periodo), y: tend.map((t: any) => t.margen_neto_pct),   color: '#8b5cf6' },
            ]}
            height={240}
          />
        </div>
      )}

      {/* Balance summary */}
      {data.balance_resumen && (
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: 'Activo Total',  val: data.balance_resumen.activo_total,  color: 'text-accent-blue' },
            { label: 'Pasivo Total',  val: data.balance_resumen.pasivo_total,  color: 'text-accent-amber' },
            { label: 'Patrimonio',    val: data.balance_resumen.patrimonio,    color: 'text-accent-green' },
          ].map((k, i) => (
            <div key={i} className="bg-bg-card border border-bg-border rounded-xl p-3 text-center">
              <p className="text-[10px] text-text-muted mb-1">{k.label}</p>
              <p className={`text-lg font-bold font-mono ${k.color}`}>
                {k.val >= 1e9 ? `$${(k.val/1e9).toFixed(1)}B` : k.val >= 1e6 ? `$${(k.val/1e6).toFixed(1)}M` : `$${(k.val/1e3).toFixed(0)}K`}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
