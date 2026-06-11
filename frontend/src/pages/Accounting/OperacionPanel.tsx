/**
 * Panel "Operación / Tributario" del módulo Análisis Contable (Fase 1).
 * Consume /api/v1/accounting/panels (todo desde Softland, solo lectura).
 * Reutiliza la estética HUD del Executive. No calcula nada: pinta lo del backend.
 */
import { useEffect, useState } from 'react'
import { Loader2, AlertTriangle, RefreshCw, Receipt, Wallet, Landmark, Building2,
         ShieldCheck, FileMinus, Flag, Inbox } from 'lucide-react'
import { accountingApi } from '../../services/accounting-api'
import { HudPanel, SparkArea, NEON } from '../Executive/ExecutiveNeonUI'

function m(v: number): string {
  if (v == null || !isFinite(v)) return '$0'
  const a = Math.abs(v), s = v < 0 ? '-' : ''
  if (a >= 1e9) return `${s}$${(a / 1e9).toFixed(1)}B`
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(1)}M`
  if (a >= 1e3) return `${s}$${(a / 1e3).toFixed(0)}K`
  return `${s}$${Math.round(a).toLocaleString('es-CL')}`
}
const KPI_ACCENTS = [NEON.purple, NEON.blue, NEON.red, NEON.amber, NEON.green, NEON.cyan]
const MES_ABR = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']

// ── Selector de período (año + mes) ──────────────────────────────────────────
function PeriodSelector({ periods, sel, onChange }: {
  periods: { year: number; month: number }[]; sel: { year: number; month: number }
  onChange: (y: number, m: number) => void
}) {
  const years = Array.from(new Set(periods.map(p => p.year))).sort((a, b) => a - b)
  const monthsOfYear = periods.filter(p => p.year === sel.year).map(p => p.month).sort((a, b) => a - b)
  const chip = (active: boolean) =>
    `px-2.5 py-1 rounded-md text-xs font-medium transition-all ${active
      ? 'text-white' : 'text-[#7c97ad] hover:text-white'}`
  return (
    <div className="flex flex-col gap-2 rounded-xl p-3"
         style={{ background: 'linear-gradient(160deg,#04131f,#06182b)', border: `1px solid ${NEON.cyan}26` }}>
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className="text-[10px] uppercase tracking-wider mr-1" style={{ color: '#7c97ad' }}>Año</span>
        {years.map(y => (
          <button key={y} className={chip(y === sel.year)}
            style={y === sel.year ? { background: `${NEON.cyan}22`, border: `1px solid ${NEON.cyan}66` } : {}}
            onClick={() => {
              const ms = periods.filter(p => p.year === y).map(p => p.month)
              onChange(y, Math.max(...ms))
            }}>{y}</button>
        ))}
      </div>
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className="text-[10px] uppercase tracking-wider mr-1" style={{ color: '#7c97ad' }}>Mes</span>
        {monthsOfYear.map(mo => (
          <button key={mo} className={chip(mo === sel.month)}
            style={mo === sel.month ? { background: `${NEON.purple}22`, border: `1px solid ${NEON.purple}66` } : {}}
            onClick={() => onChange(sel.year, mo)}>{MES_ABR[mo - 1]}</button>
        ))}
      </div>
    </div>
  )
}

// ── Tabla genérica con estética HUD ──────────────────────────────────────────
function Th({ children, num }: { children: React.ReactNode; num?: boolean }) {
  return <th className={`px-3 py-2 text-[10px] uppercase tracking-wider font-semibold ${num ? 'text-right' : 'text-left'}`}
             style={{ color: '#7c97ad', borderBottom: `1px solid ${NEON.cyan}1f` }}>{children}</th>
}
function Td({ children, num, mono, color }: { children?: React.ReactNode; num?: boolean; mono?: boolean; color?: string }) {
  return <td className={`px-3 py-2 ${num ? 'text-right' : 'text-left'} ${mono ? 'font-mono' : ''}`}
             style={{ color: color ?? '#cfe3f0', borderBottom: '1px solid #0e2438' }}>{children}</td>
}

export function OperacionPanel() {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [periods, setPeriods] = useState<{ year: number; month: number }[]>([])
  const [sel, setSel] = useState<{ year: number; month: number } | null>(null)

  // Cargar períodos disponibles y seleccionar el último
  useEffect(() => {
    accountingApi.panelsPeriods().then((r: any) => {
      const ps = r?.periods ?? []
      setPeriods(ps)
      if (ps.length) setSel(ps[ps.length - 1])
      else load()  // sin períodos → carga default
    }).catch(() => load())
  }, [])

  const load = async (year?: number, month?: number) => {
    setLoading(true); setError('')
    try { setData(await accountingApi.panels(year, month)) }
    catch (e: any) { setError(e?.response?.data?.detail || 'Error al cargar el panel contable.') }
    setLoading(false)
  }

  // Recargar al cambiar el período seleccionado
  useEffect(() => { if (sel) load(sel.year, sel.month) }, [sel])

  const onPeriodChange = (year: number, month: number) => setSel({ year, month })

  if (loading && !data) return (
    <div className="flex flex-col items-center justify-center h-64 gap-3">
      <Loader2 className="w-7 h-7 animate-spin" style={{ color: NEON.cyan }} />
      <p className="text-sm" style={{ color: '#7c97ad' }}>Consultando Softland ERP…</p>
    </div>
  )
  if (error) return (
    <div className="flex flex-col items-center justify-center h-64 gap-3">
      <AlertTriangle className="w-8 h-8 text-amber-400" />
      <p className="text-sm" style={{ color: '#cfe3f0' }}>{error}</p>
      <button onClick={() => (sel ? load(sel.year, sel.month) : load())} className="text-sm flex items-center gap-1.5" style={{ color: NEON.cyan }}>
        <RefreshCw className="w-3.5 h-3.5" /> Reintentar
      </button>
    </div>
  )

  const kpis = data?.kpis ?? []
  const cxc  = data?.cuentas_por_cobrar ?? {}
  const inc  = data?.incobrables ?? {}
  const nc   = data?.notas_credito ?? {}
  const ret  = data?.retiros ?? {}
  const ppm  = data?.ppm ?? {}
  const arr  = data?.arriendos ?? {}
  const seg  = data?.seguros ?? {}
  const iva  = data?.iva ?? {}

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Selector de período */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        {periods.length > 0 && sel && (
          <PeriodSelector periods={periods} sel={sel} onChange={onPeriodChange} />
        )}
        <div className="flex items-center gap-2">
          {loading && <Loader2 className="w-4 h-4 animate-spin" style={{ color: NEON.cyan }} />}
          <span className="text-sm font-semibold px-3 py-1.5 rounded-lg"
                style={{ color: '#eafdff', background: `${NEON.cyan}14`, border: `1px solid ${NEON.cyan}33` }}>
            Período: {data?.periodo ?? '—'}
          </span>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {kpis.map((k: any, i: number) => {
          const acc = KPI_ACCENTS[i % KPI_ACCENTS.length]
          return (
            <div key={k.id} className="relative rounded-lg px-3.5 py-3 overflow-hidden"
                 style={{ background: 'linear-gradient(150deg,#07203440,#04121f80)', border: `1px solid ${acc}40` }}>
              <p className="text-[10px] font-bold uppercase tracking-[0.12em] truncate" style={{ color: acc }}>{k.label}</p>
              <p className="text-white text-[1.5rem] font-bold leading-tight mt-1" style={{ textShadow: `0 0 14px ${acc}55` }}>
                {k.unit === '%' ? `${(k.value ?? 0).toFixed(1)}%` : m(k.value)}
              </p>
              <p className="text-[10px] mt-0.5 truncate" style={{ color: '#7c97ad' }}>{k.sub}</p>
            </div>
          )
        })}
      </div>

      {/* Fila: CxC + IVA */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <HudPanel title="Cuentas por Cobrar — Deudores por Ventas" icon={<Inbox className="w-4 h-4" />} accent={NEON.cyan}
                  code={`// al ${cxc.periodo ?? ''}`}
                  right={<span className="text-[11px]" style={{ color: '#7c97ad' }}>Total {m(cxc.total_cxc ?? 0)}</span>}>
          <div className="p-4">
            <table className="w-full text-xs">
              <thead><tr><Th>Cuenta</Th><Th>Descripción</Th><Th num>Saldo</Th></tr></thead>
              <tbody>
                {(cxc.cuentas ?? []).map((c: any, i: number) => (
                  <tr key={i}><Td mono color="#7c97ad">{c.cod}</Td><Td>{c.nombre}</Td>
                    <Td num mono color={c.saldo < 0 ? NEON.red : '#cfe3f0'}>{m(c.saldo)}</Td></tr>
                ))}
                <tr><Td color="#fff"><b>TOTAL CxC</b></Td><Td></Td>
                  <Td num mono color="#fff"><b>{m(cxc.total_cxc ?? 0)}</b></Td></tr>
              </tbody>
            </table>
            <p className="text-[10px] mt-2" style={{ color: '#7c97ad' }}>
              Saldos del rubro 1-1-03/04 (cuadra con Balance Clasificado). Aging por días 30/60/90 → Fase 2 (requiere vencimientos de documentos).
            </p>
          </div>
        </HudPanel>

        <HudPanel title="Cálculo de IVA — F29" icon={<Receipt className="w-4 h-4" />} accent={NEON.purple}
                  code={`// ${iva.periodo ?? ''}`}>
          <div className="p-4">
            <table className="w-full text-xs">
              <tbody>
                {(iva.lineas ?? []).map((l: any, i: number) => (
                  <tr key={i}><Td>{l.concepto}</Td>
                    <Td num mono color={l.monto < 0 ? NEON.green : '#cfe3f0'}>{m(l.monto)}</Td></tr>
                ))}
                <tr><Td color="#fff"><b>IVA A PAGAR (estim.)</b></Td>
                  <Td num mono color="#fff"><b>{m(iva.iva_a_pagar ?? 0)}</b></Td></tr>
              </tbody>
            </table>
            <div className="mt-3 text-[11px] flex gap-2 rounded-lg px-3 py-2"
                 style={{ color: NEON.amber, background: `${NEON.amber}12`, border: `1px solid ${NEON.amber}33` }}>
              ⚠ <span>{iva.nota}</span>
            </div>
          </div>
        </HudPanel>
      </div>

      {/* Deudores incobrables */}
      <HudPanel title="Deudores Incobrables" icon={<Flag className="w-4 h-4" />} accent={NEON.red}
                code="// cta 1-1-03-10" right={<span className="text-[11px]" style={{ color: '#7c97ad' }}>Total {m(inc.total ?? 0)}</span>}>
        <div className="p-4 overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr><Th>Fecha</Th><Th>Glosa / Deudor</Th><Th>Aux</Th><Th num>Monto</Th></tr></thead>
            <tbody>
              {(inc.movimientos ?? []).map((r: any, i: number) => (
                <tr key={i}><Td mono color="#7c97ad">{r.fecha}</Td><Td>{r.glosa}</Td>
                  <Td mono color="#7c97ad">{r.cod_aux}</Td><Td num mono color={NEON.red}>{m(r.monto)}</Td></tr>
              ))}
              {(!inc.movimientos || inc.movimientos.length === 0) && (
                <tr><Td color="#7c97ad">Sin movimientos de incobrables</Td><Td></Td><Td></Td><Td></Td></tr>
              )}
            </tbody>
          </table>
        </div>
      </HudPanel>

      {/* Fila: NC por cliente + Retiros */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <HudPanel title="Notas de Crédito — por Cliente" icon={<FileMinus className="w-4 h-4" />} accent={NEON.blue}
                  code="// dte tipo 61"
                  right={<span className="text-[11px]" style={{ color: '#7c97ad' }}>{nc.n_docs ?? 0} NC · {nc.n_clientes ?? 0} clientes</span>}>
          <div className="p-4 overflow-y-auto" style={{ maxHeight: 300 }}>
            <table className="w-full text-xs">
              <thead><tr><Th>Cliente</Th><Th num>N° NC</Th><Th num>Neto</Th><Th num>IVA</Th></tr></thead>
              <tbody>
                {(nc.clientes ?? []).map((c: any, i: number) => (
                  <tr key={i}><Td>{c.cliente}</Td><Td num color="#7c97ad">{c.n_nc}</Td>
                    <Td num mono>{m(c.neto)}</Td><Td num mono color="#7c97ad">{m(c.iva)}</Td></tr>
                ))}
                <tr><Td color="#fff"><b>TOTAL</b></Td><Td num color="#fff"><b>{nc.n_docs ?? 0}</b></Td>
                  <Td num mono color="#fff"><b>{m(nc.total_neto ?? 0)}</b></Td>
                  <Td num mono color="#fff"><b>{m(nc.total_iva ?? 0)}</b></Td></tr>
              </tbody>
            </table>
          </div>
        </HudPanel>

        <HudPanel title="Retiros — Detalle Mensual" icon={<Wallet className="w-4 h-4" />} accent={NEON.green}
                  code="// cta 2-3-04-xx"
                  right={<span className="text-[11px]" style={{ color: '#7c97ad' }}>Año {m(ret.total_acum ?? 0)}</span>}>
          <div className="p-4 overflow-y-auto" style={{ maxHeight: 300 }}>
            <table className="w-full text-xs">
              <thead><tr><Th>Fecha</Th><Th>Glosa / Concepto</Th><Th num>Monto</Th></tr></thead>
              <tbody>
                {(ret.movimientos ?? []).map((r: any, i: number) => (
                  <tr key={i}><Td mono color="#7c97ad">{r.fecha}</Td><Td>{r.glosa}</Td>
                    <Td num mono color={r.monto < 0 ? NEON.red : '#cfe3f0'}>{m(r.monto)}</Td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </HudPanel>
      </div>

      {/* Fila: PPM + Arriendos + Seguros */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <HudPanel title="PPM" icon={<Landmark className="w-4 h-4" />} accent={NEON.cyan} code="// 1-1-07-02/03">
          <div className="p-4">
            <div className="flex gap-4 mb-2">
              <div><p className="text-[10px]" style={{ color: '#7c97ad' }}>Voluntario año</p>
                <p className="text-lg font-bold" style={{ color: NEON.cyan }}>{m(ppm.total_vol ?? 0)}</p></div>
              <div><p className="text-[10px]" style={{ color: '#7c97ad' }}>Obligatorio año</p>
                <p className="text-lg font-bold" style={{ color: '#cfe3f0' }}>{m(ppm.total_oblig ?? 0)}</p></div>
            </div>
            <SparkArea data={(ppm.serie ?? []).map((s: any) => s.voluntario)} color={NEON.cyan} width={300} height={48} />
            <table className="w-full text-xs mt-2">
              <thead><tr><Th>Mes</Th><Th num>Vol.</Th><Th num>Oblig.</Th></tr></thead>
              <tbody>
                {(ppm.serie ?? []).slice(-6).map((s: any, i: number) => (
                  <tr key={i}><Td color="#7c97ad">{s.label}</Td><Td num mono>{m(s.voluntario)}</Td>
                    <Td num mono color="#7c97ad">{m(s.obligatorio)}</Td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </HudPanel>

        <HudPanel title="Arriendo de Propiedades" icon={<Building2 className="w-4 h-4" />} accent={NEON.green} code="// 3-2-01-01"
                  right={<span className="text-[11px]" style={{ color: '#7c97ad' }}>Año {m(arr.total ?? 0)}</span>}>
          <div className="p-4">
            <SparkArea data={(arr.serie ?? []).map((s: any) => s.valor)} color={NEON.green} width={300} height={48} />
            <table className="w-full text-xs mt-2">
              <thead><tr><Th>Mes</Th><Th num>Ingreso</Th></tr></thead>
              <tbody>
                {(arr.serie ?? []).slice(-6).map((s: any, i: number) => (
                  <tr key={i}><Td color="#7c97ad">{s.label}</Td><Td num mono color={NEON.green}>{m(s.valor)}</Td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </HudPanel>

        <HudPanel title="Seguros" icon={<ShieldCheck className="w-4 h-4" />} accent={NEON.amber} code="// 1-1-08-03 / 4-2-04">
          <div className="p-4">
            <div className="flex gap-4 mb-3">
              <div><p className="text-[10px]" style={{ color: '#7c97ad' }}>Vigente (activo)</p>
                <p className="text-lg font-bold" style={{ color: NEON.amber }}>{m(seg.total_vigente ?? 0)}</p></div>
              <div><p className="text-[10px]" style={{ color: '#7c97ad' }}>Gasto año</p>
                <p className="text-lg font-bold" style={{ color: '#cfe3f0' }}>{m(seg.total_gasto ?? 0)}</p></div>
            </div>
            <table className="w-full text-xs">
              <thead><tr><Th>Cuenta</Th><Th num>Saldo</Th></tr></thead>
              <tbody>
                {(seg.items ?? []).map((it: any, i: number) => (
                  <tr key={i}><Td>{it.nombre}</Td><Td num mono>{m(it.saldo)}</Td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </HudPanel>
      </div>
    </div>
  )
}
