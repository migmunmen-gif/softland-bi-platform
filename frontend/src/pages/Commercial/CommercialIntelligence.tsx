import { useEffect, useState } from 'react'
import { Loader2, AlertTriangle, TrendingUp, TrendingDown, Minus, Users, Package, ShoppingCart, Database, Info, Filter, X, Store, DollarSign, Percent, BarChart2, Tag, ChevronDown, MapPin } from 'lucide-react'
import { analyticsApi } from '../../services/analytics-api'
import { LineChart, BarChart, DonutChart, ParetoChart, ComboChart, GeoChart } from '../../components/charts/PlotlyChart'
import { fmtM, fmtCLP, fmtPct, fmtVar, varBadgeClass, varTextClass } from '../../utils/formatters'

const MES_NOMBRE: Record<number, string> = {
  1: 'Enero', 2: 'Febrero', 3: 'Marzo', 4: 'Abril', 5: 'Mayo', 6: 'Junio',
  7: 'Julio', 8: 'Agosto', 9: 'Septiembre', 10: 'Octubre', 11: 'Noviembre', 12: 'Diciembre',
}

// Color helper for margin %
const margenColorClass = (pct: number) =>
  pct >= 40 ? 'text-emerald-400' :
  pct >= 20 ? 'text-accent-cyan' :
  pct >= 10 ? 'text-amber-400'   : 'text-red-400'

// ─── Types ────────────────────────────────────────────────────────────────────
type Tab = 'resumen' | 'ventas' | 'clientes' | 'productos' | 'margenes' | 'pareto' | 'vendedores' | 'canal' | 'compras' | 'proveedores'

// ─── Overview KPI Card ────────────────────────────────────────────────────────
function OvKPI({ label, value, sub, varPct, higherIsBetter = true }: {
  label: string; value: string; sub?: string; varPct?: number | null; higherIsBetter?: boolean
}) {
  return (
    <div className="bg-bg-card border border-bg-border rounded-xl p-4">
      <p className="text-text-muted text-[10px] uppercase tracking-widest mb-1">{label}</p>
      <p className="text-text-primary text-xl font-bold">{value}</p>
      {sub && <p className="text-text-muted text-[10px] mt-0.5">{sub}</p>}
      {varPct != null && (
        <span className={`inline-block mt-1 text-[10px] font-bold px-1.5 py-0.5 rounded-md ${varBadgeClass(varPct, higherIsBetter)}`}>
          {fmtVar(varPct)} vs mes ant.
        </span>
      )}
    </div>
  )
}

// ─── Resumen Overview ─────────────────────────────────────────────────────────
function ResumenTab({ data }: { data: any }) {
  if (!data || data.error) return (
    <div className="flex items-center justify-center h-48 text-text-muted text-sm">
      {data?.error || 'Sin datos comerciales'}
    </div>
  )

  const tend = data.tendencia ?? []

  return (
    <div className="space-y-4">
      {/* KPI grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-3">
        <OvKPI label="Ventas Netas"       value={fmtCLP(data.ventas_netas)}       varPct={data.var_ventas_pct} />
        <OvKPI label="Clientes Activos"   value={`${data.n_clientes_activos ?? 0}`} varPct={data.var_clientes_pct} sub={`${data.n_clientes_nuevos ?? 0} nuevos · ${data.n_clientes_perdidos ?? 0} perdidos`} />
        <OvKPI label="Ticket Promedio"    value={fmtCLP(data.ticket_promedio)}    />
        <OvKPI label="Conc. Top 3"        value={`${data.concentracion_top3 ?? 0}%`} higherIsBetter={false} sub="% ventas top 3 clientes" />
        <OvKPI label="Top Cliente"        value={`${data.top_cliente_pct ?? 0}%`} sub={data.top_cliente_nombre?.slice(0, 22)} />
        <OvKPI label="YoY Ventas"         value={data.yoy_ventas_pct != null ? `${data.yoy_ventas_pct > 0 ? '+' : ''}${data.yoy_ventas_pct}%` : '—'} sub="vs mismo mes año anterior" />
      </div>

      {/* Trend chart */}
      {tend.length > 0 && (
        <div className="bg-bg-card border border-bg-border rounded-xl p-4">
          <h3 className="text-text-primary text-sm font-semibold mb-3">Evolución Ventas 12 Meses</h3>
          <LineChart
            series={[
              { name: 'Ventas Netas', x: tend.map((t: any) => t.periodo), y: tend.map((t: any) => t.ventas_netas ?? 0) },
              { name: 'N° Clientes',  x: tend.map((t: any) => t.periodo), y: tend.map((t: any) => t.n_clientes ?? 0), color: '#8b5cf6' },
            ]}
            height={240}
          />
        </div>
      )}

      {/* Concentration warning */}
      {(data.concentracion_top3 ?? 0) >= 70 && (
        <div className="flex items-center gap-2 p-3 rounded-xl border border-amber-500/25 bg-amber-500/5 text-xs text-amber-400">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          <span>
            <strong>Concentración de clientes elevada:</strong> el {data.concentracion_top3}% de las ventas proviene de 3 clientes.
            Riesgo de dependencia comercial.
          </span>
        </div>
      )}
    </div>
  )
}

// ─── Aging CxC mini bar ───────────────────────────────────────────────────────
function AgingBar({ data }: { data: any }) {
  const buckets: any[] = data?.buckets ?? []
  const total = data?.total_cxc ?? 0
  if (!total) return null
  return (
    <div className="bg-bg-card border border-bg-border rounded-xl p-4">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-text-primary text-sm font-semibold">Aging Cuentas por Cobrar</h3>
        <span className={`text-xs font-bold px-2 py-0.5 rounded-md ${(data.pct_vencido ?? 0) > 30 ? 'bg-red-500/10 text-red-400' : 'bg-emerald-500/10 text-emerald-400'}`}>
          {data.pct_vencido ?? 0}% vencido
        </span>
      </div>
      <div className="flex h-4 rounded-lg overflow-hidden gap-px mb-2">
        {buckets.filter((b: any) => b.valor > 0).map((b: any, i: number) => (
          <div key={i} className="group relative"
               style={{ width: `${b.pct}%`, backgroundColor: b.color }}
               title={`${b.tramo}: ${fmtCLP(b.valor)} (${b.pct}%)`} />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {buckets.map((b: any, i: number) => (
          <div key={i} className="flex items-center gap-1.5 text-[10px]">
            <div className="w-2 h-2 rounded-sm" style={{ backgroundColor: b.color }} />
            <span className="text-text-muted">{b.tramo}</span>
            <span className="text-text-secondary font-semibold">{fmtCLP(b.valor)}</span>
            <span className="text-text-muted">({b.pct}%)</span>
          </div>
        ))}
      </div>
      <div className="mt-2 pt-2 border-t border-bg-border flex gap-4 text-xs">
        <span className="text-text-muted">Total CxC: <span className="text-text-primary font-semibold">{fmtCLP(total)}</span></span>
        <span className="text-text-muted">Vencido: <span className="text-red-400 font-semibold">{fmtCLP(data.total_vencido ?? 0)}</span></span>
      </div>
    </div>
  )
}

// ─── SparkArea: sparkline con área degradada y punto final ───────────────────
function SparkArea({ data, color = '#3b82f6', height = 40 }: { data: number[]; color?: string; height?: number }) {
  if (!data || data.length < 2) return <div style={{ height }} />
  const W = 100, H = height
  const mn = Math.min(...data), mx = Math.max(...data), rng = mx - mn || 1
  const xs = data.map((_, i) => (i / (data.length - 1)) * W)
  const ys = data.map(v => H - ((v - mn) / rng) * (H - 6) - 3)
  const line = xs.map((x, i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${ys[i].toFixed(1)}`).join(' ')
  const area = `${line} L${W},${H} L0,${H} Z`
  const uid = `sp-${color.replace(/[^a-z0-9]/gi, '')}`
  const lx = xs[xs.length - 1], ly = ys[ys.length - 1]
  return (
    <svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ overflow: 'visible' }}>
      <defs>
        <linearGradient id={uid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.35" />
          <stop offset="100%" stopColor={color} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${uid})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={lx} cy={ly} r="2.5" fill={color} style={{ filter: `drop-shadow(0 0 3px ${color})` }} />
    </svg>
  )
}

// ─── DashKPICard: tarjeta ejecutiva estilo imagen con sparkline de área ───────
function DashKPICard({ label, value, varTxt, varSign, sub, spark, color, icon }: {
  label: string; value: string; varTxt?: string | null; varSign?: 'up' | 'down' | null
  sub?: string; spark?: number[]; color: string; icon: React.ReactNode
}) {
  const vc = varSign == null ? '#94a3b8' : varSign === 'up' ? '#10b981' : '#ef4444'
  return (
    <div className="rounded-xl flex flex-col justify-between overflow-hidden relative"
         style={{ background: 'linear-gradient(135deg, #0f172a 60%, #1e293b)', border: `1px solid ${color}22`, minHeight: 140 }}>
      <div className="px-4 pt-4 pb-2 flex-1">
        <div className="flex items-start justify-between mb-1">
          <p className="text-[11px] font-bold tracking-widest uppercase" style={{ color }}>{label}</p>
          <div className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0"
               style={{ background: color + '18', border: `1px solid ${color}40` }}>
            <span style={{ color, display: 'flex' }}>{icon}</span>
          </div>
        </div>
        <p className="text-white text-[1.6rem] font-bold leading-none mt-1">{value}</p>
        <div className="flex items-center gap-2 mt-1.5">
          {varTxt && varSign && (
            <span className="text-xs font-bold" style={{ color: vc }}>
              {varSign === 'up' ? '↑' : '↓'} {varTxt}
            </span>
          )}
          {sub && <span className="text-[10px]" style={{ color: '#94a3b8' }}>{sub}</span>}
        </div>
      </div>
      {spark && spark.length > 1 && (
        <div className="px-0 pb-0 mt-1">
          <SparkArea data={spark} color={color} height={44} />
        </div>
      )}
    </div>
  )
}

// ─── Ventas Tab — Dashboard Ejecutivo visual (cross-filter por cliente) ───────
function VentasTab() {
  const [anio,        setAnio]        = useState<number | ''>('')
  const [mes,         setMes]         = useState<number | ''>('')
  const [cliente,     setCliente]     = useState<{ norm: string; nombre: string } | null>(null)
  const [granularidad, setGran]       = useState<'mensual' | 'diario'>('mensual')
  const [data,        setData]        = useState<any>(null)
  const [loading,     setLoading]     = useState(false)
  const [error,       setError]       = useState('')
  const [showAllProd, setShowAllProd] = useState(false)
  const [showAllTick, setShowAllTick] = useState(false)

  useEffect(() => {
    let alive = true
    setLoading(true); setError('')
    analyticsApi.ventasDashboard({
      anio: anio || undefined, mes: mes || undefined,
      cliente: cliente?.norm || undefined, granularidad,
    })
      .then(d => { if (alive) { setData(d); setLoading(false) } })
      .catch(e => { if (alive) { setError(e?.response?.data?.detail || 'Error al cargar el dashboard.'); setLoading(false) } })
    return () => { alive = false }
  }, [anio, mes, cliente, granularidad])

  if (loading && !data) return (
    <div className="flex items-center justify-center h-64 gap-3">
      <Loader2 className="w-5 h-5 animate-spin" style={{ color: '#06b6d4' }} />
      <span className="text-sm" style={{ color: '#94a3b8' }}>Construyendo dashboard desde Softland ERP...</span>
    </div>
  )
  if (error) return (
    <div className="flex flex-col items-center justify-center h-48 gap-3">
      <AlertTriangle className="w-6 h-6 text-amber-400" />
      <p className="text-sm text-center max-w-md" style={{ color: '#94a3b8' }}>{error}</p>
    </div>
  )
  if (!data || data.error) return (
    <div className="flex items-center justify-center h-48 text-sm" style={{ color: '#94a3b8' }}>{data?.error || 'Sin datos'}</div>
  )

  const periodos: any[] = data.periodos_disponibles ?? []
  const anios = Array.from(new Set(periodos.map(p => p.anio))).sort((a: number, b: number) => b - a)
  const mesesDeAnio = anio
    ? Array.from(new Set(periodos.filter(p => p.anio === anio).map(p => p.mes))).sort((a: number, b: number) => a - b)
    : Array.from({ length: 12 }, (_, i) => i + 1)

  const c   = data.cards ?? {}
  const ev  = data.evolucion ?? []
  const tc  = data.top_clientes ?? []
  const tend = data.tendencia_mensual ?? []
  const tp  = data.top_productos ?? []
  const reg = data.ventas_region ?? []
  const tkp = data.ticket_por_producto ?? []

  // ── X-label formatter: "202401" → "Ene 24", "2024-01-15" → "15 Ene" ──────
  const MESES_ABR = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic']
  const fmtX = (x: string) => {
    const s = String(x)
    if (/^\d{6}$/.test(s)) {
      const m = parseInt(s.slice(4)) - 1
      return `${MESES_ABR[m] ?? s.slice(4)} ${s.slice(2, 4)}`
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      const [, mm, dd] = s.split('-')
      return `${parseInt(dd)} ${MESES_ABR[parseInt(mm) - 1] ?? mm}`
    }
    return s
  }

  // Pre-formatted labels for charts
  const evX    = ev.map((e: any)   => fmtX(String(e.x)))
  const tendX  = tend.map((t: any) => fmtX(String(t.periodo)))

  const selectCliente = (row: any) =>
    setCliente(prev => prev?.norm === row.cliente ? null : { norm: row.cliente, nombre: row.nombre })

  // ── Select styles ──
  const selCls = "rounded-lg px-3 py-1.5 text-xs outline-none text-white"
    + " bg-[#0f172a] border border-[#1e293b] focus:border-[#06b6d4]/50"

  const prodList = showAllProd ? tp : tp.slice(0, 7)
  const tickList = showAllTick ? tkp : tkp.slice(0, 7)

  // ── Panel header helper ──
  function PanelHeader({ title, sub, accent, action }: { title: string; sub?: string; accent?: string; action?: React.ReactNode }) {
    return (
      <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid #1e293b' }}>
        <div>
          <h3 className="text-[13px] font-bold tracking-wide" style={{ color: accent ?? '#e2e8f0' }}>{title}</h3>
          {sub && <p className="text-[10px] mt-0.5" style={{ color: '#94a3b8' }}>{sub}</p>}
        </div>
        {action}
      </div>
    )
  }

  return (
    <div className="space-y-4">

      {/* ── Barra de filtros ─────────────────────────────────────────────── */}
      <div className="flex items-center justify-between gap-3 flex-wrap py-1">
        <div className="flex items-center gap-2 flex-wrap">
          <Filter className="w-3.5 h-3.5" style={{ color: '#94a3b8' }} />
          <select value={anio} onChange={e => { setAnio(e.target.value ? Number(e.target.value) : ''); setMes('') }} className={selCls}>
            <option value="">Todos los años</option>
            {anios.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
          <select value={mes} onChange={e => setMes(e.target.value ? Number(e.target.value) : '')} disabled={!anio} className={selCls + ' disabled:opacity-40'}>
            <option value="">Todos los meses</option>
            {mesesDeAnio.map(m => <option key={m} value={m}>{MES_NOMBRE[m]}</option>)}
          </select>
          {(anio || mes) && (
            <button onClick={() => { setAnio(''); setMes('') }}
              className="flex items-center gap-1 text-xs px-2 py-1.5 rounded-lg hover:bg-[#1e293b]" style={{ color: '#94a3b8' }}>
              <X className="w-3 h-3" /> Limpiar
            </button>
          )}
          <span className="text-xs font-semibold ml-1" style={{ color: '#cbd5e1' }}>{data.periodo_label}</span>
        </div>
        <div className="flex items-center gap-2">
          {cliente && (
            <button onClick={() => setCliente(null)}
              className="flex items-center gap-1.5 text-xs font-semibold rounded-lg px-3 py-1.5"
              style={{ color: '#06b6d4', background: '#06b6d415', border: '1px solid #06b6d430' }}>
              <Store className="w-3.5 h-3.5" /> {cliente.nombre.slice(0, 28)} <X className="w-3 h-3" />
            </button>
          )}
          {loading && <Loader2 className="w-4 h-4 animate-spin" style={{ color: '#06b6d4' }} />}
        </div>
      </div>

      {/* ── 4 KPI cards GLOBALES ─────────────────────────────────────────── */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <DashKPICard
          label="Ventas Netas" color="#06b6d4"
          icon={<DollarSign className="w-4 h-4" />}
          value={fmtCLP(c.ventas?.valor ?? 0)}
          varTxt={c.ventas?.var_pct != null ? `${Math.abs(c.ventas.var_pct)}%` : null}
          varSign={c.ventas?.var_pct == null ? null : c.ventas.var_pct >= 0 ? 'up' : 'down'}
          sub="vs período anterior"
          spark={c.ventas?.sparkline}
        />
        <DashKPICard
          label="Margen Neto" color="#a855f7"
          icon={<Percent className="w-4 h-4" />}
          value={`${c.margen_pct?.valor ?? 0}%`}
          varTxt={c.margen_pct?.var_pp != null ? `${Math.abs(c.margen_pct.var_pp)} pp` : null}
          varSign={c.margen_pct?.var_pp == null ? null : c.margen_pct.var_pp >= 0 ? 'up' : 'down'}
          sub="vs período anterior"
          spark={c.margen_pct?.sparkline}
        />
        <DashKPICard
          label="EBITDA" color="#10b981"
          icon={<BarChart2 className="w-4 h-4" />}
          value={c.ebitda?.disponible ? fmtCLP(c.ebitda?.valor ?? 0) : '—'}
          varTxt={c.ebitda?.var_pct != null ? `${Math.abs(c.ebitda.var_pct)}%` : null}
          varSign={c.ebitda?.var_pct == null ? null : c.ebitda.var_pct >= 0 ? 'up' : 'down'}
          sub="vs período anterior"
          spark={c.ebitda?.sparkline}
        />
        <DashKPICard
          label="Ticket Promedio" color="#c084fc"
          icon={<Tag className="w-4 h-4" />}
          value={fmtCLP(c.ticket?.valor ?? 0)}
          varTxt={c.ticket?.var_pct != null ? `${Math.abs(c.ticket.var_pct)}%` : null}
          varSign={c.ticket?.var_pct == null ? null : c.ticket.var_pct >= 0 ? 'up' : 'down'}
          sub="vs período anterior"
          spark={c.ticket?.sparkline}
        />
      </div>

      {/* ── Fila 2: Evolución (ancha) | Top Clientes | Tendencia ─────────── */}
      <div className="grid grid-cols-1 xl:grid-cols-7 gap-4">

        {/* Evolución de Ventas */}
        <div className="xl:col-span-3 rounded-xl overflow-hidden" style={{ background: '#0f172a', border: '1px solid #1e293b' }}>
          <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid #1e293b' }}>
            <h3 className="text-[13px] font-bold tracking-wide" style={{ color: '#06b6d4' }}>
              EVOLUCIÓN DE VENTAS
              {cliente && <span className="text-[10px] font-normal ml-2" style={{ color: '#94a3b8' }}>· {cliente.nombre.slice(0, 20)}</span>}
            </h3>
            <div className="relative">
              <select value={granularidad} onChange={e => setGran(e.target.value as any)}
                className="appearance-none pl-2 pr-7 py-1 text-[11px] rounded-lg cursor-pointer"
                style={{ background: '#1e293b', border: '1px solid #3d5070', color: '#e2e8f0' }}>
                <option value="mensual">Mensual</option>
                <option value="diario">Diario</option>
              </select>
              <ChevronDown className="w-3 h-3 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: '#94a3b8' }} />
            </div>
          </div>
          <div className="p-3">
            <div className="flex items-center gap-4 mb-2 px-1">
              <div className="flex items-center gap-1.5 text-[10px]" style={{ color: '#94a3b8' }}>
                <span className="inline-block w-4 h-0.5 rounded" style={{ background: '#3b82f6' }} /> Ventas Netas
              </div>
              <div className="flex items-center gap-1.5 text-[10px]" style={{ color: '#94a3b8' }}>
                <span className="inline-block w-4 h-0.5 rounded" style={{ background: '#ec4899' }} /> Margen Neto %
              </div>
            </div>
            {ev.length > 0
              ? <ComboChart x={evX} bars={ev.map((e: any) => e.ventas)} line={ev.map((e: any) => e.margen_pct)} height={240} />
              : <div className="h-56 flex items-center justify-center text-xs" style={{ color: '#7c8fa5' }}>Sin datos en el período</div>}
          </div>
        </div>

        {/* Top Clientes */}
        <div className="xl:col-span-2 rounded-xl overflow-hidden flex flex-col" style={{ background: '#0f172a', border: '1px solid #1e293b' }}>
          <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid #1e293b' }}>
            <h3 className="text-[13px] font-bold tracking-wide" style={{ color: '#e2e8f0' }}>TOP CLIENTES</h3>
            <span className="text-[10px]" style={{ color: '#06b6d4' }}>clic → filtrar</span>
          </div>
          <div className="overflow-y-auto flex-1" style={{ maxHeight: 310 }}>
            <table className="w-full text-xs">
              <thead className="sticky top-0" style={{ background: '#0f172a', borderBottom: '1px solid #1e293b' }}>
                <tr>
                  <th className="text-left px-3 py-2 font-medium text-[10px] uppercase" style={{ color: '#94a3b8' }}>Cliente</th>
                  <th className="text-right px-3 py-2 font-medium text-[10px] uppercase" style={{ color: '#94a3b8' }}>Ventas</th>
                  <th className="text-right px-3 py-2 font-medium text-[10px] uppercase" style={{ color: '#94a3b8' }}>% Total</th>
                  <th className="text-right px-3 py-2 font-medium text-[10px] uppercase" style={{ color: '#94a3b8' }}>Var</th>
                </tr>
              </thead>
              <tbody>
                {tc.map((r: any, i: number) => {
                  const sel = cliente?.norm === r.cliente
                  return (
                    <tr key={i} onClick={() => selectCliente(r)} className="cursor-pointer transition-all"
                        style={{ borderBottom: '1px solid #1e293b', background: sel ? '#06b6d410' : undefined }}>
                      <td className="px-3 py-2.5">
                        <div className="font-medium truncate max-w-28" style={{ color: sel ? '#06b6d4' : '#cbd5e1' }}>{r.nombre}</div>
                        {r.n_sucursales > 1 && <div className="text-[9px]" style={{ color: '#7c8fa5' }}>{r.n_sucursales} sucursales</div>}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold" style={{ color: '#10b981' }}>{fmtM(r.ventas)}</td>
                      <td className="px-3 py-2.5 text-right" style={{ color: '#94a3b8' }}>{r.participacion_pct}%</td>
                      <td className={`px-3 py-2.5 text-right font-bold`}
                          style={{ color: r.var_pct == null ? '#475569' : r.var_pct >= 0 ? '#10b981' : '#ef4444' }}>
                        {r.var_pct == null ? '—' : `${r.var_pct >= 0 ? '↑' : '↓'} ${Math.abs(r.var_pct)}%`}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Tendencia Mensual */}
        <div className="xl:col-span-2 rounded-xl overflow-hidden" style={{ background: '#0f172a', border: '1px solid #1e293b' }}>
          <PanelHeader
            title="TENDENCIA MENSUAL (12 MESES)"
            accent="#e2e8f0"
            sub={cliente ? cliente.nombre.slice(0, 24) : 'Global'}
          />
          <div className="p-3">
            {tend.length > 1
              ? <LineChart
                  series={[{ name: 'Ventas', x: tendX, y: tend.map((t: any) => t.ventas), color: '#3b82f6' }]}
                  area height={260}
                />
              : <div className="h-60 flex items-center justify-center text-xs" style={{ color: '#7c8fa5' }}>Sin tendencia</div>}
          </div>
        </div>
      </div>

      {/* ── Fila 3: Top Productos | Mapa Sucursales | Ticket por Producto ─── */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">

        {/* Top Productos */}
        <div className="rounded-xl overflow-hidden flex flex-col" style={{ background: '#0f172a', border: '1px solid #1e293b' }}>
          <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid #1e293b' }}>
            <h3 className="text-[13px] font-bold tracking-wide" style={{ color: '#e2e8f0' }}>
              TOP PRODUCTOS
              {cliente && <span className="text-[10px] font-normal ml-2" style={{ color: '#94a3b8' }}>· {cliente.nombre.slice(0, 18)}</span>}
            </h3>
            <button onClick={() => setShowAllProd(v => !v)} className="text-[10px] font-semibold" style={{ color: '#06b6d4' }}>
              {showAllProd ? 'Ver menos' : 'Ver todos'}
            </button>
          </div>
          <div className="overflow-y-auto flex-1">
            <table className="w-full text-xs">
              <thead className="sticky top-0" style={{ background: '#0f172a', borderBottom: '1px solid #1e293b' }}>
                <tr>
                  <th className="text-left px-3 py-2 font-medium text-[10px] uppercase" style={{ color: '#94a3b8' }}>Producto</th>
                  <th className="text-right px-3 py-2 font-medium text-[10px] uppercase" style={{ color: '#94a3b8' }}>Ventas</th>
                  <th className="text-right px-3 py-2 font-medium text-[10px] uppercase" style={{ color: '#94a3b8' }}>Cant.</th>
                  <th className="text-left px-3 py-2 font-medium text-[10px] uppercase w-24" style={{ color: '#94a3b8' }}>Margen</th>
                </tr>
              </thead>
              <tbody>
                {prodList.map((p: any, i: number) => {
                  const mc = p.margen_pct >= 40 ? '#10b981' : p.margen_pct >= 20 ? '#06b6d4' : p.margen_pct >= 10 ? '#f59e0b' : '#ef4444'
                  return (
                    <tr key={i} className="transition-colors hover:bg-[#1e293b]/50" style={{ borderBottom: '1px solid #1e293b' }}>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <Package className="w-3 h-3 flex-shrink-0" style={{ color: '#7c8fa5' }} />
                          <span className="truncate max-w-28" style={{ color: '#cbd5e1' }}>{p.producto}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold" style={{ color: '#10b981' }}>{fmtM(p.ventas)}</td>
                      <td className="px-3 py-2.5 text-right font-mono" style={{ color: '#94a3b8' }}>{p.cantidad?.toLocaleString('es-CL')}</td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <div className="flex-1 rounded-full h-1.5 overflow-hidden" style={{ background: '#1e293b' }}>
                            <div className="h-1.5 rounded-full transition-all" style={{ width: `${Math.min(Math.max(p.margen_pct, 0), 100)}%`, background: mc }} />
                          </div>
                          <span className="font-mono text-[10px] w-10 text-right" style={{ color: mc }}>{p.margen_pct?.toFixed(1)}%</span>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Ventas por Sucursal / Mapa */}
        {(() => {
          const MAP_COLORS = ['#06b6d4','#8b5cf6','#ec4899','#f59e0b','#10b981','#f43f5e','#14b8a6','#3b82f6']
          return (
            <div className="rounded-xl overflow-hidden flex flex-col" style={{ background: '#020c1b', border: '1px solid #0f2035', height: 360 }}>
              {/* Header */}
              <div className="flex-shrink-0 flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid #0f2035' }}>
                <h3 className="text-[13px] font-bold tracking-wide" style={{ color: '#e2e8f0' }}>
                  VENTAS POR SUCURSAL
                  {cliente && <span className="text-[10px] font-normal ml-2" style={{ color: '#7c8fa5' }}>· {cliente.nombre.slice(0, 18)}</span>}
                </h3>
              </div>

              {reg.length > 0 ? (
                <div className="flex flex-1 min-h-0 overflow-hidden">

                  {/* ── Mapa (izquierda) ── */}
                  <div className="flex flex-col min-w-0" style={{ width: '55%' }}>
                    <div className="flex-1 min-h-0">
                      <GeoChart
                        points={reg.map((r: any, i: number) => ({
                          lat: r.lat, lon: r.lon, value: r.ventas,
                          label: r.nombre, sub: `${r.n_sucursales} suc.`,
                          color: MAP_COLORS[i % MAP_COLORS.length],
                        }))}
                        height={288}
                      />
                    </div>
                    {/* Color bar */}
                    <div className="flex-shrink-0 flex items-center gap-2 px-3 py-2">
                      <span className="text-[9px]" style={{ color: '#7c8fa5' }}>Ventas Netas</span>
                      <div className="flex-1 h-1 rounded-full" style={{ background: 'linear-gradient(to right,#06b6d4,#8b5cf6,#ec4899)' }} />
                      <span className="text-[9px]" style={{ color: '#7c8fa5' }}>Bajo</span>
                      <span className="text-[9px]" style={{ color: '#94a3b8' }}>Alto</span>
                    </div>
                  </div>

                  {/* ── Tabla sucursales (derecha) ── */}
                  <div className="flex flex-col flex-shrink-0 overflow-hidden" style={{ width: '45%', borderLeft: '1px solid #0f2035' }}>
                    {/* Header columnas */}
                    <div className="flex-shrink-0 flex items-center px-3 py-2 text-[9px] uppercase font-semibold" style={{ color: '#7c8fa5', borderBottom: '1px solid #0f2035' }}>
                      <span className="flex-1">Sucursal</span>
                      <span className="w-14 text-right">Ventas</span>
                      <span className="w-8 text-right">%</span>
                    </div>
                    {/* Filas */}
                    <div className="flex-1 overflow-y-auto">
                      {reg.map((r: any, i: number) => (
                        <div key={i} className="flex items-center gap-2 px-3 py-2" style={{ borderBottom: i < reg.length - 1 ? '1px solid #0a1a2e' : undefined }}>
                          <span className="w-2 h-2 rounded-full flex-shrink-0"
                            style={{ background: MAP_COLORS[i % MAP_COLORS.length], boxShadow: `0 0 5px ${MAP_COLORS[i % MAP_COLORS.length]}` }} />
                          <span className="flex-1 text-[10px] truncate" style={{ color: '#cbd5e1' }}>{r.nombre}</span>
                          <span className="w-14 text-right text-[10px] font-mono font-semibold" style={{ color: '#10b981' }}>{fmtM(r.ventas)}</span>
                          <span className="w-8 text-right text-[10px]" style={{ color: '#94a3b8' }}>{r.participacion_pct}%</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center gap-3 px-4 text-center">
                  <MapPin className="w-8 h-8" style={{ color: '#0f2035' }} />
                  <p className="text-xs" style={{ color: '#7c8fa5' }}>Sin datos de región<br/>Configura Región en CWTAUXI</p>
                </div>
              )}
            </div>
          )
        })()}

        {/* Ticket Promedio por Producto */}
        <div className="rounded-xl overflow-hidden flex flex-col" style={{ background: '#0f172a', border: '1px solid #1e293b' }}>
          <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid #1e293b' }}>
            <h3 className="text-[13px] font-bold tracking-wide" style={{ color: '#e2e8f0' }}>
              TICKET PROMEDIO POR PRODUCTO
              {cliente && <span className="text-[10px] font-normal ml-2" style={{ color: '#94a3b8' }}>· {cliente.nombre.slice(0, 14)}</span>}
            </h3>
            <button onClick={() => setShowAllTick(v => !v)} className="text-[10px] font-semibold" style={{ color: '#06b6d4' }}>
              {showAllTick ? 'Ver menos' : 'Ver todos'}
            </button>
          </div>
          <div className="overflow-y-auto flex-1">
            <table className="w-full text-xs">
              <thead className="sticky top-0" style={{ background: '#0f172a', borderBottom: '1px solid #1e293b' }}>
                <tr>
                  <th className="text-left px-3 py-2 font-medium text-[10px] uppercase" style={{ color: '#94a3b8' }}>Producto</th>
                  <th className="text-right px-3 py-2 font-medium text-[10px] uppercase" style={{ color: '#94a3b8' }}>Ticket Prom.</th>
                  <th className="text-right px-3 py-2 font-medium text-[10px] uppercase w-24" style={{ color: '#94a3b8' }}>Variación vs ant.</th>
                  <th className="text-right px-3 py-2 font-medium text-[10px] uppercase" style={{ color: '#94a3b8' }}>Var %</th>
                </tr>
              </thead>
              <tbody>
                {tickList.map((p: any, i: number) => {
                  const up = p.var_pct == null ? null : p.var_pct >= 0
                  const vc = p.var_pct == null ? '#475569' : up ? '#10b981' : '#ef4444'
                  return (
                    <tr key={i} className="transition-colors hover:bg-[#1e293b]/50" style={{ borderBottom: '1px solid #1e293b' }}>
                      <td className="px-3 py-2.5 truncate max-w-32" style={{ color: '#cbd5e1' }}>{p.producto}</td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold" style={{ color: '#e2e8f0' }}>{fmtM(p.ticket)}</td>
                      <td className="px-3 py-2.5 text-right font-mono" style={{ color: vc }}>
                        {p.var_abs == null ? '—' : `${p.var_abs >= 0 ? '+' : ''}${fmtM(p.var_abs)}`}
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold" style={{ color: vc }}>
                        {p.var_pct == null ? '—' : `${up ? '↑' : '↓'} ${Math.abs(p.var_pct)}%`}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* ── Footer fuente ────────────────────────────────────────────────── */}
      <div className="flex items-center gap-1.5 text-[10px]" style={{ color: '#7c8fa5' }}>
        <Database className="w-3 h-3" />
        <span>Las 4 tarjetas superiores son globales. Los demás paneles se filtran al cliente seleccionado · Fuente: NW_DETNV · IW_GMOVI · CWTAUXI · CWMOVIM (Softland ERP — solo lectura)</span>
      </div>
    </div>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────
export function CommercialIntelligence() {
  const [tab, setTab] = useState<Tab>('resumen')
  const [loading, setLoading] = useState(false)
  const [error,   setError]   = useState('')
  const [cache,   setCache]   = useState<Record<string, any>>({})

  const getData = (key: string) => cache[key]
  const setData = (key: string, val: any) => setCache(c => ({ ...c, [key]: val }))

  const load = async (t: Tab) => {
    if (t === 'ventas') return   // VentasTab self-manages its own loading
    setLoading(true); setError('')
    try {
      if (t === 'resumen'     && !cache.resumen)     setData('resumen',     await analyticsApi.commercialOverview())
      if (t === 'clientes'    && !cache.clientes)    setData('clientes',    await analyticsApi.topClientes(3, 10))
      if (t === 'productos'   && !cache.productos)   setData('productos',   await analyticsApi.topProductos(3, 15))
      if (t === 'margenes'   && !cache.margenes)    setData('margenes',    await analyticsApi.margenProductos(3))
      if (t === 'pareto'      && !cache.pareto_cl)  {
        const [pc, pp, aging] = await Promise.all([
          analyticsApi.paretoClientes(3),
          analyticsApi.paretoProductos(3),
          analyticsApi.agingCxc(),
        ])
        setData('pareto_cl', pc)
        setData('pareto_prod', pp)
        setData('aging', aging)
      }
      if (t === 'vendedores'  && !cache.vendedores)  setData('vendedores',  await analyticsApi.porVendedor(3, 15))
      if (t === 'canal'       && !cache.canal)       setData('canal',       await analyticsApi.porCanal(3))
      if (t === 'compras'     && !cache.compras)     setData('compras',     await analyticsApi.comprasEvolucion(13))
      if (t === 'proveedores' && !cache.proveedores) setData('proveedores', await analyticsApi.topProveedores(3, 10))
    } catch (e: any) {
      setError(e?.response?.data?.detail || 'Error al cargar datos comerciales.')
    }
    setLoading(false)
  }

  useEffect(() => { load(tab) }, [tab])

  const TABS: { id: Tab; label: string; icon?: any }[] = [
    { id: 'resumen',     label: 'Resumen' },
    { id: 'ventas',      label: 'Ventas' },
    { id: 'clientes',    label: 'Clientes' },
    { id: 'productos',   label: 'Productos' },
    { id: 'margenes',    label: '📦 Márgenes Reales' },
    { id: 'pareto',      label: 'Pareto + Aging' },
    { id: 'vendedores',  label: 'Vendedores' },
    { id: 'canal',       label: 'Canal' },
    { id: 'compras',     label: 'Compras' },
    { id: 'proveedores', label: 'Proveedores' },
  ]

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Tab bar */}
      <div className="flex gap-1 bg-bg-card border border-bg-border rounded-xl p-1 overflow-x-auto flex-wrap md:flex-nowrap">
        {TABS.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`flex-shrink-0 px-3 py-2 rounded-lg text-xs font-medium transition-all ${
              tab === t.id
                ? 'bg-accent-green/10 text-accent-green border border-accent-green/20'
                : 'text-text-muted hover:text-text-secondary'
            }`}>
            {t.label}
          </button>
        ))}
      </div>

      {loading && (
        <div className="flex items-center justify-center h-48 gap-3">
          <Loader2 className="w-5 h-5 text-accent-green animate-spin" />
          <span className="text-text-secondary text-sm">Consultando Softland ERP...</span>
        </div>
      )}
      {error && (
        <div className="flex flex-col items-center justify-center h-48 gap-3">
          <AlertTriangle className="w-6 h-6 text-amber-400" />
          <p className="text-text-secondary text-sm text-center max-w-md">{error}</p>
        </div>
      )}

      {/* ── RESUMEN ─────────────────────────────────────────────────────── */}
      {!loading && !error && tab === 'resumen' && (
        <ResumenTab data={getData('resumen')} />
      )}

      {/* ── VENTAS ──────────────────────────────────────────────────────── */}
      {tab === 'ventas' && <VentasTab />}

      {/* ── CLIENTES ────────────────────────────────────────────────────── */}
      {!loading && !error && tab === 'clientes' && (() => {
        const d        = getData('clientes')
        const clientes = d?.clientes ?? []
        if (!clientes.length) return (
          <div className="flex items-center justify-center h-48 text-text-muted text-sm">Sin datos de clientes</div>
        )
        return (
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-bg-card border border-bg-border rounded-xl p-4">
              <h3 className="text-text-primary text-sm font-semibold mb-3">Participación por Cliente</h3>
              <DonutChart
                labels={clientes.map((c: any) => c.nom_cliente?.slice(0, 20) ?? c.cod_cliente)}
                values={clientes.map((c: any) => c.ventas_netas ?? 0)}
                height={280}
              />
            </div>
            <div className="bg-bg-card border border-bg-border rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-bg-border">
                <h3 className="text-text-primary text-sm font-semibold">Ranking de Clientes</h3>
              </div>
              <div className="overflow-y-auto max-h-72">
                <table className="w-full text-xs">
                  <thead className="bg-bg-elevated sticky top-0">
                    <tr>
                      <th className="text-left text-text-muted font-medium px-3 py-2">#</th>
                      <th className="text-left text-text-muted font-medium px-3 py-2">Cliente</th>
                      <th className="text-right text-text-muted font-medium px-3 py-2">Ventas</th>
                      <th className="text-right text-text-muted font-medium px-3 py-2">Part.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {clientes.map((c: any, i: number) => (
                      <tr key={i} className="border-b border-bg-border/30 hover:bg-bg-elevated/50">
                        <td className="px-3 py-2 text-text-muted">{i + 1}</td>
                        <td className="px-3 py-2 text-text-primary truncate max-w-32">{c.nom_cliente ?? c.cod_cliente}</td>
                        <td className="px-3 py-2 text-right text-accent-green font-mono">{fmtM(c.ventas_netas)}</td>
                        <td className="px-3 py-2 text-right text-text-secondary">{c.participacion_pct?.toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )
      })()}

      {/* ── PRODUCTOS ───────────────────────────────────────────────────── */}
      {!loading && !error && tab === 'productos' && (() => {
        const d        = getData('productos')
        const productos = d?.productos ?? []
        if (!productos.length) return (
          <div className="flex items-center justify-center h-48 text-text-muted text-sm">Sin datos de productos (requiere NW_DETNV)</div>
        )
        return (
          <div className="space-y-4">
            <div className="bg-bg-card border border-bg-border rounded-xl p-4">
              <h3 className="text-text-primary text-sm font-semibold mb-3">Top Productos por Ventas</h3>
              <BarChart
                categories={productos.map((p: any) => (p.nom_producto ?? p.cod_producto)?.slice(0, 20))}
                series={[
                  { name: 'Monto Ventas', values: productos.map((p: any) => p.monto_linea ?? 0) },
                  { name: 'Margen',       values: productos.map((p: any) => p.margen_total ?? 0), color: '#10b981' },
                ]}
                horizontal
                height={Math.max(250, productos.length * 28)}
              />
            </div>
          </div>
        )
      })()}

      {/* ── MÁRGENES REALES ─────────────────────────────────────────────── */}
      {!loading && !error && tab === 'margenes' && (() => {
        const d = getData('margenes')
        if (!d) return (
          <div className="flex items-center justify-center h-48 text-text-muted text-sm">
            <Loader2 className="w-4 h-4 animate-spin mr-2" />Cargando márgenes...
          </div>
        )
        if (d.error) return (
          <div className="flex flex-col items-center justify-center h-48 gap-2 text-text-muted text-sm">
            <AlertTriangle className="w-6 h-6 text-amber-400" />
            <span>{d.error}</span>
          </div>
        )

        const res      = d.resumen ?? {}
        const prods    = d.por_producto ?? []
        const tend     = d.tendencia ?? []
        const grupos   = d.por_grupo ?? []

        // Color helper for margin %
        const margenColor = (pct: number) =>
          pct >= 40 ? 'text-emerald-400' :
          pct >= 20 ? 'text-accent-cyan' :
          pct >= 10 ? 'text-amber-400'   : 'text-red-400'

        return (
          <div className="space-y-4">

            {/* Source + warning */}
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <div className="flex items-center gap-1.5 text-[10px] text-text-disabled">
                <Database className="w-3 h-3" />
                <span>Fuente: <span className="font-mono text-text-muted">NW_DETNV · NW_NVENTA · IW_GMOVI · IW_TPROD</span> — Softland ERP</span>
              </div>
              {res.advertencia && (
                <div className="flex items-center gap-1.5 text-[10px] text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-lg px-2 py-1 max-w-lg">
                  <Info className="w-3 h-3 flex-shrink-0" />
                  <span>{res.advertencia}</span>
                </div>
              )}
            </div>

            {/* Summary KPIs */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {[
                { label: 'Ventas Netas',   val: fmtM(res.ventas_totales ?? 0),  sub: `Últimos ${res.meses ?? 3} meses` },
                { label: 'Costo Total',    val: fmtM(res.costo_total ?? 0),     sub: 'IW_GMOVI' },
                { label: 'Margen Bruto',   val: fmtM(res.margen_total ?? 0),    sub: 'Ventas − Costo' },
                { label: '% Margen Prom.', val: `${res.margen_pct ?? 0}%`,      sub: 'Ponderado por venta' },
              ].map((k, i) => (
                <div key={i} className="bg-bg-card border border-bg-border rounded-xl p-4">
                  <p className="text-text-muted text-[10px] uppercase tracking-widest mb-1">{k.label}</p>
                  <p className={`text-xl font-bold ${i === 2 ? 'text-emerald-400' : i === 3 ? margenColor(res.margen_pct ?? 0) : 'text-text-primary'}`}>
                    {k.val}
                  </p>
                  <p className="text-text-muted text-[10px] mt-0.5">{k.sub}</p>
                </div>
              ))}
            </div>

            {/* Trend: Ventas / Costo / Margen */}
            {tend.length > 1 && (
              <div className="bg-bg-card border border-bg-border rounded-xl p-4">
                <h3 className="text-text-primary text-sm font-semibold mb-3">Evolución Ventas · Costo · Margen</h3>
                <LineChart
                  series={[
                    { name: 'Ventas',  x: tend.map((t: any) => t.periodo), y: tend.map((t: any) => t.ventas ?? 0), color: '#3b82f6' },
                    { name: 'Costo',   x: tend.map((t: any) => t.periodo), y: tend.map((t: any) => t.costo ?? 0),  color: '#ef4444' },
                    { name: 'Margen',  x: tend.map((t: any) => t.periodo), y: tend.map((t: any) => t.margen ?? 0), color: '#10b981' },
                  ]}
                  height={240}
                />
              </div>
            )}

            {/* Products table + Group chart */}
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">

              {/* Margin by group */}
              {grupos.length > 0 && (
                <div className="bg-bg-card border border-bg-border rounded-xl p-4">
                  <h3 className="text-text-primary text-sm font-semibold mb-3">% Margen por Grupo</h3>
                  <BarChart
                    categories={grupos.map((g: any) => g.grupo || '—')}
                    series={[{ name: '% Margen', values: grupos.map((g: any) => g.margen_pct ?? 0), color: '#10b981' }]}
                    horizontal
                    height={Math.max(200, grupos.length * 36)}
                  />
                </div>
              )}

              {/* Products table */}
              <div className={`bg-bg-card border border-bg-border rounded-xl overflow-hidden ${grupos.length > 0 ? 'xl:col-span-2' : ''}`}>
                <div className="px-4 py-3 border-b border-bg-border flex items-center justify-between">
                  <h3 className="text-text-primary text-sm font-semibold">Ranking de Productos — Margen Real</h3>
                  <span className="text-[10px] text-text-muted">{prods.length} productos</span>
                </div>
                <div className="overflow-y-auto max-h-96">
                  <table className="w-full text-xs">
                    <thead className="bg-bg-elevated sticky top-0">
                      <tr>
                        <th className="text-left   text-text-muted font-medium px-3 py-2.5">#</th>
                        <th className="text-left   text-text-muted font-medium px-3 py-2.5">Producto</th>
                        <th className="text-right  text-text-muted font-medium px-3 py-2.5">Ventas</th>
                        <th className="text-right  text-text-muted font-medium px-3 py-2.5">Costo</th>
                        <th className="text-right  text-text-muted font-medium px-3 py-2.5">Margen</th>
                        <th className="text-right  text-text-muted font-medium px-3 py-2.5">% M</th>
                        <th className="text-right  text-text-muted font-medium px-3 py-2.5">Part.</th>
                      </tr>
                    </thead>
                    <tbody>
                      {prods.map((p: any, i: number) => (
                        <tr key={i} className="border-b border-bg-border/30 hover:bg-bg-elevated/50">
                          <td className="px-3 py-2 text-text-muted">{i + 1}</td>
                          <td className="px-3 py-2">
                            <div className="text-text-primary truncate max-w-44">{p.nom_producto ?? p.cod_producto}</div>
                            {p.grupo && <div className="text-text-disabled text-[9px]">{p.grupo}</div>}
                          </td>
                          <td className="px-3 py-2 text-right text-accent-blue   font-mono">{fmtM(p.ventas)}</td>
                          <td className="px-3 py-2 text-right text-red-400       font-mono">{fmtM(p.costo)}</td>
                          <td className="px-3 py-2 text-right text-emerald-400   font-mono font-bold">{fmtM(p.margen)}</td>
                          <td className={`px-3 py-2 text-right font-bold font-mono ${margenColor(p.margen_pct ?? 0)}`}>
                            {(p.margen_pct ?? 0).toFixed(1)}%
                          </td>
                          <td className="px-3 py-2 text-right text-text-muted">{p.participacion_pct?.toFixed(1)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

            </div>
          </div>
        )
      })()}

      {/* ── PARETO + AGING ──────────────────────────────────────────────── */}
      {!loading && !error && tab === 'pareto' && (() => {
        const pc    = getData('pareto_cl')
        const pp    = getData('pareto_prod')
        const aging = getData('aging')
        return (
          <div className="space-y-4">
            {/* Aging CxC */}
            {aging && <AgingBar data={aging} />}

            {/* Pareto Clientes */}
            <div className="bg-bg-card border border-bg-border rounded-xl p-4">
              <div className="flex items-center gap-2 mb-1">
                <Users className="w-4 h-4 text-accent-blue" />
                <h3 className="text-text-primary text-sm font-semibold">Pareto Clientes</h3>
                {pc?.clientes_80pct != null && (
                  <span className="ml-auto text-xs text-text-muted">
                    <span className="font-semibold text-accent-blue">{pc.clientes_80pct}</span> de {pc.total_clientes} clientes = 80% ventas
                  </span>
                )}
              </div>
              {pc?.clientes?.length > 0
                ? <ParetoChart
                    labels={(pc.clientes as any[]).slice(0, 20).map((c: any) => (c.nom_cliente ?? c.cod_cliente)?.slice(0, 18))}
                    values={(pc.clientes as any[]).slice(0, 20).map((c: any) => c.ventas ?? 0)}
                    height={260}
                    umbral80={pc.umbral_80_idx}
                  />
                : <div className="h-40 flex items-center justify-center text-text-muted text-xs">Sin datos de clientes</div>
              }
            </div>

            {/* Pareto Productos */}
            <div className="bg-bg-card border border-bg-border rounded-xl p-4">
              <div className="flex items-center gap-2 mb-1">
                <Package className="w-4 h-4 text-accent-purple" />
                <h3 className="text-text-primary text-sm font-semibold">Pareto Productos</h3>
                {pp?.productos_80pct != null && (
                  <span className="ml-auto text-xs text-text-muted">
                    <span className="font-semibold text-accent-purple">{pp.productos_80pct}</span> de {pp.total_productos} productos = 80% ventas
                  </span>
                )}
              </div>
              {pp?.productos?.length > 0
                ? <ParetoChart
                    labels={(pp.productos as any[]).slice(0, 20).map((p: any) => (p.nom_producto ?? p.cod_producto)?.slice(0, 18))}
                    values={(pp.productos as any[]).slice(0, 20).map((p: any) => p.ventas ?? 0)}
                    height={260}
                    umbral80={pp.umbral_80_idx}
                  />
                : <div className="h-40 flex items-center justify-center text-text-muted text-xs">Sin datos de productos (requiere NW_DETNV)</div>
              }
            </div>
          </div>
        )
      })()}

      {/* ── VENDEDORES ──────────────────────────────────────────────────── */}
      {!loading && !error && tab === 'vendedores' && (() => {
        const d          = getData('vendedores')
        const vendedores = d?.vendedores ?? []
        if (!vendedores.length) return (
          <div className="flex flex-col items-center justify-center h-48 gap-2 text-text-muted text-sm">
            <Users className="w-8 h-8 opacity-30" />
            <span>Sin datos de vendedores</span>
            <span className="text-xs text-text-muted">Requiere columna VenCod en NW_NVENTA</span>
          </div>
        )
        const total = vendedores.reduce((s: number, v: any) => s + (v.ventas_netas ?? 0), 0) || 1
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="bg-bg-card border border-bg-border rounded-xl p-4">
                <h3 className="text-text-primary text-sm font-semibold mb-3">Ventas por Vendedor</h3>
                <BarChart
                  categories={vendedores.map((v: any) => v.cod_vendedor || '—')}
                  series={[{ name: 'Ventas Netas', values: vendedores.map((v: any) => v.ventas_netas ?? 0) }]}
                  horizontal
                  height={Math.max(220, vendedores.length * 32)}
                />
              </div>
              <div className="bg-bg-card border border-bg-border rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-bg-border">
                  <h3 className="text-text-primary text-sm font-semibold">Ranking Vendedores</h3>
                </div>
                <table className="w-full text-xs">
                  <thead className="bg-bg-elevated">
                    <tr>
                      <th className="text-left text-text-muted font-medium px-4 py-2.5">#</th>
                      <th className="text-left text-text-muted font-medium px-4 py-2.5">Vendedor</th>
                      <th className="text-right text-text-muted font-medium px-4 py-2.5">Ventas</th>
                      <th className="text-right text-text-muted font-medium px-4 py-2.5">Part.</th>
                      <th className="text-right text-text-muted font-medium px-4 py-2.5">Clientes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vendedores.map((v: any, i: number) => (
                      <tr key={i} className="border-b border-bg-border/30 hover:bg-bg-elevated/50">
                        <td className="px-4 py-2 text-text-muted">{i + 1}</td>
                        <td className="px-4 py-2 text-text-primary font-mono">{v.cod_vendedor || '—'}</td>
                        <td className="px-4 py-2 text-right text-accent-green font-mono font-bold">{fmtM(v.ventas_netas)}</td>
                        <td className="px-4 py-2 text-right text-text-secondary">{((v.ventas_netas / total) * 100).toFixed(1)}%</td>
                        <td className="px-4 py-2 text-right text-text-muted">{v.n_clientes ?? 0}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )
      })()}

      {/* ── CANAL ───────────────────────────────────────────────────────── */}
      {!loading && !error && tab === 'canal' && (() => {
        const d      = getData('canal')
        const canales = d?.canales ?? []
        if (!canales.length) return (
          <div className="flex flex-col items-center justify-center h-48 gap-2 text-text-muted text-sm">
            <TrendingUp className="w-8 h-8 opacity-30" />
            <span>Sin datos de canal de ventas</span>
            <span className="text-xs text-text-muted">Requiere columna NvCanalNV en NW_NVENTA</span>
          </div>
        )
        return (
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-bg-card border border-bg-border rounded-xl p-4">
              <h3 className="text-text-primary text-sm font-semibold mb-3">Distribución por Canal</h3>
              <DonutChart
                labels={canales.map((c: any) => c.cod_canal || '—')}
                values={canales.map((c: any) => c.ventas_netas ?? 0)}
                height={260}
              />
            </div>
            <div className="bg-bg-card border border-bg-border rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-bg-border">
                <h3 className="text-text-primary text-sm font-semibold">Ventas por Canal</h3>
              </div>
              <table className="w-full text-xs">
                <thead className="bg-bg-elevated">
                  <tr>
                    <th className="text-left text-text-muted font-medium px-4 py-2.5">Canal</th>
                    <th className="text-right text-text-muted font-medium px-4 py-2.5">Ventas</th>
                    <th className="text-right text-text-muted font-medium px-4 py-2.5">Part.</th>
                    <th className="text-right text-text-muted font-medium px-4 py-2.5">Clientes</th>
                  </tr>
                </thead>
                <tbody>
                  {canales.map((c: any, i: number) => (
                    <tr key={i} className="border-b border-bg-border/30 hover:bg-bg-elevated/50">
                      <td className="px-4 py-2 text-text-primary font-mono">{c.cod_canal || '—'}</td>
                      <td className="px-4 py-2 text-right text-accent-cyan font-mono font-bold">{fmtM(c.ventas_netas)}</td>
                      <td className="px-4 py-2 text-right text-text-secondary">{c.participacion_pct?.toFixed(1)}%</td>
                      <td className="px-4 py-2 text-right text-text-muted">{c.n_clientes ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      })()}

      {/* ── COMPRAS ─────────────────────────────────────────────────────── */}
      {!loading && !error && tab === 'compras' && (() => {
        const d    = getData('compras')
        if (!d || d.error) return (
          <div className="flex items-center justify-center h-48 text-text-muted text-sm">{d?.error || 'Sin datos de compras'}</div>
        )
        const tend = d.tendencia ?? []
        const total_compras = tend.reduce((s: number, t: any) => s + (t.compras_netas ?? 0), 0)
        const prom_compras  = tend.length > 0 ? total_compras / tend.length : 0
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="bg-bg-card border border-bg-border rounded-xl p-4">
                <p className="text-text-muted text-xs uppercase tracking-wider mb-1">Compras Período</p>
                <p className="text-text-primary text-xl font-bold">{fmtM(tend.at(-1)?.compras_netas ?? 0)}</p>
              </div>
              <div className="bg-bg-card border border-bg-border rounded-xl p-4">
                <p className="text-text-muted text-xs uppercase tracking-wider mb-1">Promedio Mensual</p>
                <p className="text-text-primary text-xl font-bold">{fmtM(prom_compras)}</p>
              </div>
              <div className="bg-bg-card border border-bg-border rounded-xl p-4">
                <p className="text-text-muted text-xs uppercase tracking-wider mb-1">Proveedores Activos</p>
                <p className="text-text-primary text-xl font-bold">{tend.at(-1)?.n_proveedores ?? 0}</p>
              </div>
            </div>
            <div className="bg-bg-card border border-bg-border rounded-xl p-4">
              <h3 className="text-text-primary text-sm font-semibold mb-3">Evolución de Compras Mensuales</h3>
              <LineChart
                series={[{ name: 'Compras Netas', x: tend.map((t: any) => t.periodo), y: tend.map((t: any) => t.compras_netas ?? 0), color: '#f59e0b' }]}
                height={260}
              />
            </div>
          </div>
        )
      })()}

      {/* ── PROVEEDORES ─────────────────────────────────────────────────── */}
      {!loading && !error && tab === 'proveedores' && (() => {
        const d          = getData('proveedores')
        const proveedores = d?.proveedores ?? []
        if (!proveedores.length) return (
          <div className="flex items-center justify-center h-48 text-text-muted text-sm">Sin datos de proveedores</div>
        )
        return (
          <div className="bg-bg-card border border-bg-border rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-bg-border">
              <h3 className="text-text-primary text-sm font-semibold">Top Proveedores</h3>
            </div>
            <table className="w-full text-xs">
              <thead className="bg-bg-elevated">
                <tr>
                  <th className="text-left text-text-muted font-medium px-4 py-2.5">Proveedor</th>
                  <th className="text-right text-text-muted font-medium px-4 py-2.5">Compras</th>
                  <th className="text-right text-text-muted font-medium px-4 py-2.5">Participación</th>
                  <th className="text-center text-text-muted font-medium px-4 py-2.5">Moneda</th>
                  <th className="text-center text-text-muted font-medium px-4 py-2.5">Origen</th>
                </tr>
              </thead>
              <tbody>
                {proveedores.map((p: any, i: number) => (
                  <tr key={i} className="border-b border-bg-border/30 hover:bg-bg-elevated/50">
                    <td className="px-4 py-2 text-text-primary">{p.nom_proveedor ?? p.cod_proveedor}</td>
                    <td className="px-4 py-2 text-right text-amber-400 font-mono font-bold">{fmtM(p.compras_netas)}</td>
                    <td className="px-4 py-2 text-right text-text-secondary">{p.participacion_pct?.toFixed(1)}%</td>
                    <td className="px-4 py-2 text-center font-mono text-text-muted">{p.moneda}</td>
                    <td className="px-4 py-2 text-center">
                      {p.es_importacion
                        ? <span className="text-accent-cyan text-[10px] font-semibold px-1.5 py-0.5 bg-accent-cyan/10 rounded">IMPORT</span>
                        : <span className="text-text-muted text-[10px]">Nacional</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      })()}
    </div>
  )
}
