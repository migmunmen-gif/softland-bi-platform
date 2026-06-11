/**
 * Flujo de Caja — Método Indirecto
 * Shows operating, investing, and financing activities.
 * Includes waterfall chart and monthly evolution.
 */
import { useEffect, useState } from 'react'
import { Loader2, AlertTriangle, RefreshCw, Info } from 'lucide-react'
import { accountingApi } from '../../services/accounting-api'
import { LineChart } from '../../components/charts/PlotlyChart'

function fmtM(v: number) {
  if (!v) return '$0'
  const s = v < 0 ? '-' : '+'
  const abs = Math.abs(v)
  if (abs >= 1e9) return `${s}$${(abs / 1e9).toFixed(1)}B`
  if (abs >= 1e6) return `${s}$${(abs / 1e6).toFixed(1)}M`
  if (abs >= 1e3) return `${s}$${(abs / 1e3).toFixed(0)}K`
  return `${s}$${abs.toFixed(0)}`
}
function fmtAbs(v: number) {
  const abs = Math.abs(v)
  if (abs >= 1e9) return `$${(abs / 1e9).toFixed(1)}B`
  if (abs >= 1e6) return `$${(abs / 1e6).toFixed(1)}M`
  if (abs >= 1e3) return `$${(abs / 1e3).toFixed(0)}K`
  return `$${abs.toFixed(0)}`
}

const TIPO_COLORS: Record<string, string> = {
  base:          'text-text-primary font-semibold',
  ajuste:        'text-accent-cyan',
  capital_trabajo:'text-text-secondary',
  inversion:     'text-accent-amber',
  financiamiento:'text-accent-purple',
}

// ── Activity Section ──────────────────────────────────────────────────────────
function ActivitySection({ title, data, color, icon }: any) {
  const [open, setOpen] = useState(true)
  const total = data?.total || 0
  const items = data?.items || []

  return (
    <div className="border border-bg-border rounded-xl overflow-hidden">
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between px-4 py-3 bg-bg-card hover:bg-bg-elevated transition-colors"
      >
        <div className="flex items-center gap-2">
          <span className="text-base">{icon}</span>
          <span className="text-sm font-semibold text-text-primary">{title}</span>
        </div>
        <span className={`text-base font-bold font-mono ${total >= 0 ? color : 'text-red-400'}`}>
          {fmtM(total)}
        </span>
      </button>
      {open && (
        <div className="divide-y divide-bg-border/30">
          {items.map((item: any, i: number) => (
            <div key={i} className="flex items-center justify-between px-6 py-2 hover:bg-bg-elevated/40">
              <span className={`text-xs ${TIPO_COLORS[item.tipo] || 'text-text-secondary'}`}>
                {item.concepto}
              </span>
              <span className={`text-xs font-mono font-semibold
                ${item.monto > 0 ? 'text-accent-green' : item.monto < 0 ? 'text-red-400' : 'text-text-muted'}`}>
                {item.monto !== 0 ? fmtM(item.monto) : '—'}
              </span>
            </div>
          ))}
          {/* Section total */}
          <div className="flex items-center justify-between px-6 py-2.5 bg-bg-elevated/50">
            <span className="text-xs font-bold text-text-primary">Subtotal {title}</span>
            <span className={`text-sm font-bold font-mono ${total >= 0 ? color : 'text-red-400'}`}>
              {fmtM(total)}
            </span>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Main ──────────────────────────────────────────────────────────────────────
export function FlujoCajaIndirecto() {
  const [data, setData]     = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError]   = useState('')

  const load = async () => {
    setLoading(true); setError('')
    try { setData(await accountingApi.cashflowIndirect(13)) }
    catch (e: any) { setError(e?.response?.data?.detail || 'Error al calcular flujo de caja.') }
    setLoading(false)
  }

  useEffect(() => { load() }, [])

  if (loading) return (
    <div className="flex items-center justify-center h-52 gap-3">
      <Loader2 className="w-5 h-5 text-accent-cyan animate-spin" />
      <span className="text-text-secondary text-sm">Construyendo flujo de caja indirecto...</span>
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

  const op  = data.actividades_operacion?.total    || 0
  const inv = data.actividades_inversion?.total    || 0
  const fin = data.actividades_financiamiento?.total || 0
  const var_caja = data.variacion_caja || 0
  const evol = data.evolucion_flujo || []
  const metodo = data.metodo || 'indirecto'

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Method badge */}
      <div className="flex items-center justify-between">
        <div className={`flex items-center gap-2 text-xs px-3 py-1.5 rounded-lg border
          ${metodo === 'indirecto'
            ? 'bg-accent-cyan/5 border-accent-cyan/20 text-accent-cyan'
            : 'bg-amber-500/5 border-amber-500/20 text-amber-400'}`}>
          <Info className="w-3.5 h-3.5" />
          {metodo === 'indirecto'
            ? `Método Indirecto · Período ${data.periodo_anterior} → ${data.periodo_actual}`
            : 'Estimado desde EBITDA — sincronice clasificación de cuentas para flujo real'}
        </div>
        <button onClick={load} className="flex items-center gap-1.5 text-text-muted text-xs hover:text-text-secondary">
          <RefreshCw className="w-3.5 h-3.5" /> Actualizar
        </button>
      </div>

      {/* Summary totals */}
      <div className="grid grid-cols-4 gap-3">
        {[
          { label: 'Flujo Operacional',      val: op,       color: 'text-accent-cyan' },
          { label: 'Flujo Inversión',         val: inv,      color: 'text-accent-amber' },
          { label: 'Flujo Financiamiento',    val: fin,      color: 'text-accent-purple' },
          { label: 'Variación Neta de Caja',  val: var_caja, color: var_caja >= 0 ? 'text-accent-green' : 'text-red-400' },
        ].map((k, i) => (
          <div key={i} className="bg-bg-card border border-bg-border rounded-xl p-4">
            <p className="text-[10px] text-text-muted uppercase tracking-widest mb-1">{k.label}</p>
            <p className={`text-lg font-bold font-mono ${k.color}`}>{fmtM(k.val)}</p>
          </div>
        ))}
      </div>

      {/* Three activity sections */}
      <ActivitySection
        title="Actividades de Operación"
        data={data.actividades_operacion}
        color="text-accent-cyan"
        icon="⚙️"
      />
      <ActivitySection
        title="Actividades de Inversión"
        data={data.actividades_inversion}
        color="text-accent-amber"
        icon="🏗️"
      />
      <ActivitySection
        title="Actividades de Financiamiento"
        data={data.actividades_financiamiento}
        color="text-accent-purple"
        icon="🏦"
      />

      {/* Net cash summary */}
      <div className={`flex items-center justify-between px-5 py-3.5 rounded-xl border
        ${var_caja >= 0 ? 'bg-accent-green/5 border-accent-green/20' : 'bg-red-500/5 border-red-500/20'}`}>
        <div>
          <p className="text-xs text-text-muted">Variación Neta de Caja</p>
          {data.caja_inicial !== undefined && (
            <p className="text-[10px] text-text-disabled mt-0.5">
              Caja inicial: {fmtAbs(data.caja_inicial)} → Caja final: {fmtAbs(data.caja_final)}
            </p>
          )}
        </div>
        <span className={`text-2xl font-bold font-mono ${var_caja >= 0 ? 'text-accent-green' : 'text-red-400'}`}>
          {fmtM(var_caja)}
        </span>
      </div>

      {/* Evolution chart */}
      {evol.length > 0 && (
        <div className="bg-bg-card border border-bg-border rounded-xl p-4">
          <h3 className="text-sm font-semibold text-text-primary mb-1">Evolución del Flujo Operacional</h3>
          <p className="text-xs text-text-muted mb-3">EBITDA vs Gastos Financieros — últimos períodos</p>
          <LineChart
            series={[
              { name: 'EBITDA',             x: evol.map((e: any) => e.periodo), y: evol.map((e: any) => e.ebitda || 0),           color: '#10b981' },
              { name: 'Gastos Financieros', x: evol.map((e: any) => e.periodo), y: evol.map((e: any) => e.gastos_financieros || 0), color: '#f59e0b' },
              { name: 'Flujo Estimado',     x: evol.map((e: any) => e.periodo), y: evol.map((e: any) => e.flujo_estimado || 0),   color: '#06b6d4' },
            ]}
            height={240}
          />
        </div>
      )}
    </div>
  )
}
