import { useEffect, useState } from 'react'
import { Loader2, AlertTriangle, RefreshCw, ShieldCheck } from 'lucide-react'
import { analyticsApi } from '../../services/analytics-api'
import { RiskBadge } from '../../components/shared/RiskBadge'

const SCORE_COLOR = (n: string) =>
  n === 'crítico' ? 'text-red-400' : n === 'alto' ? 'text-amber-400' : n === 'medio' ? 'text-accent-amber' : 'text-accent-green'

export function RiskCenter() {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<string>('todos')

  const load = async () => {
    setLoading(true); setError('')
    try { setData(await analyticsApi.risks()) }
    catch (e: any) { setError(e?.response?.data?.detail || 'Error al analizar riesgos.') }
    setLoading(false)
  }

  useEffect(() => { load() }, [])

  if (loading) return (
    <div className="flex items-center justify-center h-64 gap-3">
      <Loader2 className="w-5 h-5 text-accent-amber animate-spin" />
      <span className="text-text-secondary text-sm">Analizando riesgos en tiempo real...</span>
    </div>
  )

  if (error) return (
    <div className="flex flex-col items-center justify-center h-64 gap-3">
      <AlertTriangle className="w-6 h-6 text-amber-400" />
      <p className="text-text-secondary text-sm text-center">{error}</p>
      <button onClick={load} className="text-accent-blue text-sm hover:underline">Reintentar</button>
    </div>
  )

  const riesgos: any[] = data?.riesgos ?? []
  const score = data?.score_general ?? {}
  const filtered = filter === 'todos' ? riesgos : riesgos.filter((r: any) => r.nivel === filter)

  const categorias: Record<string, any[]> = {}
  filtered.forEach((r: any) => {
    if (!categorias[r.categoria]) categorias[r.categoria] = []
    categorias[r.categoria].push(r)
  })

  const CATEGORIA_LABELS: Record<string, string> = {
    liquidez: 'Liquidez',
    rentabilidad: 'Rentabilidad',
    costos: 'Costos',
    comercial: 'Concentración Comercial',
    inventario: 'Inventario',
    cambiario: 'Riesgo Cambiario',
  }

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Score panel */}
      <div className="grid grid-cols-5 gap-3">
        {[
          { label: 'Score de Riesgo', val: `${score.valor ?? 100}/100`, sub: score.nivel ?? 'bajo', color: SCORE_COLOR(score.nivel ?? 'bajo') },
          { label: 'Críticos', val: data?.criticos ?? 0, sub: 'Acción inmediata', color: 'text-red-400' },
          { label: 'Altos', val: data?.altos ?? 0, sub: 'Atención prioritaria', color: 'text-amber-400' },
          { label: 'Medios', val: data?.medios ?? 0, sub: 'Monitoreo activo', color: 'text-amber-300' },
          { label: 'Bajos', val: data?.bajos ?? 0, sub: 'Sin acción inmediata', color: 'text-accent-green' },
        ].map((k, i) => (
          <div key={i} className="bg-bg-card border border-bg-border rounded-xl p-4">
            <p className="text-text-muted text-xs uppercase tracking-wider mb-2">{k.label}</p>
            <p className={`text-2xl font-bold ${k.color}`}>{k.val}</p>
            <p className="text-text-muted text-[10px] mt-1">{k.sub}</p>
          </div>
        ))}
      </div>

      {/* Filter */}
      <div className="flex items-center gap-2">
        <span className="text-text-muted text-xs">Filtrar:</span>
        {['todos', 'crítico', 'alto', 'medio', 'bajo'].map(f => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
              filter === f ? 'bg-accent-blue/10 text-accent-blue-light border border-accent-blue/20' : 'bg-bg-card border border-bg-border text-text-muted hover:text-text-secondary'
            }`}
          >
            {f.charAt(0).toUpperCase() + f.slice(1)}
          </button>
        ))}
        <button onClick={load} className="ml-auto flex items-center gap-1.5 text-text-muted text-xs hover:text-text-secondary">
          <RefreshCw className="w-3.5 h-3.5" />
          Actualizar
        </button>
      </div>

      {/* Risks by category */}
      {Object.keys(categorias).length === 0 && (
        <div className="flex flex-col items-center justify-center h-48 gap-3">
          <ShieldCheck className="w-10 h-10 text-accent-green opacity-50" />
          <p className="text-text-secondary text-sm">No se detectaron riesgos con el filtro seleccionado.</p>
          <p className="text-text-muted text-xs">Conecte a Softland ERP con datos activos para análisis completo.</p>
        </div>
      )}

      {Object.entries(categorias).map(([cat, risks]) => (
        <div key={cat} className="space-y-2">
          <h3 className="text-text-secondary text-xs font-semibold uppercase tracking-widest flex items-center gap-2">
            <span className="flex-1 border-t border-bg-border" />
            {CATEGORIA_LABELS[cat] ?? cat}
            <span className="flex-1 border-t border-bg-border" />
          </h3>
          <div className="space-y-2">
            {risks.map((r: any, i: number) => (
              <RiskBadge key={i} risk={r} />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
