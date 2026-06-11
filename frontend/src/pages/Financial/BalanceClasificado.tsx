/**
 * Balance Clasificado Avanzado
 * Drill-down classified balance sheet using financial_account_mapping.
 * Groups accounts into: Caja/Bancos, Clientes, Inventarios, Activos Fijos…
 */
import { useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, Loader2, AlertTriangle, RefreshCw, TrendingUp, TrendingDown } from 'lucide-react'
import { accountingApi } from '../../services/accounting-api'

function fmtM(v: number) {
  if (!v) return '$0'
  const abs = Math.abs(v)
  const prefix = v < 0 ? '-' : ''
  if (abs >= 1e9) return `${prefix}$${(abs / 1e9).toFixed(1)}B`
  if (abs >= 1e6) return `${prefix}$${(abs / 1e6).toFixed(1)}M`
  if (abs >= 1e3) return `${prefix}$${(abs / 1e3).toFixed(0)}K`
  return `${prefix}$${abs.toFixed(0)}`
}
function pctBar(val: number, total: number) {
  return total > 0 ? Math.min(100, (val / total) * 100) : 0
}

// ── Expandable Group Component ──────────────────────────────────────────────
function GrupoRow({ grupo, total_section, color }: any) {
  const [open, setOpen] = useState(false)
  const pct = pctBar(grupo.total, total_section)

  return (
    <div className="border-b border-bg-border/30 last:border-0">
      {/* Group header */}
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-bg-elevated/60 transition-colors text-left group"
      >
        <span className="w-4 h-4 flex-shrink-0 text-text-muted">
          {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        </span>
        <span className="flex-1 text-xs text-text-secondary font-medium">{grupo.nombre}</span>
        {grupo.cat2 && (
          <span className="text-[10px] text-text-disabled bg-bg-elevated px-1.5 py-0.5 rounded">
            {grupo.cat2}
          </span>
        )}
        {/* Mini bar */}
        <div className="w-20 bg-bg-elevated rounded-full h-1.5 flex-shrink-0">
          <div className={`h-1.5 rounded-full ${color}`} style={{ width: `${pct}%` }} />
        </div>
        <span className="text-xs font-mono font-semibold text-text-primary w-24 text-right flex-shrink-0">
          {fmtM(grupo.total)}
        </span>
      </button>

      {/* Account detail rows */}
      {open && grupo.cuentas?.length > 0 && (
        <div className="bg-bg-elevated/30 border-t border-bg-border/20">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-[10px] text-text-disabled border-b border-bg-border/20">
                <th className="text-left px-8 py-1.5 font-medium">Código</th>
                <th className="text-left px-2 py-1.5 font-medium">Cuenta</th>
                <th className="text-right px-3 py-1.5 font-medium">Debe</th>
                <th className="text-right px-3 py-1.5 font-medium">Haber</th>
                <th className="text-right px-4 py-1.5 font-medium">Saldo</th>
              </tr>
            </thead>
            <tbody>
              {grupo.cuentas.map((c: any) => (
                <tr key={c.codigo} className="border-b border-bg-border/10 hover:bg-bg-elevated/50">
                  <td className="px-8 py-1.5 font-mono text-text-disabled">{c.codigo}</td>
                  <td className="px-2 py-1.5 text-text-secondary max-w-xs truncate">{c.nombre}</td>
                  <td className="px-3 py-1.5 text-right font-mono text-text-muted">{fmtM(c.debe)}</td>
                  <td className="px-3 py-1.5 text-right font-mono text-text-muted">{fmtM(c.haber)}</td>
                  <td className="px-4 py-1.5 text-right font-mono font-semibold text-text-primary">{fmtM(c.saldo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ── Section Component (Activo Corriente, Pasivo Corriente…) ─────────────────
function Section({ title, data, color, total_balance }: any) {
  const [open, setOpen] = useState(true)
  if (!data) return null
  return (
    <div className="border border-bg-border rounded-xl overflow-hidden mb-3">
      <button
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between px-4 py-3 bg-bg-card hover:bg-bg-elevated transition-colors"
      >
        <div className="flex items-center gap-2">
          {open ? <ChevronDown className="w-4 h-4 text-text-muted" /> : <ChevronRight className="w-4 h-4 text-text-muted" />}
          <span className="text-sm font-semibold text-text-primary">{title}</span>
          <span className="text-[10px] text-text-disabled ml-1">
            {data.grupos?.length || 0} grupos · {data.grupos?.reduce((s: number, g: any) => s + (g.cuentas?.length || 0), 0) || 0} cuentas
          </span>
        </div>
        <div className="flex items-center gap-3">
          <div className="w-24 bg-bg-elevated rounded-full h-1.5">
            <div className={`h-1.5 rounded-full ${color}`}
              style={{ width: `${pctBar(data.total, total_balance)}%` }} />
          </div>
          <span className={`text-base font-bold font-mono ${color.replace('bg-', 'text-')}`}>
            {fmtM(data.total)}
          </span>
        </div>
      </button>
      {open && (
        <div>
          {data.grupos?.map((g: any) => (
            <GrupoRow key={g.nombre} grupo={g} total_section={data.total} color={color} />
          ))}
          {(!data.grupos || data.grupos.length === 0) && (
            <div className="px-8 py-4 text-text-muted text-xs">Sin cuentas clasificadas en esta sección.</div>
          )}
        </div>
      )}
    </div>
  )
}

// ── Main Component ───────────────────────────────────────────────────────────
export function BalanceClasificado() {
  const [data, setData]       = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError]     = useState('')

  const load = async () => {
    setLoading(true); setError('')
    try {
      const d = await accountingApi.balanceClasificado()
      setData(d)
    } catch (e: any) {
      setError(e?.response?.data?.detail || 'Error al cargar Balance Clasificado.')
    }
    setLoading(false)
  }

  useEffect(() => { load() }, [])

  if (loading) return (
    <div className="flex items-center justify-center h-52 gap-3">
      <Loader2 className="w-5 h-5 text-accent-blue animate-spin" />
      <span className="text-text-secondary text-sm">Clasificando cuentas contables...</span>
    </div>
  )

  if (error) return (
    <div className="flex flex-col items-center justify-center h-52 gap-3">
      <AlertTriangle className="w-6 h-6 text-amber-400" />
      <p className="text-text-secondary text-sm text-center max-w-md">{error}</p>
      <button onClick={load} className="text-accent-blue text-xs hover:underline">Reintentar</button>
    </div>
  )

  if (!data || data.error) return (
    <div className="flex flex-col items-center justify-center h-52 gap-3">
      <AlertTriangle className="w-6 h-6 text-amber-400" />
      <p className="text-text-secondary text-sm">{data?.error || 'Sin datos'}</p>
    </div>
  )

  const at = data.totales?.activo_total   || 0
  const pt = data.totales?.pasivo_total   || 0
  const pp = data.totales?.pasivo_patrimonio || 0
  const ecuOk = data.totales?.ecuacion_ok

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Header totals */}
      <div className="grid grid-cols-4 gap-3">
        {[
          { label: 'Activo Total',      val: at, color: 'text-accent-blue' },
          { label: 'Pasivo Total',      val: pt, color: 'text-accent-amber' },
          { label: 'Patrimonio',        val: data.totales?.patrimonio || 0, color: 'text-accent-green' },
          { label: 'Período',           val: data.periodo, color: 'text-text-primary', raw: true },
        ].map((k, i) => (
          <div key={i} className="bg-bg-card border border-bg-border rounded-xl p-4">
            <p className="text-text-muted text-[10px] uppercase tracking-widest mb-1">{k.label}</p>
            <p className={`text-xl font-bold font-mono ${k.color}`}>
              {k.raw ? k.val : fmtM(k.val as number)}
            </p>
          </div>
        ))}
      </div>

      {/* Ecuación contable check */}
      <div className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium border
        ${ecuOk ? 'bg-accent-green/5 border-accent-green/20 text-accent-green' : 'bg-amber-500/5 border-amber-500/20 text-amber-400'}`}>
        {ecuOk
          ? '✓  Ecuación contable cuadra: Activo = Pasivo + Patrimonio'
          : `⚠  Diferencia detectada: ${fmtM(data.totales?.diferencia || 0)} — Puede requerir ajuste de clasificación`}
      </div>

      {/* Two columns: Activo | Pasivo + Patrimonio */}
      <div className="grid grid-cols-2 gap-4">
        {/* ACTIVO */}
        <div>
          <h3 className="text-xs font-semibold text-text-disabled uppercase tracking-widest mb-2 flex items-center gap-2">
            <span className="w-2 h-2 bg-accent-blue rounded-full" /> ACTIVO
          </h3>
          <Section title="Activo Corriente"    data={data.activo?.corriente}    color="bg-accent-blue"  total_balance={at} />
          <Section title="Activo No Corriente" data={data.activo?.no_corriente} color="bg-blue-400"     total_balance={at} />
          <div className="flex justify-between px-4 py-2.5 bg-accent-blue/10 rounded-lg border border-accent-blue/20">
            <span className="text-xs font-bold text-accent-blue">TOTAL ACTIVO</span>
            <span className="text-sm font-bold font-mono text-accent-blue">{fmtM(at)}</span>
          </div>
        </div>

        {/* PASIVO + PATRIMONIO */}
        <div>
          <h3 className="text-xs font-semibold text-text-disabled uppercase tracking-widest mb-2 flex items-center gap-2">
            <span className="w-2 h-2 bg-accent-amber rounded-full" /> PASIVO & PATRIMONIO
          </h3>
          <Section title="Pasivo Corriente"    data={data.pasivo?.corriente}    color="bg-accent-amber" total_balance={pp} />
          <Section title="Pasivo No Corriente" data={data.pasivo?.no_corriente} color="bg-amber-600"    total_balance={pp} />
          <Section title="Patrimonio"
            data={{ total: data.patrimonio?.total || 0, grupos: data.patrimonio?.grupos || [] }}
            color="bg-accent-green" total_balance={pp} />
          <div className="flex justify-between px-4 py-2.5 bg-accent-amber/10 rounded-lg border border-accent-amber/20">
            <span className="text-xs font-bold text-accent-amber">TOTAL PASIVO + PATRIMONIO</span>
            <span className="text-sm font-bold font-mono text-accent-amber">{fmtM(pp)}</span>
          </div>
        </div>
      </div>

      {/* Comparativo */}
      {data.comparativo?.periodo_anterior && (
        <div className="bg-bg-card border border-bg-border rounded-xl p-4">
          <h3 className="text-xs font-semibold text-text-secondary mb-3">
            Variación vs período anterior ({data.comparativo.periodo_anterior})
          </h3>
          <div className="grid grid-cols-3 gap-3">
            {[
              { label: 'Activo',     val: data.comparativo.activo_var,     pct: data.comparativo.activo_var_pct },
              { label: 'Pasivo',     val: data.comparativo.pasivo_var,     pct: null },
              { label: 'Patrimonio', val: data.comparativo.patrimonio_var, pct: null },
            ].map((k, i) => (
              <div key={i} className="text-center">
                <p className="text-[10px] text-text-muted mb-1">{k.label}</p>
                <p className={`text-sm font-bold font-mono ${(k.val || 0) >= 0 ? 'text-accent-green' : 'text-red-400'}`}>
                  {(k.val || 0) >= 0 ? '+' : ''}{fmtM(k.val || 0)}
                </p>
                {k.pct != null && (
                  <p className="text-[10px] text-text-muted">{k.pct > 0 ? '+' : ''}{k.pct?.toFixed(1)}%</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex justify-end">
        <button onClick={load} className="flex items-center gap-1.5 text-text-muted text-xs hover:text-text-secondary">
          <RefreshCw className="w-3.5 h-3.5" /> Actualizar
        </button>
      </div>
    </div>
  )
}
