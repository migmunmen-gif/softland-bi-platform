import { useEffect, useState, Fragment } from 'react'
import { Loader2, AlertTriangle, ChevronRight, ChevronDown, Database } from 'lucide-react'
import { analyticsApi } from '../../services/analytics-api'
import { LineChart, BarChart } from '../../components/charts/PlotlyChart'
import { BalanceClasificado } from './BalanceClasificado'
import { RatiosPanel } from './RatiosPanel'
import { FlujoCajaIndirecto } from './FlujoCajaIndirecto'
import { fmtM } from '../../utils/formatters'
import { NeonPanel, NeonKPI, NeonWaterfall, NEON_PALETTE } from './ResultadosNeonUI'

// ── Money formatter para cascada (mismo criterio que KPICard) ─────────────────
function fmtMoney(v: number): string {
  const a = Math.abs(v)
  if (a >= 1_000_000_000) return `$${(v / 1_000_000_000).toFixed(1)}B`
  if (a >= 1_000_000)     return `$${(v / 1_000_000).toFixed(1)}M`
  if (a >= 1_000)         return `$${(v / 1_000).toFixed(0)}K`
  return `$${v.toLocaleString('es-CL')}`
}
function fmtKpi(v: number, unit: string): string {
  if (unit === '%') return `${(v ?? 0).toFixed(1)}%`
  return fmtMoney(v ?? 0)
}

// ── Period formatter: "202604" → "Abril 2026" ─────────────────────────────────
const _MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto',
                'Septiembre','Octubre','Noviembre','Diciembre']
function fmtPeriodo(p?: string | null): string {
  const s = String(p ?? '')
  if (/^\d{6}$/.test(s)) {
    const mes = parseInt(s.slice(4)) - 1
    return `${_MESES[mes] ?? s.slice(4)} ${s.slice(0, 4)}`
  }
  return s || '—'
}

// ── Source badge ─────────────────────────────────────────────────────────────
function SourceBadge({ tables }: { tables: string[] }) {
  return (
    <div className="flex items-center gap-1.5 text-[10px] text-text-disabled">
      <Database className="w-3 h-3 flex-shrink-0" />
      <span>Fuente: <span className="text-text-muted font-mono">{tables.join(' · ')}</span> — Softland ERP (solo lectura)</span>
    </div>
  )
}

// ── Drill-down sub-table ──────────────────────────────────────────────────────
function DrillTable({ data, loading }: { data: any; loading: boolean }) {
  if (loading) {
    return (
      <tr>
        <td colSpan={99} className="px-6 py-3 bg-bg-elevated/40">
          <div className="flex items-center gap-2 text-text-muted text-xs">
            <Loader2 className="w-3 h-3 animate-spin" />
            <span>Cargando cuentas...</span>
          </div>
        </td>
      </tr>
    )
  }
  if (!data) return null
  if (data.error) {
    return (
      <tr>
        <td colSpan={99} className="px-6 py-2 bg-bg-elevated/40 text-red-400 text-xs italic">{data.error}</td>
      </tr>
    )
  }
  const cuentas: any[] = data.cuentas ?? []
  if (cuentas.length === 0) {
    return (
      <tr>
        <td colSpan={99} className="px-6 py-2 bg-bg-elevated/40 text-text-muted text-xs italic">Sin movimientos registrados en este período.</td>
      </tr>
    )
  }
  return (
    <>
      {/* Sub-header */}
      <tr className="bg-bg-elevated/60">
        <td className="pl-10 pr-2 py-1.5 text-[10px] text-text-disabled font-medium">Código</td>
        <td className="px-2 py-1.5 text-[10px] text-text-disabled font-medium" style={{ minWidth: 220 }}>Cuenta contable</td>
        <td className="px-2 py-1.5 text-[10px] text-text-disabled font-medium text-right">Saldo período</td>
        <td className="px-2 py-1.5 text-[10px] text-text-disabled font-medium text-right">% del total</td>
        <td colSpan={99} />
      </tr>
      {cuentas.map((c: any) => (
        <tr key={c.cod_cuenta} className="bg-bg-elevated/30 border-b border-bg-border/20 hover:bg-bg-elevated/60">
          <td className="pl-10 pr-2 py-1.5 text-[10px] text-text-disabled font-mono">{c.cod_cuenta}</td>
          <td className="px-2 py-1.5 text-[10px] text-text-secondary" style={{ minWidth: 220 }}>{c.nom_cuenta}</td>
          <td className="px-2 py-1.5 text-[10px] text-text-primary font-mono text-right">{fmtM(c.saldo)}</td>
          <td className="px-2 py-1.5 text-[10px] text-accent-cyan font-mono text-right">
            {c.pct != null ? `${c.pct.toFixed(1)}%` : '—'}
          </td>
          <td colSpan={99} />
        </tr>
      ))}
      {/* Total row */}
      <tr className="bg-bg-elevated/50">
        <td className="pl-10 pr-2 py-1.5 text-[10px] text-text-muted font-semibold" colSpan={2}>
          Total ({data.n_cuentas} cuentas) · Período {data.periodo}
        </td>
        <td className="px-2 py-1.5 text-[10px] text-text-primary font-bold font-mono text-right">{fmtM(data.total)}</td>
        <td colSpan={99} />
      </tr>
      {/* Metadata row */}
      <tr className="bg-bg-elevated/20">
        <td colSpan={99} className="pl-10 py-1 text-[9px] text-text-disabled">
          Tablas: {data.fuente_tabla} · Clasificación: {data.fuente_clasificacion}
        </td>
      </tr>
    </>
  )
}

// ── Tab types ─────────────────────────────────────────────────────────────────
type Tab = 'balance' | 'resultados' | 'vertical' | 'horizontal' | 'flujo'
         | 'balance_avanzado' | 'ratios' | 'flujo_indirecto'

const CFO_TABS: Tab[] = ['balance_avanzado', 'ratios', 'flujo_indirecto']

// Map P&L row keys → drill-down category strings
const DRILL_CAT: Record<string, string> = {
  ingresos_operacionales:  'ingresos_operacionales',
  costo_ventas:            'costo_ventas',
  gastos_administracion:   'gastos_administracion',
  gastos_ventas:           'gastos_ventas',
  impuesto_renta:          'impuesto_renta',
}

// ── YTD helpers ───────────────────────────────────────────────────────────────
const _MES_SHORT = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic']
function ytdColLabel(periodo: string | number): string {
  const s = String(periodo)
  if (/^\d{6}$/.test(s)) return `YTD ${_MES_SHORT[parseInt(s.slice(4)) - 1] ?? s.slice(4)}`
  return String(periodo)
}
const _CURRENT_YEAR = new Date().getFullYear()
const _YEAR_OPTIONS = [_CURRENT_YEAR - 2, _CURRENT_YEAR - 1, _CURRENT_YEAR].filter(y => y >= 2020)

export function FinancialIntelligence() {
  const [tab, setTab] = useState<Tab>('resultados')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [balance, setBalance] = useState<any>(null)
  const [er, setER] = useState<any>(null)
  const [vertical, setVertical] = useState<any>(null)
  const [flujo, setFlujo] = useState<any>(null)

  // YTD toggle state
  const [viewMode, setViewMode] = useState<'mensual' | 'ytd'>('mensual')
  const [ytdYear, setYtdYear] = useState<number>(_CURRENT_YEAR - 1)
  const [ytdMes, setYtdMes]   = useState<number>(12)

  // Drill-down state
  const [expandedCat, setExpandedCat] = useState<string | null>(null)
  const [drillLoading, setDrillLoading] = useState(false)
  const [drillCache, setDrillCache] = useState<Record<string, any>>({})

  const loadER = async (mode = viewMode, year = ytdYear, mes = ytdMes) => {
    setLoading(true); setError('')
    try {
      const data = mode === 'ytd'
        ? await analyticsApi.incomeStatement(13, year, mes, 'ytd')
        : await analyticsApi.incomeStatement(13)
      setER(data)
    } catch (e: any) {
      setError(e?.response?.data?.detail || 'Error al cargar Estado de Resultados.')
    }
    setLoading(false)
  }

  const loadTab = async (t: Tab) => {
    if (CFO_TABS.includes(t)) return
    setLoading(true); setError('')
    try {
      if (t === 'balance' && !balance) setBalance(await analyticsApi.balanceSheet())
      if (t === 'resultados' || t === 'horizontal') {
        if (!er) await loadER()
      }
      if (t === 'vertical' && !vertical) setVertical(await analyticsApi.verticalAnalysis())
      if (t === 'flujo' && !flujo) setFlujo(await analyticsApi.cashflow(13))
    } catch (e: any) {
      setError(e?.response?.data?.detail || 'Error al cargar datos financieros.')
    }
    setLoading(false)
  }

  useEffect(() => { loadTab(tab) }, [tab])

  // Reload ER when mode/year/mes change (only if already on resultados tab)
  useEffect(() => {
    if (tab === 'resultados') loadER(viewMode, ytdYear, ytdMes)
  }, [viewMode, ytdYear, ytdMes])

  // Reset drill-down when tab changes
  useEffect(() => { setExpandedCat(null) }, [tab])

  const toggleDrill = async (rowKey: string) => {
    const categoria = DRILL_CAT[rowKey]
    if (!categoria) return

    if (expandedCat === rowKey) {
      setExpandedCat(null)
      return
    }
    setExpandedCat(rowKey)
    if (!drillCache[rowKey]) {
      setDrillLoading(true)
      try {
        const data = await analyticsApi.lineaCuentas(categoria)
        setDrillCache(c => ({ ...c, [rowKey]: data }))
      } catch {
        setDrillCache(c => ({ ...c, [rowKey]: { error: 'No se pudo cargar el detalle de cuentas.' } }))
      }
      setDrillLoading(false)
    }
  }

  const TABS_FINANCIERO: { id: Tab; label: string }[] = [
    { id: 'resultados',  label: 'Estado de Resultados' },
    { id: 'balance',     label: 'Balance General' },
    { id: 'vertical',   label: 'Análisis Vertical' },
    { id: 'horizontal', label: 'Análisis Horizontal' },
    { id: 'flujo',      label: 'Flujo de Caja' },
  ]
  const TABS_CFO: { id: Tab; label: string }[] = [
    { id: 'balance_avanzado',  label: '⚖️ Balance Avanzado' },
    { id: 'ratios',            label: '📊 Ratios & KPIs' },
    { id: 'flujo_indirecto',   label: '💧 Flujo Indirecto' },
  ]

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Tab groups */}
      <div className="space-y-1">
        <div className="flex gap-1 bg-bg-card border border-bg-border rounded-xl p-1 overflow-x-auto">
          {TABS_FINANCIERO.map(t => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex-shrink-0 px-3 py-2 rounded-lg text-xs font-medium transition-all ${
                tab === t.id
                  ? 'bg-accent-blue/10 text-accent-blue-light border border-accent-blue/20'
                  : 'text-text-muted hover:text-text-secondary'
              }`}
            >
              {t.label}
            </button>
          ))}
          <div className="flex-1" />
          <span className="text-[9px] text-text-disabled self-center pr-1 flex-shrink-0">Estados Financieros</span>
        </div>
        <div className="flex gap-1 bg-bg-card border border-bg-border rounded-xl p-1 overflow-x-auto">
          {TABS_CFO.map(t => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex-shrink-0 px-3 py-2 rounded-lg text-xs font-medium transition-all ${
                tab === t.id
                  ? 'bg-accent-purple/10 text-accent-purple border border-accent-purple/20'
                  : 'text-text-muted hover:text-text-secondary'
              }`}
            >
              {t.label}
            </button>
          ))}
          <div className="flex-1" />
          <span className="text-[9px] text-text-disabled self-center pr-1 flex-shrink-0">CFO / FP&A</span>
        </div>
      </div>

      {loading && (
        <div className="flex items-center justify-center h-48 gap-3">
          <Loader2 className="w-5 h-5 text-accent-blue animate-spin" />
          <span className="text-text-secondary text-sm">Calculando desde Softland ERP...</span>
        </div>
      )}
      {error && (
        <div className="flex flex-col items-center justify-center h-48 gap-3">
          <AlertTriangle className="w-6 h-6 text-amber-400" />
          <p className="text-text-secondary text-sm text-center">{error}</p>
        </div>
      )}

      {/* ── Estado de Resultados ─────────────────────────────────────────── */}
      {!loading && !error && tab === 'resultados' && er && !er.error && (
        <div className="space-y-4">

          {/* ── Toggle Mensual / YTD ── */}
          <div className="flex flex-wrap items-center gap-3">
            {/* Mode toggle */}
            <div className="flex rounded-lg overflow-hidden border border-bg-border text-xs font-medium">
              {(['mensual', 'ytd'] as const).map(m => (
                <button
                  key={m}
                  onClick={() => setViewMode(m)}
                  className={`px-3 py-1.5 transition-colors ${
                    viewMode === m
                      ? 'bg-accent-blue/20 text-accent-blue-light border-r border-bg-border'
                      : 'text-text-muted hover:text-text-secondary border-r border-bg-border'
                  } last:border-r-0`}
                >
                  {m === 'mensual' ? '📅 Mensual' : '📊 YTD Acumulado'}
                </button>
              ))}
            </div>

            {/* Year + month chips — only in YTD mode */}
            {viewMode === 'ytd' && (
              <>
                <div className="flex gap-1">
                  {_YEAR_OPTIONS.map(y => (
                    <button
                      key={y}
                      onClick={() => setYtdYear(y)}
                      className={`px-2.5 py-1 rounded-md text-xs font-mono transition-colors ${
                        ytdYear === y
                          ? 'bg-accent-cyan/20 text-accent-cyan border border-accent-cyan/30'
                          : 'bg-bg-elevated text-text-muted hover:text-text-secondary border border-bg-border'
                      }`}
                    >
                      {y}
                    </button>
                  ))}
                </div>
                <div className="flex gap-1 flex-wrap">
                  {_MES_SHORT.map((m, i) => (
                    <button
                      key={i}
                      onClick={() => setYtdMes(i + 1)}
                      className={`px-2 py-1 rounded-md text-[11px] font-mono transition-colors ${
                        ytdMes === i + 1
                          ? 'bg-accent-green/20 text-accent-green border border-accent-green/30'
                          : 'bg-bg-elevated text-text-muted hover:text-text-secondary border border-bg-border'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] text-accent-cyan/80 bg-accent-cyan/5 border border-accent-cyan/15 rounded-md px-2 py-1">
                  Acumulado Ene–{_MES_SHORT[ytdMes - 1]} {ytdYear}
                </span>
              </>
            )}

            <div className="flex-1" />

            {/* Period info */}
            <span className="text-text-muted text-xs">
              {viewMode === 'ytd'
                ? <>YTD al <span className="text-text-primary font-semibold">{fmtPeriodo(er.periodo_resumen)}</span></>
                : <>Período <span className="text-text-primary font-semibold">{fmtPeriodo(er.periodo_resumen)}</span></>
              }
            </span>
            {viewMode === 'mensual' && er.ultimo_periodo && er.periodo_resumen && er.ultimo_periodo !== er.periodo_resumen && (
              <span className="text-[11px] text-amber-400/90 bg-amber-500/5 border border-amber-500/20 rounded-md px-2 py-1">
                ⓘ Se omite {fmtPeriodo(er.ultimo_periodo)} (mes en curso)
              </span>
            )}
          </div>

          {/* KPIs neón */}
          <div className="grid grid-cols-4 gap-3">
            {[
              { label: 'Ingresos',      val: er.resumen?.ingresos_operacionales, unit: '$', accent: NEON_PALETTE.cyan,   key: 'ingresos_operacionales' },
              { label: 'Margen Bruto',  val: er.resumen?.margen_bruto_pct,       unit: '%', accent: NEON_PALETTE.green,  key: 'margen_bruto_pct' },
              { label: 'EBITDA Margin', val: er.resumen?.ebitda_margin,          unit: '%', accent: NEON_PALETTE.blue,   key: 'ebitda_margin' },
              { label: 'Resultado Neto',val: er.resumen?.resultado_neto,         unit: '$', accent: NEON_PALETTE.purple, key: 'resultado_neto' },
            ].map((k, i) => (
              <NeonKPI
                key={i}
                label={k.label}
                value={fmtKpi(k.val ?? 0, k.unit)}
                accent={k.accent}
                spark={(er.tendencia ?? []).slice(-12).map((t: any) => t[k.key] ?? 0)}
              />
            ))}
          </div>

          {/* P&L trend */}
          <NeonPanel
            title={viewMode === 'ytd'
              ? `Evolución YTD ${ytdYear} — Acumulado mes a mes`
              : 'Evolución 12 Meses — P&L'}
            accent={NEON_PALETTE.cyan}
            right={<SourceBadge tables={['CWMOVIM', 'CWPCTAS']} />}
          >
            <div style={{ filter: 'drop-shadow(0 0 6px rgba(34,211,238,0.25))' }}>
              <LineChart
                area
                series={[
                  { name: 'Ingresos',     x: er.tendencia?.map((t: any) => t.periodo), y: er.tendencia?.map((t: any) => t.ingresos_operacionales ?? 0), color: NEON_PALETTE.cyan },
                  { name: 'Margen Bruto', x: er.tendencia?.map((t: any) => t.periodo), y: er.tendencia?.map((t: any) => t.margen_bruto ?? 0),           color: NEON_PALETTE.green },
                  { name: 'EBITDA',       x: er.tendencia?.map((t: any) => t.periodo), y: er.tendencia?.map((t: any) => t.ebitda ?? 0),                 color: NEON_PALETTE.blue },
                  { name: 'Res. Neto',    x: er.tendencia?.map((t: any) => t.periodo), y: er.tendencia?.map((t: any) => t.resultado_neto ?? 0),         color: NEON_PALETTE.purple },
                ]}
                height={280}
              />
            </div>
          </NeonPanel>

          {/* Waterfall neón / circuito */}
          {er.resumen?.ingresos_operacionales > 0 && (
            <NeonPanel
              title={viewMode === 'ytd'
                ? `Resultado Cascada — YTD Ene–${_MES_SHORT[ytdMes - 1]} ${ytdYear}`
                : `Resultado Cascada — ${fmtPeriodo(er.periodo_resumen)}`}
              accent={NEON_PALETTE.cyan}>
              <NeonWaterfall
                height={300}
                fmt={fmtMoney}
                items={[
                  { label: 'Ingresos Op.',     value: er.resumen.ingresos_operacionales ?? 0, type: 'relative' },
                  { label: 'Costo Ventas',     value: -(er.resumen.costo_ventas ?? 0),         type: 'relative' },
                  { label: 'Margen Bruto',     value: er.resumen.margen_bruto ?? 0,            type: 'total' },
                  { label: 'G. Administración',value: -(er.resumen.gastos_administracion ?? 0),type: 'relative' },
                  { label: 'G. Ventas',        value: -(er.resumen.gastos_ventas ?? 0),        type: 'relative' },
                  { label: 'Resultado Op.',    value: er.resumen.resultado_operacional ?? 0,   type: 'total' },
                ]}
              />
            </NeonPanel>
          )}

          {/* P&L detail table with drill-down */}
          <div className="relative rounded-xl overflow-hidden" style={{
            background: 'linear-gradient(160deg,#04131f 0%,#06182b 55%,#040f1b 100%)',
            border: `1px solid ${NEON_PALETTE.cyan}33`,
            boxShadow: `0 0 0 1px ${NEON_PALETTE.cyan}10, 0 10px 44px -16px ${NEON_PALETTE.cyan}55`,
          }}>
            <div className="px-4 py-3 flex items-center justify-between gap-4" style={{ borderBottom: `1px solid ${NEON_PALETTE.cyan}1f` }}>
              <div>
                <h3 className="text-sm font-semibold" style={{ color: '#e2f6ff' }}>Estado de Resultados — Detalle</h3>
                <p className="text-[10px] text-text-muted mt-0.5">Haz clic en una línea con <span className="text-accent-blue">▶</span> para ver las cuentas que la componen</p>
              </div>
              <SourceBadge tables={['CWMOVIM', 'CWPCTAS']} />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-bg-elevated">
                  <tr>
                    <th className="text-left text-text-muted font-medium px-4 py-2.5 w-64">
                      Línea
                      {viewMode === 'ytd' && (
                        <span className="ml-2 text-[9px] text-accent-cyan/70 font-normal normal-case tracking-normal">
                          (valores acumulados Ene→mes)
                        </span>
                      )}
                    </th>
                    {er.tendencia?.slice(-6).map((t: any) => (
                      <th key={t.periodo} className="text-right text-text-muted font-medium px-3 py-2.5 whitespace-nowrap">
                        {viewMode === 'ytd' ? ytdColLabel(t.periodo) : t.periodo}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[
                    { key: 'ingresos_operacionales', label: 'Ingresos Operacionales', bold: true },
                    { key: 'costo_ventas',            label: 'Costo de Ventas',        neg: true },
                    { key: 'margen_bruto',            label: 'Margen Bruto',           bold: true },
                    { key: 'margen_bruto_pct',        label: '   % Margen',            pct: true },
                    { key: 'gastos_administracion',   label: 'G. Administración',      neg: true },
                    { key: 'gastos_ventas',           label: 'G. Ventas',              neg: true },
                    { key: 'resultado_operacional',   label: 'Resultado Operacional',  bold: true },
                    { key: 'ebitda',                  label: 'EBITDA',                 bold: true },
                    { key: 'ebitda_margin',           label: '   % EBITDA',            pct: true },
                    { key: 'resultado_antes_impuesto',label: 'Resultado antes Impuesto', bold: true },
                    { key: 'resultado_reajuste',      label: 'Resultado por Reajuste', neg: true },
                    { key: 'impuesto_renta',          label: 'Provisión Impuesto Renta', neg: true },
                    { key: 'resultado_neto',          label: 'Resultado del Ejercicio', bold: true },
                  ].map(row => {
                    const isDrillable = !!DRILL_CAT[row.key]
                    const isExpanded  = expandedCat === row.key
                    const isLoadingThis = drillLoading && expandedCat === row.key && !drillCache[row.key]

                    return (
                      <Fragment key={row.key}>
                        <tr
                          onClick={() => isDrillable && toggleDrill(row.key)}
                          className={`border-b border-bg-border/40 transition-colors ${
                            isDrillable
                              ? 'cursor-pointer hover:bg-accent-blue/5'
                              : 'hover:bg-bg-elevated/50'
                          } ${isExpanded ? 'bg-accent-blue/5' : ''}`}
                        >
                          <td className={`px-4 py-2 ${row.bold ? 'text-text-primary font-semibold' : 'text-text-secondary'}`}>
                            <div className="flex items-center gap-1.5">
                              {isDrillable ? (
                                isExpanded
                                  ? <ChevronDown className="w-3 h-3 text-accent-blue flex-shrink-0" />
                                  : <ChevronRight className="w-3 h-3 text-accent-blue/60 flex-shrink-0" />
                              ) : (
                                <span className="w-3 flex-shrink-0" />
                              )}
                              <span>{row.label}</span>
                            </div>
                          </td>
                          {er.tendencia?.slice(-6).map((t: any) => {
                            const v = t[row.key] ?? 0
                            return (
                              <td
                                key={t.periodo}
                                className={`px-3 py-2 text-right font-mono ${
                                  row.bold ? 'text-text-primary font-bold' :
                                  row.pct  ? 'text-accent-cyan'            : 'text-text-secondary'
                                }`}
                              >
                                {row.pct ? `${v.toFixed(1)}%` : fmtM(v)}
                              </td>
                            )
                          })}
                        </tr>

                        {/* Drill-down expansion */}
                        {isExpanded && (
                          <DrillTable
                            data={drillCache[row.key]}
                            loading={!!isLoadingThis}
                          />
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ── Balance General ───────────────────────────────────────────────── */}
      {!loading && !error && tab === 'balance' && balance && !balance.error && (
        <div className="space-y-4">
          {/* Source badge */}
          <div className="flex justify-end">
            <SourceBadge tables={['CWMOVIM', 'CWPCTAS', 'CWSalDetCta']} />
          </div>
          <div className="grid grid-cols-3 gap-4">
            {[
              { label: 'Activo Total',  val: balance.activo_total,  color: 'accent-blue'  },
              { label: 'Pasivo Total',  val: balance.pasivo_total,  color: 'accent-amber' },
              { label: 'Patrimonio',    val: balance.patrimonio,    color: 'accent-green' },
            ].map((k, i) => (
              <div key={i} className="bg-bg-card border border-bg-border rounded-xl p-4">
                <p className="text-text-muted text-xs uppercase tracking-wider mb-2">{k.label}</p>
                <p className={`text-2xl font-bold text-${k.color}`}>{fmtM(k.val)}</p>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-bg-card border border-bg-border rounded-xl p-4">
              <h3 className="text-text-primary text-sm font-semibold mb-4">Activos</h3>
              <div className="space-y-3">
                {[
                  { label: 'Activo Corriente',     val: balance.activo_corriente,     pct: balance.activo_corriente / (balance.activo_total || 1) },
                  { label: 'Activo No Corriente',  val: balance.activo_no_corriente,  pct: balance.activo_no_corriente / (balance.activo_total || 1) },
                ].map(r => (
                  <div key={r.label}>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-text-secondary">{r.label}</span>
                      <span className="text-text-primary font-medium">{fmtM(r.val)}</span>
                    </div>
                    <div className="w-full bg-bg-elevated rounded-full h-1.5">
                      <div className="h-1.5 rounded-full bg-accent-blue" style={{ width: `${r.pct * 100}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="bg-bg-card border border-bg-border rounded-xl p-4">
              <h3 className="text-text-primary text-sm font-semibold mb-4">Pasivos & Patrimonio</h3>
              <div className="space-y-3">
                {[
                  { label: 'Pasivo Corriente',    val: balance.pasivo_corriente,    color: 'accent-amber' },
                  { label: 'Pasivo No Corriente', val: balance.pasivo_no_corriente, color: 'accent-red'   },
                  { label: 'Patrimonio',          val: balance.patrimonio,          color: 'accent-green' },
                ].map(r => (
                  <div key={r.label} className="flex justify-between text-xs py-1 border-b border-bg-border/40">
                    <span className="text-text-secondary">{r.label}</span>
                    <span className={`font-bold text-${r.color}`}>{fmtM(r.val)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Análisis Vertical ─────────────────────────────────────────────── */}
      {!loading && !error && tab === 'vertical' && vertical?.analisis && (
        <div className="bg-bg-card border border-bg-border rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-bg-border flex items-center justify-between gap-4">
            <h3 className="text-text-primary text-sm font-semibold">Análisis Vertical — % sobre Ingresos</h3>
            <SourceBadge tables={['CWMOVIM', 'CWPCTAS']} />
          </div>
          <div className="p-4">
            <div className="space-y-2">
              {vertical.analisis.map((row: any, i: number) => (
                <div key={i} className="flex items-center gap-3">
                  <span className="text-text-secondary text-xs w-48 flex-shrink-0">{row.linea}</span>
                  <div className="flex-1 bg-bg-elevated rounded-full h-2 relative">
                    <div
                      className={`h-2 rounded-full ${row.pct_ventas >= 0 ? 'bg-accent-blue' : 'bg-red-400'}`}
                      style={{ width: `${Math.min(Math.abs(row.pct_ventas), 100)}%` }}
                    />
                  </div>
                  <span className="text-text-primary text-xs font-mono w-12 text-right">{row.pct_ventas?.toFixed(1)}%</span>
                  <span className="text-text-muted text-xs font-mono w-28 text-right">{fmtM(row.monto)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── Flujo de Caja ─────────────────────────────────────────────────── */}
      {!loading && !error && tab === 'flujo' && flujo && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <SourceBadge tables={['CWMOVIM', 'CWMovEF']} />
          </div>
          <div className="bg-bg-card border border-bg-border rounded-xl p-4">
            <h3 className="text-text-primary text-sm font-semibold mb-3">
              Flujo de Caja
              {flujo.fuente === 'estimado_ebitda' && (
                <span className="ml-2 text-text-muted text-xs font-normal">(Estimado desde EBITDA — CWMovEF no disponible)</span>
              )}
            </h3>
            <LineChart
              series={[{
                name: 'Flujo Operacional',
                x: flujo.datos?.map((d: any) => d.periodo ?? d.periodo),
                y: flujo.datos?.map((d: any) => d.flujo_operacional ?? 0),
                color: '#10b981',
              }]}
              height={260}
            />
          </div>
        </div>
      )}

      {/* ── Análisis Horizontal ───────────────────────────────────────────── */}
      {!loading && !error && tab === 'horizontal' && er?.tendencia && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <SourceBadge tables={['CWMOVIM', 'CWPCTAS']} />
          </div>
          <div className="bg-bg-card border border-bg-border rounded-xl p-4">
            <h3 className="text-text-primary text-sm font-semibold mb-3">Variación Mensual — Métricas Clave</h3>
            <BarChart
              categories={er.tendencia.map((t: any) => t.periodo)}
              series={[
                { name: 'Ingresos',     values: er.tendencia.map((t: any) => t.ingresos_operacionales ?? 0) },
                { name: 'Costo Ventas', values: er.tendencia.map((t: any) => t.costo_ventas ?? 0) },
                { name: 'Margen Bruto', values: er.tendencia.map((t: any) => t.margen_bruto ?? 0) },
              ]}
              height={280}
            />
          </div>
        </div>
      )}

      {!loading && !error && (er?.error || balance?.error || vertical?.error || flujo?.error) && (
        <div className="flex flex-col items-center justify-center h-48 gap-3">
          <AlertTriangle className="w-6 h-6 text-amber-400" />
          <p className="text-text-secondary text-sm text-center">
            {er?.error || balance?.error || vertical?.error || flujo?.error}
          </p>
        </div>
      )}

      {/* ── CFO / FP&A tabs — self-managed loading ── */}
      {tab === 'balance_avanzado' && <BalanceClasificado />}
      {tab === 'ratios'           && <RatiosPanel />}
      {tab === 'flujo_indirecto'  && <FlujoCajaIndirecto />}
    </div>
  )
}
