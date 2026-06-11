import { useEffect, useState } from 'react'
import { Loader2, AlertTriangle, Zap, TrendingUp } from 'lucide-react'
import { analyticsApi } from '../../services/analytics-api'
import { ForecastChart, LineChart } from '../../components/charts/PlotlyChart'

type Tab = 'ventas' | 'resultados' | 'flujo'

function fmtM(v: number) {
  if (!v) return '$0'
  if (Math.abs(v) >= 1e9) return `$${(v / 1e9).toFixed(1)}B`
  if (Math.abs(v) >= 1e6) return `$${(v / 1e6).toFixed(1)}M`
  return `$${(v / 1e3).toFixed(0)}K`
}

export function ForecastCenter() {
  const [tab, setTab] = useState<Tab>('ventas')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [cache, setCache] = useState<Record<string, any>>({})

  const setData = (key: string, val: any) => setCache(c => ({ ...c, [key]: val }))

  const load = async (t: Tab) => {
    setLoading(true); setError('')
    try {
      if (t === 'ventas' && !cache.ventas) setData('ventas', await analyticsApi.forecastVentas(6))
      if (t === 'resultados' && !cache.resultados) setData('resultados', await analyticsApi.forecastResultados(6))
      if (t === 'flujo' && !cache.flujo) setData('flujo', await analyticsApi.forecastFlujoCaja(6))
    } catch (e: any) {
      setError(e?.response?.data?.detail || 'Error al generar proyecciones.')
    }
    setLoading(false)
  }

  useEffect(() => { load(tab) }, [tab])

  const TABS = [
    { id: 'ventas' as Tab, label: 'Proyección Ventas' },
    { id: 'resultados' as Tab, label: 'P&L Proyectado' },
    { id: 'flujo' as Tab, label: 'Flujo de Caja' },
  ]

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex gap-1 bg-bg-card border border-bg-border rounded-xl p-1">
        {TABS.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`flex-1 px-3 py-2 rounded-lg text-xs font-medium transition-all ${
              tab === t.id ? 'bg-accent-purple/10 text-accent-purple border border-accent-purple/20' : 'text-text-muted hover:text-text-secondary'
            }`}>
            {t.label}
          </button>
        ))}
      </div>

      {loading && <div className="flex items-center justify-center h-48 gap-3"><Loader2 className="w-5 h-5 text-accent-purple animate-spin" /><span className="text-text-secondary text-sm">Generando proyecciones con regresión lineal...</span></div>}
      {error && <div className="flex flex-col items-center justify-center h-48 gap-3"><AlertTriangle className="w-6 h-6 text-amber-400" /><p className="text-text-secondary text-sm text-center">{error}</p></div>}

      {!loading && !error && tab === 'ventas' && (() => {
        const d = cache.ventas
        if (!d || d.error) return <div className="flex items-center justify-center h-48 text-text-muted text-sm">{d?.error || 'Sin datos suficientes (mínimo 3 meses)'}</div>
        const prox6 = d.proyeccion ?? []
        return (
          <div className="space-y-4">
            {/* Metadata */}
            <div className="grid grid-cols-4 gap-3">
              {[
                { label: 'Confianza', val: (d.confianza ?? '—').toUpperCase(), color: d.confianza === 'alta' ? 'text-accent-green' : d.confianza === 'media' ? 'text-amber-400' : 'text-red-400' },
                { label: 'Tendencia', val: (d.tendencia ?? '—').toUpperCase(), color: d.tendencia === 'creciente' ? 'text-accent-green' : 'text-red-400' },
                { label: 'R²', val: d.r_cuadrado?.toFixed(3) ?? '—', color: 'text-text-primary' },
                { label: 'Crecimiento Proyectado', val: `${d.crecimiento_proyectado_pct?.toFixed(1) ?? 0}%`, color: (d.crecimiento_proyectado_pct ?? 0) >= 0 ? 'text-accent-green' : 'text-red-400' },
              ].map((k, i) => (
                <div key={i} className="bg-bg-card border border-bg-border rounded-xl p-3">
                  <p className="text-text-muted text-[10px] uppercase tracking-wider mb-1">{k.label}</p>
                  <p className={`text-lg font-bold ${k.color}`}>{k.val}</p>
                </div>
              ))}
            </div>

            <div className="bg-bg-card border border-bg-border rounded-xl p-4">
              <h3 className="text-text-primary text-sm font-semibold mb-1">Proyección de Ventas — 6 Meses</h3>
              <p className="text-text-muted text-xs mb-3">Regresión lineal · 3 escenarios: Base, Optimista (+15%), Pesimista (−15%)</p>
              <ForecastChart
                historico={d.historico ?? []}
                proyeccion={prox6.map((p: any) => ({ periodo: p.periodo, base: p.base, optimista: p.optimista, pesimista: p.pesimista }))}
                height={300}
              />
            </div>

            {/* Scenario table */}
            <div className="bg-bg-card border border-bg-border rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-bg-border"><h3 className="text-text-primary text-sm font-semibold">Tabla de Escenarios</h3></div>
              <table className="w-full text-xs">
                <thead className="bg-bg-elevated">
                  <tr>
                    {['Período', 'Pesimista', 'Base', 'Optimista'].map(h => (
                      <th key={h} className="text-center text-text-muted font-medium px-4 py-2.5">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {prox6.map((p: any, i: number) => (
                    <tr key={i} className="border-b border-bg-border/30 hover:bg-bg-elevated/50">
                      <td className="px-4 py-2 text-center text-text-secondary font-mono">{p.periodo}</td>
                      <td className="px-4 py-2 text-center text-amber-400 font-mono">{fmtM(p.pesimista)}</td>
                      <td className="px-4 py-2 text-center text-text-primary font-mono font-bold">{fmtM(p.base)}</td>
                      <td className="px-4 py-2 text-center text-accent-green font-mono">{fmtM(p.optimista)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      })()}

      {!loading && !error && tab === 'resultados' && (() => {
        const d = cache.resultados
        if (!d || d.error) return <div className="flex items-center justify-center h-48 text-text-muted text-sm">{d?.error || 'Sin datos suficientes'}</div>
        const hist = d.historico ?? []
        const proj = d.proyeccion ?? []
        return (
          <div className="space-y-4">
            <div className="bg-bg-card border border-bg-border rounded-xl p-4">
              <h3 className="text-text-primary text-sm font-semibold mb-3">Ingresos y Margen — Histórico + Proyección</h3>
              <LineChart
                series={[
                  { name: 'Ingresos Histórico', x: hist.map((h: any) => h.periodo), y: hist.map((h: any) => h.ingresos_operacionales ?? 0) },
                  { name: 'Ingresos Base', x: proj.map((p: any) => p.periodo), y: proj.map((p: any) => p.ingresos?.base ?? 0), dash: 'dash' },
                  { name: 'Margen Bruto Base', x: proj.map((p: any) => p.periodo), y: proj.map((p: any) => p.margen_bruto?.base ?? 0), dash: 'dash', color: '#10b981' },
                ]}
                height={280}
              />
            </div>
            <div className="bg-bg-card border border-bg-border rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-bg-border"><h3 className="text-text-primary text-sm font-semibold">P&L Proyectado — Escenario Base</h3></div>
              <table className="w-full text-xs">
                <thead className="bg-bg-elevated">
                  <tr>
                    {['Período', 'Ingresos', 'Costo Ventas', 'Margen Bruto', 'Res. Operacional', 'EBITDA', '% Margen'].map(h => (
                      <th key={h} className="text-right text-text-muted font-medium px-3 py-2.5 first:text-center">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {proj.map((p: any, i: number) => (
                    <tr key={i} className="border-b border-bg-border/30 hover:bg-bg-elevated/50">
                      <td className="px-3 py-2 text-center text-accent-purple font-mono font-semibold">{p.periodo}</td>
                      <td className="px-3 py-2 text-right font-mono text-text-primary">{fmtM(p.ingresos?.base)}</td>
                      <td className="px-3 py-2 text-right font-mono text-text-secondary">{fmtM(p.costo_ventas?.base)}</td>
                      <td className="px-3 py-2 text-right font-mono text-accent-cyan font-bold">{fmtM(p.margen_bruto?.base)}</td>
                      <td className="px-3 py-2 text-right font-mono text-text-secondary">{fmtM(p.resultado_operacional?.base)}</td>
                      <td className="px-3 py-2 text-right font-mono text-accent-green font-bold">{fmtM(p.ebitda?.base)}</td>
                      <td className="px-3 py-2 text-right font-mono text-text-muted">{p.margen_bruto_pct?.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      })()}

      {!loading && !error && tab === 'flujo' && (() => {
        const d = cache.flujo
        if (!d || d.error) return <div className="flex items-center justify-center h-48 text-text-muted text-sm">{d?.error || 'Sin datos suficientes'}</div>
        const hist = d.historico ?? []
        const proj = d.proyeccion ?? []
        return (
          <div className="bg-bg-card border border-bg-border rounded-xl p-4">
            <h3 className="text-text-primary text-sm font-semibold mb-1">Proyección Flujo de Caja — 6 Meses</h3>
            <p className="text-text-muted text-xs mb-3">Basado en tendencia EBITDA · 3 escenarios</p>
            <ForecastChart
              historico={hist.map((h: any) => ({ periodo: h.periodo, real: h.ebitda ?? 0 }))}
              proyeccion={proj.map((p: any) => ({
                periodo: p.periodo,
                base: p.flujo_operacional_base ?? 0,
                optimista: p.flujo_operacional_optimista ?? 0,
                pesimista: p.flujo_operacional_pesimista ?? 0,
              }))}
              height={300}
            />
          </div>
        )
      })()}
    </div>
  )
}
