/**
 * Account Analysis Center
 * Four sub-tabs:
 *  1. Cuentas      — searchable account list with balances & variation
 *  2. Análisis     — per-account movement drill-down with running balance
 *  3. Anomalías    — Z-score outlier detection across all accounts
 *  4. Clasificación — financial_account_mapping editor (writes to local SQLite only)
 */
import { useEffect, useState, useRef, Fragment } from 'react'
import {
  Loader2, AlertTriangle, RefreshCw, Search,
  ChevronDown, ChevronRight, ChevronLeft,
  Edit3, Check, X,
} from 'lucide-react'
import { accountingApi } from '../../services/accounting-api'
import { OperacionPanel } from './OperacionPanel'

// ── Formatters ───────────────────────────────────────────────────────────────
function fmtM(v: number) {
  if (v == null || isNaN(v)) return '—'
  const abs = Math.abs(v)
  const prefix = v < 0 ? '-' : ''
  if (abs >= 1e9) return `${prefix}$${(abs / 1e9).toFixed(1)}B`
  if (abs >= 1e6) return `${prefix}$${(abs / 1e6).toFixed(1)}M`
  if (abs >= 1e3) return `${prefix}$${(abs / 1e3).toFixed(0)}K`
  return `${prefix}$${abs.toFixed(0)}`
}
function fmtPct(v: number | null) {
  if (v == null || isNaN(v)) return '—'
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}%`
}
function fmtDate(s: string) {
  if (!s) return '—'
  return s.substring(0, 10)
}
function fmtFull(v: number | undefined | null): string {
  if (v == null || isNaN(v) || v === 0) return '—'
  const n = Math.abs(Math.round(v)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return v < 0 ? '($ ' + n + ')' : '$ ' + n
}

// ── Types ────────────────────────────────────────────────────────────────────
type Tab = 'balance' | 'cuentas' | 'analisis' | 'anomalias' | 'clasificacion' | 'operacion'

// ── CuentasPanel ─────────────────────────────────────────────────────────────
function CuentasPanel({ onDrill }: { onDrill: (code: string, name: string) => void }) {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [sortKey, setSortKey] = useState<string>('saldo_actual')
  const [sortAsc, setSortAsc] = useState(false)
  const [viewMode, setViewMode] = useState<'flat' | 'grouped'>('flat')
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set())

  const load = async () => {
    setLoading(true); setError('')
    try { setData(await accountingApi.accountSummary(3)) }
    catch (e: any) { setError(e?.response?.data?.detail || 'Error al cargar cuentas.') }
    setLoading(false)
  }
  useEffect(() => { load() }, [])

  if (loading) return (
    <div className="flex items-center justify-center h-52 gap-3">
      <Loader2 className="w-5 h-5 text-accent-cyan animate-spin" />
      <span className="text-text-secondary text-sm">Cargando cuentas contables...</span>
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

  const accounts: any[] = data.accounts || []

  // Filter
  const filtered = accounts.filter(a =>
    !q || a.codigo?.toLowerCase().includes(q.toLowerCase()) ||
    a.nombre?.toLowerCase().includes(q.toLowerCase())
  )

  // Sort
  const sorted = [...filtered].sort((a, b) => {
    const va = a[sortKey] ?? 0
    const vb = b[sortKey] ?? 0
    if (typeof va === 'string') return sortAsc ? va.localeCompare(vb) : vb.localeCompare(va)
    return sortAsc ? va - vb : vb - va
  })

  const toggleSort = (key: string) => {
    if (sortKey === key) setSortAsc(a => !a)
    else { setSortKey(key); setSortAsc(false) }
  }
  const SortIcon = ({ k }: { k: string }) =>
    sortKey === k ? (sortAsc ? <ChevronDown className="w-3 h-3 inline ml-0.5" /> : <ChevronRight className="w-3 h-3 inline ml-0.5 rotate-90" />) : null

  return (
    <div className="space-y-3 animate-fade-in">
      {/* Summary */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: 'Total cuentas', val: data.total_accounts, raw: true },
          { label: 'Cuentas activas', val: data.active_accounts, raw: true },
          { label: 'Período analizado', val: data.periodo || '—', raw: true },
        ].map((k, i) => (
          <div key={i} className="bg-bg-card border border-bg-border rounded-xl p-3">
            <p className="text-[10px] text-text-muted uppercase tracking-widest mb-1">{k.label}</p>
            <p className="text-lg font-bold font-mono text-text-primary">{k.val}</p>
          </div>
        ))}
      </div>

      {/* Search + view toggle + refresh */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-muted" />
          <input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Buscar por código o nombre..."
            className="w-full bg-bg-card border border-bg-border rounded-lg pl-8 pr-4 py-2 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent-blue/40"
          />
        </div>
        {/* View toggle */}
        <div className="flex items-center rounded-lg border border-bg-border overflow-hidden text-[10px]">
          <button
            onClick={() => setViewMode('flat')}
            className={`px-3 py-2 transition-colors ${viewMode === 'flat' ? 'bg-accent-blue/20 text-accent-blue' : 'text-text-muted hover:text-text-secondary'}`}
          >☰ Lista</button>
          <button
            onClick={() => setViewMode('grouped')}
            className={`px-3 py-2 transition-colors ${viewMode === 'grouped' ? 'bg-accent-blue/20 text-accent-blue' : 'text-text-muted hover:text-text-secondary'}`}
          >⊞ Por Grupo</button>
        </div>
        <button onClick={load} className="flex items-center gap-1.5 text-text-muted text-xs hover:text-text-secondary px-2 py-2">
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* ── FLAT VIEW ─────────────────────────────────────────────────────── */}
      {viewMode === 'flat' && (
      <div className="bg-bg-card border border-bg-border rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-bg-elevated border-b border-bg-border">
              <tr>
                <th onClick={() => toggleSort('codigo')} className="cursor-pointer text-left px-4 py-2.5 text-text-muted font-medium hover:text-text-secondary">
                  Código <SortIcon k="codigo" />
                </th>
                <th onClick={() => toggleSort('nombre')} className="cursor-pointer text-left px-3 py-2.5 text-text-muted font-medium hover:text-text-secondary">
                  Cuenta <SortIcon k="nombre" />
                </th>
                <th onClick={() => toggleSort('tipo')} className="cursor-pointer text-left px-3 py-2.5 text-text-muted font-medium hover:text-text-secondary">
                  Tipo <SortIcon k="tipo" />
                </th>
                <th onClick={() => toggleSort('saldo_actual')} className="cursor-pointer text-right px-3 py-2.5 text-text-muted font-medium hover:text-text-secondary">
                  Saldo <SortIcon k="saldo_actual" />
                </th>
                <th onClick={() => toggleSort('variacion_pct')} className="cursor-pointer text-right px-3 py-2.5 text-text-muted font-medium hover:text-text-secondary">
                  Var % <SortIcon k="variacion_pct" />
                </th>
                <th onClick={() => toggleSort('movimientos')} className="cursor-pointer text-right px-3 py-2.5 text-text-muted font-medium hover:text-text-secondary">
                  Mov. <SortIcon k="movimientos" />
                </th>
                <th className="text-center px-3 py-2.5 text-text-muted font-medium">Detalle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-bg-border/30">
              {sorted.slice(0, 200).map((a: any) => (
                <tr key={a.codigo} className="hover:bg-bg-elevated/50 transition-colors">
                  <td className="px-4 py-2 font-mono text-text-disabled">{a.codigo}</td>
                  <td className="px-3 py-2 text-text-secondary max-w-xs truncate">{a.nombre}</td>
                  <td className="px-3 py-2">
                    <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                      a.tipo === 'Activo'    ? 'bg-accent-blue/10 text-accent-blue' :
                      a.tipo === 'Pasivo'   ? 'bg-amber-400/10 text-amber-400' :
                      a.tipo === 'Ingreso'  ? 'bg-accent-green/10 text-accent-green' :
                      a.tipo === 'Gasto'    ? 'bg-red-400/10 text-red-400' :
                      'bg-bg-elevated text-text-muted'
                    }`}>{a.tipo || '—'}</span>
                  </td>
                  <td className={`px-3 py-2 text-right font-mono font-semibold ${
                    a.saldo_actual > 0 ? 'text-text-primary' : a.saldo_actual < 0 ? 'text-red-400' : 'text-text-muted'
                  }`}>{fmtM(a.saldo_actual)}</td>
                  <td className={`px-3 py-2 text-right font-mono text-[11px] ${
                    (a.variacion_pct ?? 0) > 5 ? 'text-accent-green' :
                    (a.variacion_pct ?? 0) < -5 ? 'text-red-400' : 'text-text-muted'
                  }`}>{fmtPct(a.variacion_pct)}</td>
                  <td className="px-3 py-2 text-right text-text-muted">{a.movimientos ?? '—'}</td>
                  <td className="px-3 py-2 text-center">
                    <button onClick={() => onDrill(a.codigo, a.nombre)} className="text-[10px] text-accent-blue hover:underline">
                      Ver →
                    </button>
                  </td>
                </tr>
              ))}
              {sorted.length === 0 && (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-text-muted text-xs">Sin resultados</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {sorted.length > 200 && (
          <div className="px-4 py-2 border-t border-bg-border text-xs text-text-muted">
            Mostrando 200 de {sorted.length} cuentas. Usa el buscador para filtrar.
          </div>
        )}
      </div>
      )}

      {/* ── GROUPED VIEW ──────────────────────────────────────────────────── */}
      {viewMode === 'grouped' && (() => {
        // Build groups map from filtered accounts
        const groupMap = new Map<string, any[]>()
        sorted.forEach(a => {
          const grp = a.executive_group || a.grupo || '(Sin clasificar)'
          if (!groupMap.has(grp)) groupMap.set(grp, [])
          groupMap.get(grp)!.push(a)
        })
        // Sort groups by abs total desc
        const groups = Array.from(groupMap.entries())
          .map(([name, accts]) => ({
            name,
            accts: accts.sort((a: any, b: any) => Math.abs(b.saldo_actual) - Math.abs(a.saldo_actual)),
            total: accts.reduce((s: number, a: any) => s + (a.saldo_actual ?? 0), 0),
            tipo:  accts[0]?.tipo || '',
          }))
          .sort((a, b) => Math.abs(b.total) - Math.abs(a.total))

        const toggleGrp = (name: string) =>
          setExpandedGroups(prev => {
            const n = new Set(prev)
            n.has(name) ? n.delete(name) : n.add(name)
            return n
          })

        const typeColor = (t: string) =>
          t === 'Activo'    ? 'text-accent-blue' :
          t === 'Pasivo'    ? 'text-amber-400'   :
          t === 'Ingreso'   ? 'text-accent-green' :
          t === 'Gasto'     ? 'text-red-400'      : 'text-text-muted'

        return (
          <div className="bg-bg-card border border-bg-border rounded-xl overflow-hidden divide-y divide-bg-border/30">
            {/* Header */}
            <div className="grid grid-cols-[1fr_120px_60px_60px] px-3 py-2 bg-bg-elevated text-[10px] text-text-disabled uppercase tracking-widest">
              <span>Grupo / Cuenta</span>
              <span className="text-right">Saldo</span>
              <span className="text-right">Var %</span>
              <span className="text-center">Ver</span>
            </div>
            {groups.map(({ name, accts, total, tipo }) => {
              const open = expandedGroups.has(name)
              return (
                <Fragment key={name}>
                  {/* Group header row */}
                  <button
                    onClick={() => toggleGrp(name)}
                    className="w-full grid grid-cols-[1fr_120px_60px_60px] items-center px-3 py-2.5 bg-bg-elevated/60 hover:bg-bg-elevated transition-colors text-left"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="text-text-muted text-[10px] w-3 flex-shrink-0">{open ? '▼' : '▶'}</span>
                      <span className="font-semibold text-xs text-text-primary truncate">{name}</span>
                      <span className={`text-[9px] px-1 py-0.5 rounded bg-bg-card ${typeColor(tipo)} flex-shrink-0`}>
                        {tipo || '?'}
                      </span>
                      <span className="text-[9px] text-text-disabled flex-shrink-0">{accts.length} cta{accts.length !== 1 ? 's' : ''}</span>
                    </span>
                    <span className={`text-right font-mono font-bold text-xs ${total < 0 ? 'text-red-400' : 'text-text-primary'}`}>
                      {fmtM(total)}
                    </span>
                    <span className="text-right" />
                    <span className="text-center" />
                  </button>
                  {/* Account rows */}
                  {open && accts.map((a: any) => (
                    <div key={a.codigo} className="grid grid-cols-[1fr_120px_60px_60px] items-center px-3 py-1.5 hover:bg-bg-elevated/30 transition-colors border-t border-bg-border/20">
                      <span className="flex items-center gap-2 min-w-0 pl-5">
                        <span className="font-mono text-[10px] text-text-disabled flex-shrink-0">{a.codigo}</span>
                        <span className="text-[11px] text-text-secondary truncate">{a.nombre}</span>
                      </span>
                      <span className={`text-right font-mono text-[11px] ${a.saldo_actual < 0 ? 'text-red-400' : a.saldo_actual === 0 ? 'text-text-disabled' : 'text-text-primary'}`}>
                        {fmtM(a.saldo_actual)}
                      </span>
                      <span className={`text-right font-mono text-[10px] ${
                        (a.variacion_pct ?? 0) > 5 ? 'text-accent-green' :
                        (a.variacion_pct ?? 0) < -5 ? 'text-red-400' : 'text-text-disabled'}`}>
                        {fmtPct(a.variacion_pct)}
                      </span>
                      <span className="text-center">
                        <button onClick={() => onDrill(a.codigo, a.nombre)} className="text-[10px] text-accent-blue hover:underline">
                          Ver →
                        </button>
                      </span>
                    </div>
                  ))}
                  {/* Group total line when expanded */}
                  {open && accts.length > 1 && (
                    <div className="grid grid-cols-[1fr_120px_60px_60px] items-center px-3 py-1.5 bg-bg-elevated/30 border-t border-bg-border/40">
                      <span className="pl-5 text-[10px] text-text-disabled italic">Total {name}</span>
                      <span className={`text-right font-mono font-semibold text-[11px] ${total < 0 ? 'text-red-400' : 'text-text-primary'}`}>
                        {fmtM(total)}
                      </span>
                      <span /><span />
                    </div>
                  )}
                </Fragment>
              )
            })}
            {groups.length === 0 && (
              <div className="px-4 py-8 text-center text-text-muted text-xs">Sin resultados</div>
            )}
          </div>
        )
      })()}
    </div>
  )
}

// ── AnalisisPanel ─────────────────────────────────────────────────────────────
function AnalisisPanel({ initialCode, initialName }: { initialCode?: string; initialName?: string }) {
  const [code, setCode]       = useState(initialCode || '')
  const [name, setName]       = useState(initialName || '')
  const [data, setData]       = useState<any>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState('')
  const [page, setPage]       = useState(1)
  const [meses, setMeses]     = useState(6)
  const [searchQ, setSearchQ] = useState('')
  const [searchRes, setSearchRes] = useState<any[]>([])
  const [searching, setSearching] = useState(false)

  // If we arrive from drill-down, load immediately
  useEffect(() => {
    if (initialCode) { setCode(initialCode); setName(initialName || ''); loadMovements(initialCode, 1) }
  }, [initialCode])

  const loadMovements = async (c = code, p = page) => {
    if (!c) return
    setLoading(true); setError('')
    try {
      const raw = await accountingApi.accountMovements(c, meses, p, 50)
      // Normalize API field names → frontend field names
      const movs = (raw.movimientos || raw.movements || []).map((m: any) => ({
        ...m,
        fecha:          m.fecha ?? `${m.anio ?? '?'}-${String(m.mes ?? '?').padStart(2,'0')}`,
        saldo_acumulado: m.saldo_acumulado ?? m.saldo_acum ?? 0,
        glosa:          m.glosa || m.descripcion || '—',
      }))
      setData({
        ...raw,
        movements:         movs,
        saldo_actual:      raw.saldo_actual  ?? raw.saldo ?? 0,
        saldo_anterior:    raw.saldo_anterior ?? null,
        variacion_pct:     raw.variacion_pct  ?? null,
        total_movimientos: raw.total_movimientos ?? raw.total ?? 0,
        total_pages:       raw.total_pages ?? raw.pages ?? 1,
        account_name:      raw.account_name  ?? name,
        sin_movimientos:   raw.sin_movimientos ?? false,
        periodo_ampliado:  raw.periodo_ampliado ?? false,
        saldo_cwsal:       raw.saldo_cwsal ?? null,
        mensaje:           raw.mensaje ?? null,
        por_anio:          raw.por_anio ?? [],
        por_anio_total:    raw.por_anio_total ?? null,
        meses_solicitados: raw.meses_solicitados ?? meses,
      })
    }
    catch (e: any) { setError(e?.response?.data?.detail || 'Error al cargar movimientos.') }
    setLoading(false)
  }

  // Debounced search
  useEffect(() => {
    if (!searchQ || searchQ.length < 2) { setSearchRes([]); return }
    const t = setTimeout(async () => {
      setSearching(true)
      try { const r = await accountingApi.searchAccounts(searchQ, 20); setSearchRes(r.accounts || r) }
      catch { setSearchRes([]) }
      setSearching(false)
    }, 350)
    return () => clearTimeout(t)
  }, [searchQ])

  const selectAccount = (a: any) => {
    setCode(a.codigo || a.code); setName(a.nombre || a.name || '')
    setSearchQ(''); setSearchRes([]); setPage(1)
    setData(null)
    setTimeout(() => loadMovements(a.codigo || a.code, 1), 0)
  }

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Account picker */}
      <div className="bg-bg-card border border-bg-border rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-muted" />
            <input
              value={searchQ}
              onChange={e => setSearchQ(e.target.value)}
              placeholder="Buscar cuenta (código o nombre)..."
              className="w-full bg-bg-elevated border border-bg-border rounded-lg pl-8 pr-4 py-2 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent-blue/40"
            />
            {searching && <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-3 h-3 text-text-muted animate-spin" />}
          </div>
          <select
            value={meses}
            onChange={e => setMeses(+e.target.value)}
            className="bg-bg-elevated border border-bg-border rounded-lg px-2 py-2 text-xs text-text-secondary focus:outline-none"
          >
            {[3, 6, 12, 24].map(m => <option key={m} value={m}>{m} meses</option>)}
          </select>
          <button
            onClick={() => { setPage(1); loadMovements(code, 1) }}
            disabled={!code}
            className="bg-accent-blue/10 border border-accent-blue/20 text-accent-blue text-xs px-3 py-2 rounded-lg hover:bg-accent-blue/20 disabled:opacity-40"
          >
            Cargar
          </button>
        </div>

        {/* Autocomplete dropdown */}
        {searchRes.length > 0 && (
          <div className="border border-bg-border rounded-lg overflow-hidden">
            {searchRes.map((a: any, i: number) => (
              <button
                key={i}
                onClick={() => selectAccount(a)}
                className="w-full flex items-center gap-3 px-4 py-2 hover:bg-bg-elevated text-left border-b border-bg-border/30 last:border-0"
              >
                <span className="font-mono text-text-disabled text-xs w-20 flex-shrink-0">{a.codigo || a.code}</span>
                <span className="text-xs text-text-secondary truncate">{a.nombre || a.name}</span>
                <span className="ml-auto text-[10px] text-text-muted">{a.tipo}</span>
              </button>
            ))}
          </div>
        )}

        {/* Selected account badge */}
        {code && (
          <div className="flex items-center gap-2 text-xs">
            <span className="font-mono text-accent-cyan bg-accent-cyan/10 border border-accent-cyan/20 px-2 py-1 rounded">{code}</span>
            <span className="text-text-secondary">{name}</span>
          </div>
        )}
      </div>

      {/* Loading / error */}
      {loading && (
        <div className="flex items-center justify-center h-32 gap-3">
          <Loader2 className="w-4 h-4 text-accent-cyan animate-spin" />
          <span className="text-text-secondary text-sm">Cargando movimientos...</span>
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 px-4 py-3 bg-red-500/5 border border-red-500/20 rounded-xl text-xs text-red-400">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" /> {error}
        </div>
      )}

      {!loading && !error && data && (
        <div className="space-y-3">

          {/* Notice: extended period fallback */}
          {data.periodo_ampliado && (
            <div className="flex items-start gap-2 px-3 py-2.5 bg-accent-blue/5 border border-accent-blue/20 rounded-lg text-xs text-accent-blue">
              <span className="flex-shrink-0 mt-0.5">ℹ</span>
              <span>
                Sin movimientos en los últimos {data.meses_solicitados} meses.
                Mostrando <strong>historial completo</strong> de la cuenta.
              </span>
            </div>
          )}

          {/* Notice: no movements at all */}
          {data.sin_movimientos && (
            <div className="flex items-start gap-2 px-3 py-2.5 bg-amber-500/5 border border-amber-400/20 rounded-lg text-xs text-amber-400">
              <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
              <span>
                Esta cuenta no tiene movimientos en CWMOVIM.
                {data.saldo_cwsal != null && (
                  <> Saldo según CWSalDetCta: <strong className="font-mono">{fmtM(data.saldo_cwsal)}</strong></>
                )}
              </span>
            </div>
          )}

          {/* Summary row */}
          <div className="grid grid-cols-4 gap-3">
            {[
              { label: 'Saldo Actual',   val: data.saldo_cwsal != null && data.sin_movimientos ? fmtM(data.saldo_cwsal) : fmtM(data.saldo_actual), color: 'text-text-primary' },
              { label: 'Saldo Anterior', val: data.saldo_anterior != null ? fmtM(data.saldo_anterior) : '—', color: 'text-text-secondary' },
              { label: 'Variación',      val: data.variacion_pct != null ? fmtPct(data.variacion_pct) : '—', color: (data.variacion_pct ?? 0) >= 0 ? 'text-accent-green' : 'text-red-400' },
              { label: 'Movimientos',    val: data.total_movimientos ?? '—', color: 'text-text-primary' },
            ].map((k, i) => (
              <div key={i} className="bg-bg-card border border-bg-border rounded-xl p-3">
                <p className="text-[10px] text-text-muted uppercase tracking-widest mb-1">{k.label}</p>
                <p className={`text-base font-bold font-mono ${k.color}`}>{k.val}</p>
              </div>
            ))}
          </div>

          {/* ── Yearly summary table ─────────────────────────────────────────── */}
          {data.por_anio && data.por_anio.length > 0 && (
            <div className="bg-bg-card border border-bg-border rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-bg-border flex items-center justify-between">
                <h3 className="text-sm font-semibold text-text-primary">Saldo por Año</h3>
                <span className="text-[10px] text-text-muted">Últimos {data.por_anio.length} años · acumulado desde {data.por_anio[data.por_anio.length - 1]?.anio}</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-bg-elevated border-b border-bg-border">
                    <tr>
                      <th className="text-left px-4 py-2.5 text-text-muted font-medium w-20">Año</th>
                      <th className="text-right px-3 py-2.5 text-text-muted font-medium">Debe</th>
                      <th className="text-right px-3 py-2.5 text-text-muted font-medium">Haber</th>
                      <th className="text-right px-3 py-2.5 text-text-muted font-medium">Neto del Año</th>
                      <th className="text-right px-4 py-2.5 text-text-muted font-medium">Saldo Acumulado</th>
                      <th className="text-right px-3 py-2.5 text-text-muted font-medium">Movs.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-bg-border/30">
                    {data.por_anio.map((r: any) => (
                      <tr key={r.anio} className="hover:bg-bg-elevated/40 transition-colors">
                        <td className="px-4 py-2.5 font-bold text-text-primary">{r.anio}</td>
                        <td className="px-3 py-2.5 text-right font-mono text-text-secondary">{fmtM(r.debe)}</td>
                        <td className="px-3 py-2.5 text-right font-mono text-text-secondary">{fmtM(r.haber)}</td>
                        <td className={`px-3 py-2.5 text-right font-mono font-semibold ${r.neto >= 0 ? 'text-text-primary' : 'text-red-400'}`}>
                          {fmtM(r.neto)}
                        </td>
                        <td className={`px-4 py-2.5 text-right font-mono font-bold ${r.saldo_acum >= 0 ? 'text-accent-blue' : 'text-red-400'}`}>
                          {fmtM(r.saldo_acum)}
                        </td>
                        <td className="px-3 py-2.5 text-right text-text-disabled">{r.n_mov}</td>
                      </tr>
                    ))}
                    {/* Total row */}
                    {data.por_anio_total && (
                      <tr className="bg-bg-elevated border-t-2 border-accent-purple/30">
                        <td className="px-4 py-2.5 font-bold text-text-primary text-[11px] uppercase tracking-wide">Total</td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-text-primary">{fmtM(data.por_anio_total.debe)}</td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-text-primary">{fmtM(data.por_anio_total.haber)}</td>
                        <td className={`px-3 py-2.5 text-right font-mono font-bold ${data.por_anio_total.neto >= 0 ? 'text-text-primary' : 'text-red-400'}`}>
                          {fmtM(data.por_anio_total.neto)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold text-accent-blue">
                          {fmtM(data.por_anio.length > 0 ? data.por_anio[0].saldo_acum : 0)}
                        </td>
                        <td className="px-3 py-2.5 text-right text-text-disabled">
                          {data.por_anio.reduce((s: number, r: any) => s + r.n_mov, 0)}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Movements table */}
          <div className="bg-bg-card border border-bg-border rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-bg-border flex items-center justify-between">
              <h3 className="text-sm font-semibold text-text-primary">
                Movimientos — {data.account_name || code}
                {data.periodo_ampliado && (
                  <span className="ml-2 text-[10px] font-normal text-accent-blue bg-accent-blue/10 px-1.5 py-0.5 rounded">Historial completo</span>
                )}
              </h3>
              <span className="text-[10px] text-text-muted">{data.total_movimientos} movimientos · página {data.page}/{data.total_pages}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-bg-elevated border-b border-bg-border">
                  <tr>
                    <th className="text-left px-4 py-2.5 text-text-muted font-medium">Fecha</th>
                    <th className="text-left px-3 py-2.5 text-text-muted font-medium">Período</th>
                    <th className="text-left px-3 py-2.5 text-text-muted font-medium">Glosa</th>
                    <th className="text-right px-3 py-2.5 text-text-muted font-medium">Debe</th>
                    <th className="text-right px-3 py-2.5 text-text-muted font-medium">Haber</th>
                    <th className="text-right px-4 py-2.5 text-text-muted font-medium">Saldo Acum.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-bg-border/30">
                  {(data.movements || []).map((m: any, i: number) => (
                    <tr key={i} className="hover:bg-bg-elevated/50">
                      <td className="px-4 py-2 text-text-muted">{fmtDate(m.fecha)}</td>
                      <td className="px-3 py-2 font-mono text-text-disabled">{m.periodo}</td>
                      <td className="px-3 py-2 text-text-secondary max-w-xs truncate">{m.glosa || m.descripcion || '—'}</td>
                      <td className="px-3 py-2 text-right font-mono text-text-secondary">{m.debe > 0 ? fmtM(m.debe) : '—'}</td>
                      <td className="px-3 py-2 text-right font-mono text-text-secondary">{m.haber > 0 ? fmtM(m.haber) : '—'}</td>
                      <td className={`px-4 py-2 text-right font-mono font-semibold ${
                        (m.saldo_acumulado ?? 0) >= 0 ? 'text-text-primary' : 'text-red-400'
                      }`}>{fmtM(m.saldo_acumulado)}</td>
                    </tr>
                  ))}
                  {(!data.movements || data.movements.length === 0) && (
                    <tr><td colSpan={6} className="px-4 py-8 text-center text-text-muted">Sin movimientos en el período</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            {/* Pagination */}
            {data.total_pages > 1 && (
              <div className="flex items-center justify-center gap-3 px-4 py-3 border-t border-bg-border">
                <button
                  onClick={() => { const p = Math.max(1, page - 1); setPage(p); loadMovements(code, p) }}
                  disabled={page <= 1}
                  className="flex items-center gap-1 text-xs text-text-muted hover:text-text-secondary disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" /> Anterior
                </button>
                <span className="text-xs text-text-muted">{page} / {data.total_pages}</span>
                <button
                  onClick={() => { const p = Math.min(data.total_pages, page + 1); setPage(p); loadMovements(code, p) }}
                  disabled={page >= data.total_pages}
                  className="flex items-center gap-1 text-xs text-text-muted hover:text-text-secondary disabled:opacity-40"
                >
                  Siguiente <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {!loading && !error && !data && !code && (
        <div className="flex flex-col items-center justify-center h-40 gap-2 text-center">
          <Search className="w-8 h-8 text-text-disabled" />
          <p className="text-text-muted text-sm">Busca una cuenta para ver sus movimientos</p>
          <p className="text-text-disabled text-xs">Usa el campo de búsqueda o llega aquí desde la pestaña Cuentas</p>
        </div>
      )}
    </div>
  )
}

// ── AnomaliasPanel ────────────────────────────────────────────────────────────
function AnomaliasPanel({ onDrill }: { onDrill: (code: string, name: string) => void }) {
  const [data, setData]       = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError]     = useState('')
  const [periodos, setPeriodos] = useState(6)

  const load = async () => {
    setLoading(true); setError('')
    try { setData(await accountingApi.anomalies(periodos)) }
    catch (e: any) { setError(e?.response?.data?.detail || 'Error al detectar anomalías.') }
    setLoading(false)
  }
  useEffect(() => { load() }, [periodos])

  const SEVERITY_STYLES: Record<string, string> = {
    high:   'bg-red-500/10 border-red-500/30 text-red-400',
    medium: 'bg-amber-400/10 border-amber-400/30 text-amber-400',
    low:    'bg-accent-blue/10 border-accent-blue/30 text-accent-blue',
  }

  if (loading) return (
    <div className="flex items-center justify-center h-52 gap-3">
      <Loader2 className="w-5 h-5 text-amber-400 animate-spin" />
      <span className="text-text-secondary text-sm">Analizando anomalías estadísticas...</span>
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

  const anomalies: any[] = data.anomalies || data.anomalias || []

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Controls */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="text-xs text-text-muted">Períodos:</span>
          {[3, 6, 12].map(p => (
            <button
              key={p}
              onClick={() => setPeriodos(p)}
              className={`text-xs px-2.5 py-1 rounded-lg border transition-all ${
                periodos === p
                  ? 'bg-accent-amber/10 border-accent-amber/30 text-amber-400'
                  : 'border-bg-border text-text-muted hover:text-text-secondary'
              }`}
            >{p}m</button>
          ))}
        </div>
        <div className="flex items-center gap-4 text-xs text-text-muted">
          <span>Total detectadas: <strong className="text-text-primary">{anomalies.length}</strong></span>
          <button onClick={load} className="flex items-center gap-1 hover:text-text-secondary">
            <RefreshCw className="w-3.5 h-3.5" /> Actualizar
          </button>
        </div>
      </div>

      {/* Summary badges */}
      {data.resumen && (
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: 'Alta severidad',   val: data.resumen.high   || 0, color: 'text-red-400' },
            { label: 'Media severidad',  val: data.resumen.medium || 0, color: 'text-amber-400' },
            { label: 'Baja severidad',   val: data.resumen.low    || 0, color: 'text-accent-blue' },
          ].map((k, i) => (
            <div key={i} className="bg-bg-card border border-bg-border rounded-xl p-3 text-center">
              <p className="text-[10px] text-text-muted mb-1">{k.label}</p>
              <p className={`text-xl font-bold font-mono ${k.color}`}>{k.val}</p>
            </div>
          ))}
        </div>
      )}

      {/* Anomaly list */}
      {anomalies.length === 0 ? (
        <div className="flex flex-col items-center justify-center h-40 gap-2">
          <Check className="w-8 h-8 text-accent-green" />
          <p className="text-text-secondary text-sm">No se detectaron anomalías estadísticas</p>
          <p className="text-text-disabled text-xs">Todos los movimientos están dentro del rango esperado (3σ)</p>
        </div>
      ) : (
        <div className="space-y-2">
          {anomalies.map((a: any, i: number) => {
            const sev = a.severity || a.severidad || 'medium'
            return (
              <div key={i} className={`border rounded-xl p-4 ${SEVERITY_STYLES[sev] || SEVERITY_STYLES.medium}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-mono text-[11px] opacity-70">{a.codigo || a.account_code}</span>
                      <span className="text-xs font-semibold truncate">{a.nombre || a.account_name}</span>
                    </div>
                    <p className="text-[11px] opacity-80">{a.descripcion || a.description}</p>
                    <div className="flex items-center gap-4 mt-1.5 text-[10px] opacity-60">
                      {a.periodo && <span>Período: {a.periodo}</span>}
                      {a.zscore != null && <span>Z-score: {a.zscore?.toFixed(2)}</span>}
                      {a.monto != null && <span>Monto: {fmtM(a.monto)}</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <span className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded border ${SEVERITY_STYLES[sev]}`}>
                      {sev === 'high' ? 'ALTA' : sev === 'medium' ? 'MEDIA' : 'BAJA'}
                    </span>
                    <button
                      onClick={() => onDrill(a.codigo || a.account_code, a.nombre || a.account_name || '')}
                      className="text-[10px] opacity-70 hover:opacity-100 hover:underline"
                    >
                      Ver →
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ── ClasificacionPanel ────────────────────────────────────────────────────────
function ClasificacionPanel() {
  const [data, setData]         = useState<any[]>([])
  const [loading, setLoading]   = useState(true)
  const [syncing, setSyncing]   = useState(false)
  const [error, setError]       = useState('')
  const [q, setQ]               = useState('')
  const [editRow, setEditRow]   = useState<string | null>(null)
  const [editVals, setEditVals] = useState<Record<string, any>>({})
  const [saving, setSaving]     = useState(false)
  const [filterType,  setFilterType]  = useState('')
  const [filterGroup, setFilterGroup] = useState('')

  const load = async () => {
    setLoading(true); setError('')
    try {
      const r = await accountingApi.getMapping(filterType || undefined)
      setData(r.accounts || r.mappings || r.mapping || r || [])
    } catch (e: any) { setError(e?.response?.data?.detail || 'Error al cargar clasificación.') }
    setLoading(false)
  }
  useEffect(() => { load() }, [filterType])

  const handleSync = async (force = false) => {
    setSyncing(true)
    try {
      await accountingApi.syncMapping(force)
      await load()
    } catch (e: any) { setError(e?.response?.data?.detail || 'Error al sincronizar.') }
    setSyncing(false)
  }

  const startEdit = (row: any) => {
    setEditRow(row.account_code || row.codigo)
    setEditVals({
      financial_type:  row.financial_type  || '',
      current_flag:    row.current_flag    || '',
      executive_group: row.executive_group || '',
      cashflow_type:   row.cashflow_type   || '',
      ebitda_flag:     row.ebitda_flag     ?? false,
    })
  }

  const saveEdit = async (code: string) => {
    setSaving(true)
    try {
      await accountingApi.updateMapping(code, editVals)
      setEditRow(null)
      await load()
    } catch (e: any) { setError(e?.response?.data?.detail || 'Error al guardar.') }
    setSaving(false)
  }

  // All unique groups from loaded data, sorted
  const allGroups = Array.from(new Set(
    data.map(a => a.executive_group || '').filter(Boolean)
  )).sort()

  const filtered = data.filter(a => {
    const cod = (a.account_code || a.codigo || '').toLowerCase()
    const nom = (a.account_name  || a.nombre  || '').toLowerCase()
    const grp = (a.executive_group || '')
    const matchQ = !q || cod.includes(q.toLowerCase()) || nom.includes(q.toLowerCase()) || grp.toLowerCase().includes(q.toLowerCase())
    const matchGrp = !filterGroup || grp === filterGroup
    return matchQ && matchGrp
  })

  if (loading) return (
    <div className="flex items-center justify-center h-52 gap-3">
      <Loader2 className="w-5 h-5 text-accent-purple animate-spin" />
      <span className="text-text-secondary text-sm">Cargando clasificación de cuentas...</span>
    </div>
  )

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-text-muted bg-bg-card border border-bg-border rounded-lg px-3 py-2">
          <span className="w-1.5 h-1.5 rounded-full bg-accent-green" />
          Clasificación local (SQLite) — no modifica Softland ERP
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => handleSync(false)}
            disabled={syncing}
            className="flex items-center gap-1.5 text-xs text-text-muted hover:text-text-secondary border border-bg-border rounded-lg px-3 py-1.5"
          >
            {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Sincronizar ERP
          </button>
          <button
            onClick={() => handleSync(true)}
            disabled={syncing}
            className="flex items-center gap-1.5 text-xs text-accent-amber hover:text-amber-300 border border-amber-400/30 rounded-lg px-3 py-1.5"
          >
            Forzar re-sync
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 px-4 py-2 bg-red-500/5 border border-red-500/20 rounded-lg text-xs text-red-400">
          <AlertTriangle className="w-4 h-4" /> {error}
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-muted" />
          <input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Filtrar por código, nombre o grupo..."
            className="w-full bg-bg-card border border-bg-border rounded-lg pl-8 pr-4 py-2 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent-blue/40"
          />
        </div>
        <select
          value={filterType}
          onChange={e => { setFilterType(e.target.value); setFilterGroup('') }}
          className="bg-bg-card border border-bg-border rounded-lg px-2 py-2 text-xs text-text-secondary focus:outline-none"
        >
          <option value="">Todos los tipos</option>
          <option value="Activo">Activo</option>
          <option value="Pasivo">Pasivo</option>
          <option value="Patrimonio">Patrimonio</option>
          <option value="Ingreso">Ingreso</option>
          <option value="Gasto">Gasto</option>
        </select>
        <select
          value={filterGroup}
          onChange={e => setFilterGroup(e.target.value)}
          className="bg-bg-card border border-bg-border rounded-lg px-2 py-2 text-xs text-text-secondary focus:outline-none max-w-[220px]"
        >
          <option value="">Todos los grupos</option>
          {allGroups.map(g => <option key={g} value={g}>{g}</option>)}
        </select>
        {(filterGroup || filterType || q) && (
          <button
            onClick={() => { setQ(''); setFilterType(''); setFilterGroup('') }}
            className="text-[10px] text-text-muted hover:text-red-400 border border-bg-border rounded-lg px-2 py-2 flex items-center gap-1"
          >
            <X className="w-3 h-3" /> Limpiar
          </button>
        )}
        {filtered.length > 0 && (
          <span className="text-[10px] text-text-disabled ml-auto">
            {filtered.length} cuenta{filtered.length !== 1 ? 's' : ''}
          </span>
        )}
      </div>

      {/* Table */}
      <div className="bg-bg-card border border-bg-border rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-bg-elevated border-b border-bg-border">
              <tr>
                <th className="text-left px-4 py-2.5 text-text-muted font-medium">Código</th>
                <th className="text-left px-3 py-2.5 text-text-muted font-medium">Cuenta</th>
                <th className="text-left px-3 py-2.5 text-text-muted font-medium">Tipo Financiero</th>
                <th className="text-left px-3 py-2.5 text-text-muted font-medium">Corriente</th>
                <th className="text-left px-3 py-2.5 font-medium">
                  <span className={filterGroup ? 'text-accent-amber' : 'text-text-muted'}>
                    Grupo Ejecutivo {filterGroup && `(${filterGroup})`}
                  </span>
                </th>
                <th className="text-left px-3 py-2.5 text-text-muted font-medium">Flujo de Caja</th>
                <th className="text-center px-3 py-2.5 text-text-muted font-medium">EBITDA</th>
                <th className="text-center px-3 py-2.5 text-text-muted font-medium">Auto</th>
                <th className="text-center px-3 py-2.5 text-text-muted font-medium">Editar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-bg-border/30">
              {filtered.slice(0, 300).map((a: any) => {
                const cod = a.account_code || a.codigo
                const isEditing = editRow === cod
                return (
                  <tr key={cod} className={`transition-colors ${isEditing ? 'bg-accent-blue/5' : 'hover:bg-bg-elevated/50'}`}>
                    <td className="px-4 py-2 font-mono text-text-disabled">{cod}</td>
                    <td className="px-3 py-2 text-text-secondary max-w-[180px] truncate">{a.account_name || a.nombre}</td>

                    {isEditing ? (
                      <>
                        <td className="px-3 py-1">
                          <select
                            value={editVals.financial_type}
                            onChange={e => setEditVals(v => ({ ...v, financial_type: e.target.value }))}
                            className="bg-bg-elevated border border-accent-blue/30 rounded px-1 py-0.5 text-xs text-text-primary w-full focus:outline-none"
                          >
                            <option value="">—</option>
                            {['Activo','Pasivo','Patrimonio','Ingreso','Gasto'].map(t => <option key={t}>{t}</option>)}
                          </select>
                        </td>
                        <td className="px-3 py-1">
                          <select
                            value={editVals.current_flag}
                            onChange={e => setEditVals(v => ({ ...v, current_flag: e.target.value }))}
                            className="bg-bg-elevated border border-accent-blue/30 rounded px-1 py-0.5 text-xs text-text-primary w-full focus:outline-none"
                          >
                            <option value="">—</option>
                            <option>Corriente</option>
                            <option>No Corriente</option>
                          </select>
                        </td>
                        <td className="px-3 py-1">
                          <input
                            value={editVals.executive_group}
                            onChange={e => setEditVals(v => ({ ...v, executive_group: e.target.value }))}
                            className="bg-bg-elevated border border-accent-blue/30 rounded px-1 py-0.5 text-xs text-text-primary w-full focus:outline-none"
                            placeholder="Ej: Caja y Bancos"
                          />
                        </td>
                        <td className="px-3 py-1">
                          <select
                            value={editVals.cashflow_type}
                            onChange={e => setEditVals(v => ({ ...v, cashflow_type: e.target.value }))}
                            className="bg-bg-elevated border border-accent-blue/30 rounded px-1 py-0.5 text-xs text-text-primary w-full focus:outline-none"
                          >
                            <option value="">—</option>
                            <option>Operación</option>
                            <option>Inversión</option>
                            <option>Financiamiento</option>
                          </select>
                        </td>
                        <td className="px-3 py-2 text-center">
                          <input
                            type="checkbox"
                            checked={!!editVals.ebitda_flag}
                            onChange={e => setEditVals(v => ({ ...v, ebitda_flag: e.target.checked }))}
                            className="accent-accent-green"
                          />
                        </td>
                        <td className="px-3 py-2 text-center text-text-disabled">—</td>
                        <td className="px-3 py-2 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              onClick={() => saveEdit(cod)}
                              disabled={saving}
                              className="text-accent-green hover:text-accent-green/80"
                            >
                              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                            </button>
                            <button onClick={() => setEditRow(null)} className="text-red-400 hover:text-red-300">
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="px-3 py-2">
                          <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                            a.financial_type === 'Activo'     ? 'bg-accent-blue/10 text-accent-blue' :
                            a.financial_type === 'Pasivo'    ? 'bg-amber-400/10 text-amber-400' :
                            a.financial_type === 'Patrimonio'? 'bg-accent-green/10 text-accent-green' :
                            a.financial_type === 'Ingreso'   ? 'bg-cyan-400/10 text-cyan-400' :
                            a.financial_type === 'Gasto'     ? 'bg-red-400/10 text-red-400' :
                            'bg-bg-elevated text-text-muted'
                          }`}>{a.financial_type || '—'}</span>
                        </td>
                        <td className="px-3 py-2 text-text-muted">{a.current_flag || '—'}</td>
                        <td className="px-3 py-2">
                          <span className={`${filterGroup && a.executive_group === filterGroup
                            ? 'text-accent-amber font-medium'
                            : 'text-text-secondary'}`}>
                            {a.executive_group || '—'}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-text-muted">{a.cashflow_type || '—'}</td>
                        <td className="px-3 py-2 text-center">
                          {a.ebitda_flag ? <span className="text-accent-green text-xs">✓</span> : <span className="text-text-disabled">—</span>}
                        </td>
                        <td className="px-3 py-2 text-center">
                          {a.auto_classified
                            ? <span className="text-[10px] text-text-disabled bg-bg-elevated px-1 rounded">auto</span>
                            : <span className="text-[10px] text-accent-cyan bg-accent-cyan/10 px-1 rounded">manual</span>
                          }
                        </td>
                        <td className="px-3 py-2 text-center">
                          <button onClick={() => startEdit(a)} className="text-text-muted hover:text-accent-blue">
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </>
                    )}
                  </tr>
                )
              })}
              {filtered.length === 0 && (
                <tr><td colSpan={9} className="px-4 py-8 text-center text-text-muted">Sin cuentas — haz clic en "Sincronizar ERP" para cargar</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {filtered.length > 300 && (
          <div className="px-4 py-2 border-t border-bg-border text-xs text-text-muted">
            Mostrando 300 de {filtered.length} registros. Usa los filtros para reducir resultados.
          </div>
        )}
      </div>
    </div>
  )
}

// ── BalancePanel ──────────────────────────────────────────────────────────────
const MONTHS_SHORT = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic']
const CURRENT_YEAR = new Date().getFullYear()

function BalancePanel({ onDrill }: { onDrill: (code: string, name: string) => void }) {
  // ── Core state ───────────────────────────────────────────────────────────
  const [data,     setData]     = useState<any>(null)   // single-period balance
  const [compData, setCompData] = useState<any>(null)   // multi-year comparison
  const [loading,  setLoading]  = useState(true)
  const [error,    setError]    = useState('')
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [view,     setView]     = useState<'balance' | 'resultado'>('balance')
  const [resyncing, setResyncing] = useState(false)

  // ── Date-filter state ────────────────────────────────────────────────────
  const [availYears,     setAvailYears]     = useState<number[]>([])
  const [selectedYears,  setSelectedYears]  = useState<number[]>([])   // [] = latest
  const [selectedMonth,  setSelectedMonth]  = useState<number | null>(null) // null = Dic/cierre

  // ── Derived: comparison mode when 2+ years selected ──────────────────────
  const isComparison = selectedYears.length >= 2

  // ── Load available years once ─────────────────────────────────────────────
  useEffect(() => {
    accountingApi.availablePeriods()
      .then((r: any) => {
        if (r.years?.length) {
          setAvailYears(r.years)
        } else {
          // Fallback: 2020 → current year
          const fb: number[] = []
          for (let y = 2020; y <= CURRENT_YEAR; y++) fb.push(y)
          setAvailYears(fb)
        }
      })
      .catch(() => {
        const fb: number[] = []
        for (let y = 2020; y <= CURRENT_YEAR; y++) fb.push(y)
        setAvailYears(fb)
      })
  }, [])

  // ── Load balance data ─────────────────────────────────────────────────────
  const load = async (resync = false) => {
    setLoading(true); setError('')
    try {
      if (isComparison) {
        // Multi-year comparison
        const r = await accountingApi.balanceComparison(selectedYears, selectedMonth ?? undefined)
        setCompData(r)
        setData(null)
      } else {
        // Single period
        const year  = selectedYears[0] ?? undefined
        const month = selectedMonth   ?? undefined
        const r = await accountingApi.balanceClasificado(resync, year, month)
        setData(r)
        setCompData(null)
      }
    } catch (e: any) {
      setError(e?.response?.data?.detail || 'Error al cargar balance.')
    }
    setLoading(false)
  }

  // Re-load when date filter changes
  const isFirstRender = useRef(true)
  useEffect(() => {
    if (isFirstRender.current) { isFirstRender.current = false; return }
    load()
  }, [selectedYears, selectedMonth]) // eslint-disable-line react-hooks/exhaustive-deps

  // Initial load
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const handleResync = async () => {
    setResyncing(true)
    await load(true)
    setResyncing(false)
  }

  // ── Year pill toggle (max 3) ──────────────────────────────────────────────
  const toggleYear = (y: number) => {
    setSelectedYears(prev => {
      if (prev.includes(y)) return prev.filter(x => x !== y)
      if (prev.length >= 3) return [...prev.slice(1), y]   // drop oldest, add new
      return [...prev, y]
    })
  }

  const toggle = (key: string) => {
    if (!key) return
    setExpanded(prev => { const n = new Set(prev); n.has(key) ? n.delete(key) : n.add(key); return n })
  }

  const expandAll = () => {
    const src = data || compData?.snapshots?.[0]
    if (!src) return
    const keys = new Set<string>(['ACTIVOS', 'PASIVOS_PAT', 'AC', 'AFC', 'PC', 'PLP', 'PAT', 'ING', 'GAS'])
    const addGrp = (section: any, prefix: string) =>
      section?.grupos?.forEach((g: any) => keys.add(`${prefix}_${g.nombre}`))
    addGrp(src.activo?.corriente,    'AC')
    addGrp(src.activo?.no_corriente, 'AFC')
    addGrp(src.pasivo?.corriente,    'PC')
    addGrp(src.pasivo?.no_corriente, 'PLP')
    addGrp(src.patrimonio,           'PAT')
    addGrp(src.estado_resultado?.ingresos, 'ING')
    addGrp(src.estado_resultado?.gastos,   'GAS')
    setExpanded(keys)
  }

  // ── Row renderer ──────────────────────────────────────────────────────────
  const renderRow = ({
    expandKey, label, saldo, level = 0,
    canExpand = false, isTotal = false, isGrandTotal = false, codigo,
  }: {
    expandKey: string; label: string; saldo?: number; level?: number
    canExpand?: boolean; isTotal?: boolean; isGrandTotal?: boolean; codigo?: string
  }) => {
    const open = expanded.has(expandKey)
    const pad  = [12, 24, 40, 56][Math.min(level, 3)]
    const bg =
      isGrandTotal   ? 'bg-bg-elevated border-t-2 border-accent-purple/40 text-text-primary font-bold' :
      level === 0    ? 'bg-slate-900/90 text-white font-bold' :
      level === 1 && isTotal  ? 'bg-bg-elevated border-t border-bg-border text-text-secondary font-semibold' :
      level === 1    ? 'bg-bg-elevated border-l-2 border-accent-purple/50 text-text-primary font-semibold' :
      level === 2    ? 'bg-bg-card/40 text-text-secondary' :
                       'text-text-muted'
    const sz = level <= 1 ? 'text-xs' : 'text-[11px]'

    return (
      <div
        className={`flex items-center gap-1 py-[5px] border-b border-bg-border/20 ${bg} ${canExpand ? 'cursor-pointer hover:opacity-80 select-none' : ''}`}
        style={{ paddingLeft: pad, paddingRight: 12 }}
        onClick={canExpand ? () => toggle(expandKey) : undefined}
      >
        <span className={`w-3.5 flex-shrink-0 ${sz} opacity-60`}>
          {canExpand ? (open ? '▾' : '▸') : level === 3 ? '·' : ''}
        </span>
        <span className={`flex-1 min-w-0 truncate ${sz}`}>{label}</span>
        {saldo !== undefined && (
          <span className={`font-mono flex-shrink-0 tabular-nums ${sz} ${
            !isTotal && !isGrandTotal && saldo < 0 ? 'text-red-400' : ''
          }`}>{fmtFull(saldo)}</span>
        )}
        {codigo && (
          <button
            onClick={e => { e.stopPropagation(); onDrill(codigo, label) }}
            className="text-[9px] text-accent-purple/50 hover:text-accent-purple ml-1 flex-shrink-0"
            title="Ver movimientos de esta cuenta"
          >↗</button>
        )}
      </div>
    )
  }

  // ── Group + account renderer ───────────────────────────────────────────────
  const renderGroups = (section: any, sectionKey: string, groupLevel = 2) => {
    if (!section?.grupos || !expanded.has(sectionKey)) return null
    return (section.grupos as any[]).map((g: any) => {
      const gKey  = `${sectionKey}_${g.nombre}`
      const gOpen = expanded.has(gKey)
      return (
        <Fragment key={gKey}>
          {renderRow({ expandKey: gKey, label: g.nombre, saldo: g.total, level: groupLevel, canExpand: (g.cuentas?.length ?? 0) > 0 })}
          {gOpen && (g.cuentas as any[] ?? []).map((c: any) => (
            <Fragment key={c.codigo}>
              {renderRow({ expandKey: `${gKey}_${c.codigo}`, label: `${c.codigo}  ${c.nombre}`, saldo: c.saldo, level: groupLevel + 1, codigo: c.codigo })}
            </Fragment>
          ))}
        </Fragment>
      )
    })
  }

  // ── Date-filter bar renderer (reusable) ──────────────────────────────────
  const renderDateFilter = () => (
    <div className="bg-bg-card border border-bg-border rounded-xl p-3 space-y-2.5">
      {/* Row 1: Years */}
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-[10px] text-text-disabled uppercase tracking-widest w-10 flex-shrink-0">Año</span>
        <button
          onClick={() => setSelectedYears([])}
          className={`text-[10px] px-2.5 py-1 rounded-full border transition-all ${
            selectedYears.length === 0
              ? 'bg-accent-purple/20 border-accent-purple/40 text-accent-purple font-semibold'
              : 'border-bg-border text-text-muted hover:text-text-secondary'
          }`}
        >Último</button>
        {availYears.map(y => (
          <button
            key={y}
            onClick={() => toggleYear(y)}
            className={`text-[10px] px-2.5 py-1 rounded-full border transition-all ${
              selectedYears.includes(y)
                ? 'bg-accent-blue/20 border-accent-blue/40 text-accent-blue font-semibold'
                : 'border-bg-border text-text-muted hover:text-text-secondary'
            }`}
          >{y}</button>
        ))}
        {selectedYears.length >= 2 && (
          <span className="text-[10px] text-accent-amber ml-1">⇄ Modo comparación ({selectedYears.length} años)</span>
        )}
      </div>

      {/* Row 2: Months */}
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className="text-[10px] text-text-disabled uppercase tracking-widest w-10 flex-shrink-0">Mes</span>
        <button
          onClick={() => setSelectedMonth(null)}
          className={`text-[10px] px-2.5 py-1 rounded-full border transition-all ${
            selectedMonth === null
              ? 'bg-accent-purple/20 border-accent-purple/40 text-accent-purple font-semibold'
              : 'border-bg-border text-text-muted hover:text-text-secondary'
          }`}
        >{selectedYears.length === 0 ? 'Último' : 'Dic'}</button>
        {MONTHS_SHORT.map((m, i) => (
          <button
            key={m}
            onClick={() => setSelectedMonth(selectedMonth === i + 1 ? null : i + 1)}
            className={`text-[10px] px-2 py-1 rounded-full border transition-all ${
              selectedMonth === i + 1
                ? 'bg-accent-green/20 border-accent-green/40 text-accent-green font-semibold'
                : 'border-bg-border text-text-muted hover:text-text-secondary'
            }`}
          >{m}</button>
        ))}
      </div>
    </div>
  )

  // ── Comparison view ───────────────────────────────────────────────────────
  const renderComparison = () => {
    if (!compData?.snapshots?.length) return null
    const snaps: any[] = compData.snapshots
    const years: number[] = compData.years
    const nCols = years.length
    const showDelta = nCols === 2

    // Helper: get value from snapshot with fallback
    const sv = (snap: any, path: string): number => {
      const parts = path.split('.')
      let cur: any = snap
      for (const p of parts) { cur = cur?.[p]; if (cur == null) return 0 }
      return typeof cur === 'number' ? cur : 0
    }

    const pct = (a: number, b: number) => {
      if (b === 0) return null
      const v = ((a - b) / Math.abs(b)) * 100
      return v
    }

    const deltaCell = (newVal: number, oldVal: number) => {
      const v = pct(newVal, oldVal)
      if (v == null) return <span className="text-text-disabled">—</span>
      const color = v > 0 ? 'text-accent-green' : v < 0 ? 'text-red-400' : 'text-text-muted'
      return <span className={`${color} font-mono tabular-nums text-[10px]`}>{v > 0 ? '+' : ''}{v.toFixed(1)}%</span>
    }

    // Column widths
    const colW = 'w-[110px] flex-shrink-0 text-right'

    // Row renderer for comparison
    const compRow = (
      label: string,
      vals: (number|undefined)[],
      level = 0,
      opts: { canExpand?: boolean; expandKey?: string; isTotal?: boolean; isGrandTotal?: boolean } = {}
    ) => {
      const { canExpand = false, expandKey = '', isTotal = false, isGrandTotal = false } = opts
      const open = expandKey ? expanded.has(expandKey) : false
      const pad  = [12, 24, 40, 56][Math.min(level, 3)]
      const bg =
        isGrandTotal  ? 'bg-bg-elevated border-t-2 border-accent-purple/40 font-bold text-text-primary' :
        level === 0   ? 'bg-slate-900/90 text-white font-bold' :
        isTotal       ? 'bg-bg-elevated border-t border-bg-border text-text-secondary font-semibold' :
        level === 1   ? 'bg-bg-elevated border-l-2 border-accent-purple/50 text-text-primary font-semibold' :
        level === 2   ? 'bg-bg-card/40 text-text-secondary' :
                        'text-text-muted'
      const sz = level <= 1 ? 'text-xs' : 'text-[11px]'

      return (
        <div
          key={`${expandKey || label}_row`}
          className={`flex items-center gap-1 py-[5px] border-b border-bg-border/20 ${bg} ${canExpand ? 'cursor-pointer hover:opacity-80 select-none' : ''}`}
          style={{ paddingLeft: pad, paddingRight: 12 }}
          onClick={canExpand && expandKey ? () => toggle(expandKey) : undefined}
        >
          <span className={`w-3.5 flex-shrink-0 ${sz} opacity-60`}>
            {canExpand ? (open ? '▾' : '▸') : level === 3 ? '·' : ''}
          </span>
          <span className={`flex-1 min-w-0 truncate ${sz}`}>{label}</span>
          {vals.map((v, i) => (
            <span key={i} className={`${colW} font-mono tabular-nums ${sz} ${!isTotal && !isGrandTotal && (v ?? 0) < 0 ? 'text-red-400' : ''}`}>
              {v != null ? fmtFull(v) : '—'}
            </span>
          ))}
          {showDelta && vals.length >= 2 && (
            <span className="w-16 flex-shrink-0 text-right">
              {deltaCell(vals[1] ?? 0, vals[0] ?? 0)}
            </span>
          )}
        </div>
      )
    }

    // Merge groups from all snapshots for a section path
    const mergeGroups = (path: string): string[] => {
      const all = new Set<string>()
      snaps.forEach(s => {
        const parts = path.split('.')
        let sec: any = s
        for (const p of parts) sec = sec?.[p]
        sec?.grupos?.forEach((g: any) => all.add(g.nombre))
      })
      return Array.from(all)
    }

    const getGroup = (snap: any, path: string, gName: string) => {
      const parts = path.split('.')
      let sec: any = snap
      for (const p of parts) sec = sec?.[p]
      return sec?.grupos?.find((g: any) => g.nombre === gName)
    }

    const mergeAccounts = (path: string, gName: string): string[] => {
      const all = new Set<string>()
      snaps.forEach(s => {
        const g = getGroup(s, path, gName)
        g?.cuentas?.forEach((c: any) => all.add(c.codigo))
      })
      return Array.from(all)
    }

    const getAccount = (snap: any, path: string, gName: string, cod: string) => {
      const g = getGroup(snap, path, gName)
      return g?.cuentas?.find((c: any) => c.codigo === cod)
    }

    const renderSection = (title: string, path: string, expandKey: string, totalLabel: string) => {
      const sectionVals = snaps.map(s => sv(s, path + '.total'))
      const groups      = mergeGroups(path)
      return (
        <Fragment key={expandKey}>
          {compRow(title, sectionVals, 1, { canExpand: true, expandKey })}
          {expanded.has(expandKey) && (<>
            {groups.map(gName => {
              const gKey  = `${expandKey}_${gName}`
              const gVals = snaps.map(s => getGroup(s, path, gName)?.total ?? 0)
              const acods = mergeAccounts(path, gName)
              return (
                <Fragment key={gKey}>
                  {compRow(gName, gVals, 2, { canExpand: acods.length > 0, expandKey: gKey })}
                  {expanded.has(gKey) && acods.map(cod => {
                    const aVals = snaps.map(s => getAccount(s, path, gName, cod)?.saldo)
                    const nom   = snaps.map(s => getAccount(s, path, gName, cod)?.nombre).find(Boolean) || cod
                    return compRow(`${cod}  ${nom}`, aVals, 3, { expandKey: `${gKey}_${cod}` })
                  })}
                </Fragment>
              )
            })}
            {compRow(totalLabel, sectionVals, 1, { isTotal: true })}
          </>)}
        </Fragment>
      )
    }

    const activoVals  = snaps.map(s => sv(s, 'activo.total'))
    const pasivoPatVals = snaps.map(s => sv(s, 'totales.total_pasivo_pat_resultado') || sv(s, 'totales.pasivo_patrimonio'))

    return (
      <div className="bg-bg-card border border-bg-border rounded-xl overflow-hidden">
        {/* Header row */}
        <div className="flex items-center px-3 py-2 bg-bg-elevated border-b border-bg-border">
          <span className="flex-1 text-[10px] text-text-disabled uppercase tracking-widest">
            Cuenta / Descripción
            {compData.month_name && (
              <span className="ml-2 text-accent-green normal-case font-normal">— {compData.month_name}</span>
            )}
          </span>
          {years.map(y => (
            <span key={y} className="w-[110px] flex-shrink-0 text-right text-[10px] text-text-disabled uppercase tracking-widest font-mono">{y}</span>
          ))}
          {showDelta && <span className="w-16 flex-shrink-0 text-right text-[10px] text-text-disabled uppercase tracking-widest">Δ</span>}
        </div>

        {view === 'balance' ? (
          <div>
            {compRow('ACTIVOS', activoVals, 0, { canExpand: true, expandKey: 'C_ACTIVOS' })}
            {expanded.has('C_ACTIVOS') && (<>
              {renderSection('ACTIVO CIRCULANTE',  'activo.corriente',    'C_AC',  'TOTAL ACTIVO CIRCULANTE')}
              {renderSection('ACTIVO FIJO',        'activo.no_corriente', 'C_AFC', 'TOTAL ACTIVO FIJO')}
              {compRow('TOTAL ACTIVO', activoVals, 0, { isGrandTotal: true })}
            </>)}

            {compRow('PASIVOS Y PATRIMONIO', pasivoPatVals, 0, { canExpand: true, expandKey: 'C_PP' })}
            {expanded.has('C_PP') && (<>
              {renderSection('PASIVO CIRCULANTE',    'pasivo.corriente',    'C_PC',  'TOTAL PASIVO CIRCULANTE')}
              {renderSection('PASIVO LARGO PLAZO',   'pasivo.no_corriente', 'C_PLP', 'TOTAL PASIVO LARGO PLAZO')}
              {renderSection('PATRIMONIO',           'patrimonio',          'C_PAT', 'TOTAL PATRIMONIO')}
              {compRow('RESULTADO DEL EJERCICIO',
                snaps.map(s => sv(s, 'estado_resultado.resultado_ejercicio')), 1)}
              {compRow('TOTAL PASIVO Y PATRIMONIO', pasivoPatVals, 0, { isGrandTotal: true })}
            </>)}
          </div>
        ) : (
          <div>
            {renderSection('INGRESOS', 'estado_resultado.ingresos', 'C_ING', 'TOTAL INGRESOS')}
            {renderSection('GASTOS',   'estado_resultado.gastos',   'C_GAS', 'TOTAL GASTOS')}
            {compRow('RESULTADO DEL EJERCICIO',
              snaps.map(s => sv(s, 'estado_resultado.resultado_ejercicio')),
              0, { isGrandTotal: true })}
          </div>
        )}
      </div>
    )
  }

  // ── Guards ─────────────────────────────────────────────────────────────────
  if (loading) return (
    <div className="space-y-3 animate-fade-in">
      {renderDateFilter()}
      <div className="flex items-center justify-center h-52 gap-3">
        <Loader2 className="w-5 h-5 text-accent-purple animate-spin" />
        <span className="text-text-secondary text-sm">Calculando balance clasificado...</span>
      </div>
    </div>
  )
  if (error || data?.error || compData?.error) return (
    <div className="space-y-3 animate-fade-in">
      {renderDateFilter()}
      <div className="flex flex-col items-center justify-center h-52 gap-3">
        <AlertTriangle className="w-6 h-6 text-amber-400" />
        <p className="text-text-secondary text-sm">{error || data?.error || compData?.error}</p>
        <button onClick={() => load(false)} className="text-accent-blue text-xs hover:underline">Reintentar</button>
      </div>
    </div>
  )

  // ── Comparison mode ─────────────────────────────────────────────────────────
  if (isComparison && compData) {
    return (
      <div className="space-y-3 animate-fade-in">
        {renderDateFilter()}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex gap-1 bg-bg-card border border-bg-border rounded-lg p-0.5">
            {(['balance', 'resultado'] as const).map(v => (
              <button key={v} onClick={() => setView(v)}
                className={`text-[11px] px-3 py-1.5 rounded-md transition-all ${
                  view === v ? 'bg-accent-purple/15 text-accent-purple border border-accent-purple/20' : 'text-text-muted hover:text-text-secondary'
                }`}
              >{v === 'balance' ? '⚖️ Balance General' : '📈 Estado de Resultado'}</button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <button onClick={expandAll} className="text-[10px] text-text-muted border border-bg-border px-2 py-1 rounded hover:text-text-secondary">⊞ Expandir todo</button>
            <button onClick={() => setExpanded(new Set())} className="text-[10px] text-text-muted border border-bg-border px-2 py-1 rounded hover:text-text-secondary">⊟ Contraer</button>
            <button onClick={() => load(false)}><RefreshCw className="w-3.5 h-3.5 text-text-muted hover:text-text-secondary" /></button>
          </div>
        </div>
        {renderComparison()}
      </div>
    )
  }

  if (!data) return renderDateFilter() as any

  const { activo, pasivo, patrimonio, totales, estado_resultado } = data
  const resultadoEj: number | undefined = estado_resultado?.resultado_ejercicio

  return (
    <div className="space-y-3 animate-fade-in">
      {renderDateFilter()}

      {/* ── Toolbar ── */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex gap-1 bg-bg-card border border-bg-border rounded-lg p-0.5">
          {(['balance', 'resultado'] as const).map(v => (
            <button key={v} onClick={() => setView(v)}
              className={`text-[11px] px-3 py-1.5 rounded-md transition-all ${
                view === v ? 'bg-accent-purple/15 text-accent-purple border border-accent-purple/20' : 'text-text-muted hover:text-text-secondary'
              }`}
            >{v === 'balance' ? '⚖️ Balance General' : '📈 Estado de Resultado'}</button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          {data.periodo && (
            <span className="text-[10px] text-text-disabled bg-bg-card border border-bg-border px-2 py-1 rounded">
              Período: {data.periodo}
            </span>
          )}
          <button onClick={expandAll} className="text-[10px] text-text-muted border border-bg-border px-2 py-1 rounded hover:text-text-secondary">⊞ Expandir todo</button>
          <button onClick={() => setExpanded(new Set())} className="text-[10px] text-text-muted border border-bg-border px-2 py-1 rounded hover:text-text-secondary">⊟ Contraer todo</button>
          <button
            onClick={handleResync}
            disabled={resyncing}
            title="Re-clasifica las cuentas desde el ERP y recalcula el balance"
            className="flex items-center gap-1 text-[10px] text-accent-amber border border-amber-400/30 px-2 py-1 rounded hover:bg-amber-400/10 disabled:opacity-50"
          >
            {resyncing ? <Loader2 className="w-3 h-3 animate-spin" /> : '⟳'} Re-clasificar
          </button>
          <button onClick={() => load(false)}><RefreshCw className="w-3.5 h-3.5 text-text-muted hover:text-text-secondary" /></button>
        </div>
      </div>

      {/* ── Ecuación contable ── */}
      {totales && (
        <div className={`flex items-center gap-3 px-3 py-2 rounded-lg border text-[11px] ${
          totales.ecuacion_ok
            ? 'bg-accent-green/5 border-accent-green/20 text-accent-green'
            : 'bg-red-500/5 border-red-500/20 text-red-400'
        }`}>
          <span className="font-semibold whitespace-nowrap">
            {totales.ecuacion_ok ? '✓ Balance cuadrado' : `⚠ Diferencia: ${fmtFull(totales.diferencia)}`}
          </span>
          <span className="ml-auto text-text-muted font-mono tabular-nums text-[10px] whitespace-nowrap">
            Activo {fmtFull(totales.activo_total)}
            {' = '}
            Pasivo {fmtFull(totales.pasivo_total)}
            {' + '}
            Pat. {fmtFull(totales.patrimonio)}
            {(totales.resultado_ejercicio !== undefined && totales.resultado_ejercicio !== 0) && (
              <> {totales.resultado_ejercicio >= 0 ? ' + ' : ' - '} Rdo. {fmtFull(Math.abs(totales.resultado_ejercicio))}</>
            )}
          </span>
        </div>
      )}

      {/* ── Panel diagnóstico (solo cuando hay descuadre o cuentas sin clasificar) ── */}
      {data.diagnostico && data.diagnostico.estado !== 'OK' && (
        <div className="rounded-lg border border-amber-400/20 bg-amber-500/5 p-3 space-y-2">
          <div className="flex items-center gap-2 text-amber-400 text-xs font-semibold">
            <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
            <span>{data.diagnostico.mensaje}</span>
          </div>

          {/* Trial balance check */}
          {data.trial_balance && !data.trial_balance.cuadrado && (
            <div className="text-[11px] text-red-400 bg-red-500/5 border border-red-500/20 rounded px-2 py-1.5">
              <span className="font-medium">Trial Balance descuadrado:</span>
              {' '}ΣDebe {fmtFull(data.trial_balance.total_debe)}
              {' ≠ '}
              ΣHaber {fmtFull(data.trial_balance.total_haber)}
              <span className="text-text-muted ml-2">(dif. {fmtFull(data.trial_balance.diferencia)})</span>
            </div>
          )}

          {/* Cuentas sin clasificar */}
          {data.auditoria && !data.auditoria.ok && (data.auditoria.cuentas?.length ?? 0) > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] text-amber-300/90 font-medium">
                {data.auditoria.total_cuentas} cuenta{data.auditoria.total_cuentas !== 1 ? 's' : ''} sin clasificar
                {' — '} impacto neto: {fmtFull(data.auditoria.total_impacto)}
              </p>
              <div className="max-h-32 overflow-y-auto space-y-0.5 rounded border border-amber-400/10">
                {(data.auditoria.cuentas as any[]).map((c: any) => (
                  <div key={c.codigo} className="flex items-center justify-between text-[10px] text-text-muted bg-bg-card/50 px-2 py-0.5">
                    <span className="font-mono text-text-disabled w-24 flex-shrink-0">{c.codigo}</span>
                    <span className="flex-1 truncate mx-2">{c.nombre}</span>
                    <span className={`font-mono flex-shrink-0 ${(c.impacto ?? 0) < 0 ? 'text-red-400' : 'text-amber-300/70'}`}>
                      {fmtFull(c.impacto)}
                    </span>
                  </div>
                ))}
              </div>
              <p className="text-[10px] text-text-disabled">
                Clasifique estas cuentas en la pestaña &ldquo;Clasificación&rdquo; o pulse{' '}
                <span className="text-amber-400">&#x27F3; Re-clasificar</span> para intentar clasificación automática.
              </p>
            </div>
          )}
        </div>
      )}

      {/* ── Árbol ── */}
      <div className="bg-bg-card border border-bg-border rounded-xl overflow-hidden">

        {/* Column headers */}
        <div className="flex items-center px-3 py-2 bg-bg-elevated border-b border-bg-border">
          <span className="flex-1 text-[10px] text-text-disabled uppercase tracking-widest">Cuenta / Descripción</span>
          <span className="text-[10px] text-text-disabled uppercase tracking-widest font-mono">Saldo</span>
        </div>

        {view === 'balance' ? (
          <div>
            {/* ── ACTIVOS ── */}
            {renderRow({ expandKey: 'ACTIVOS', label: 'ACTIVOS', saldo: activo?.total, level: 0, canExpand: true })}
            {expanded.has('ACTIVOS') && (<>
              {/* Activo Circulante */}
              {renderRow({ expandKey: 'AC', label: 'ACTIVO CIRCULANTE', saldo: activo?.corriente?.total, level: 1, canExpand: true })}
              {renderGroups(activo?.corriente, 'AC', 2)}
              {expanded.has('AC') && renderRow({ expandKey: '', label: 'TOTAL ACTIVO CIRCULANTE', saldo: activo?.corriente?.total, level: 1, isTotal: true })}

              {/* Activo Fijo */}
              {renderRow({ expandKey: 'AFC', label: 'ACTIVO FIJO', saldo: activo?.no_corriente?.total, level: 1, canExpand: true })}
              {renderGroups(activo?.no_corriente, 'AFC', 2)}
              {expanded.has('AFC') && renderRow({ expandKey: '', label: 'TOTAL ACTIVO FIJO', saldo: activo?.no_corriente?.total, level: 1, isTotal: true })}

              {renderRow({ expandKey: '', label: 'TOTAL ACTIVO', saldo: activo?.total, isGrandTotal: true })}
            </>)}

            {/* ── PASIVOS Y PATRIMONIO ── */}
            {renderRow({ expandKey: 'PASIVOS_PAT', label: 'PASIVOS Y PATRIMONIO', saldo: totales?.total_pasivo_pat_resultado ?? totales?.pasivo_patrimonio, level: 0, canExpand: true })}
            {expanded.has('PASIVOS_PAT') && (<>
              {/* Pasivo Circulante */}
              {renderRow({ expandKey: 'PC', label: 'PASIVO CIRCULANTE', saldo: pasivo?.corriente?.total, level: 1, canExpand: true })}
              {renderGroups(pasivo?.corriente, 'PC', 2)}
              {expanded.has('PC') && renderRow({ expandKey: '', label: 'TOTAL PASIVO CIRCULANTE', saldo: pasivo?.corriente?.total, level: 1, isTotal: true })}

              {/* Pasivo Largo Plazo */}
              {renderRow({ expandKey: 'PLP', label: 'PASIVO A LARGO PLAZO', saldo: pasivo?.no_corriente?.total, level: 1, canExpand: true })}
              {renderGroups(pasivo?.no_corriente, 'PLP', 2)}
              {expanded.has('PLP') && renderRow({ expandKey: '', label: 'TOTAL PASIVO LARGO PLAZO', saldo: pasivo?.no_corriente?.total, level: 1, isTotal: true })}

              {/* Patrimonio */}
              {renderRow({ expandKey: 'PAT', label: 'PATRIMONIO', saldo: patrimonio?.total, level: 1, canExpand: true })}
              {renderGroups(patrimonio, 'PAT', 2)}
              {expanded.has('PAT') && renderRow({ expandKey: '', label: 'TOTAL PATRIMONIO', saldo: patrimonio?.total, level: 1, isTotal: true })}

              {/* Resultado del Ejercicio */}
              {resultadoEj !== undefined &&
                renderRow({ expandKey: '', label: 'RESULTADO DEL EJERCICIO', saldo: resultadoEj, level: 1 })}

              {renderRow({ expandKey: '', label: 'TOTAL PASIVO Y PATRIMONIO', saldo: totales?.total_pasivo_pat_resultado ?? totales?.pasivo_patrimonio, isGrandTotal: true })}
            </>)}
          </div>

        ) : estado_resultado ? (
          <div>
            {/* ── INGRESOS ── */}
            {renderRow({ expandKey: 'ING', label: 'INGRESOS', saldo: estado_resultado.ingresos?.total, level: 0, canExpand: true })}
            {renderGroups(estado_resultado.ingresos, 'ING', 1)}
            {expanded.has('ING') && renderRow({ expandKey: '', label: 'TOTAL INGRESOS', saldo: estado_resultado.ingresos?.total, isGrandTotal: true })}

            {/* ── GASTOS ── */}
            {renderRow({ expandKey: 'GAS', label: 'GASTOS', saldo: estado_resultado.gastos?.total, level: 0, canExpand: true })}
            {renderGroups(estado_resultado.gastos, 'GAS', 1)}
            {expanded.has('GAS') && renderRow({ expandKey: '', label: 'TOTAL GASTOS', saldo: estado_resultado.gastos?.total, isGrandTotal: true })}

            {/* Resultado neto */}
            {renderRow({ expandKey: '', label: 'RESULTADO DEL EJERCICIO', saldo: estado_resultado.resultado_ejercicio, isGrandTotal: true })}
          </div>

        ) : (
          <div className="p-8 text-center space-y-2">
            <p className="text-text-muted text-sm">Estado de Resultado no disponible.</p>
            <p className="text-text-disabled text-xs">Clasifique las cuentas de Ingreso y Gasto en la pestaña "Clasificación" y vuelva a cargar.</p>
          </div>
        )}
      </div>
    </div>
  )
}

// ── Main ──────────────────────────────────────────────────────────────────────
export function AccountAnalysis() {
  const [tab, setTab] = useState<Tab>('balance')
  // Drill state — when user clicks "Ver →" in cuentas or anomalias, jump to analisis
  const [drillCode, setDrillCode] = useState<string | undefined>()
  const [drillName, setDrillName] = useState<string | undefined>()

  const handleDrill = (code: string, name: string) => {
    setDrillCode(code)
    setDrillName(name)
    setTab('analisis')
  }

  const TABS: { id: Tab; label: string; desc: string }[] = [
    { id: 'balance',        label: '⚖️ Balance',        desc: 'Jerarquía completa' },
    { id: 'cuentas',        label: '📋 Cuentas',        desc: 'Listado con saldos' },
    { id: 'analisis',       label: '🔍 Análisis',        desc: 'Drill-down movimientos' },
    { id: 'anomalias',      label: '⚠️ Anomalías',       desc: 'Detección estadística' },
    { id: 'clasificacion',  label: '🏷️ Clasificación',   desc: 'Mapping financiero' },
    { id: 'operacion',      label: '📊 Operación',       desc: 'IVA · CxC · Retiros · Seguros' },
  ]

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Tab bar */}
      <div className="flex gap-1 bg-bg-card border border-bg-border rounded-xl p-1">
        {TABS.map(t => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`flex-1 flex flex-col items-center px-3 py-2 rounded-lg transition-all ${
              tab === t.id
                ? 'bg-accent-purple/10 text-accent-purple border border-accent-purple/20'
                : 'text-text-muted hover:text-text-secondary'
            }`}
          >
            <span className="text-xs font-medium">{t.label}</span>
            <span className="text-[9px] opacity-60 mt-0.5">{t.desc}</span>
          </button>
        ))}
      </div>

      {/* Content */}
      {tab === 'balance'       && <BalancePanel onDrill={handleDrill} />}
      {tab === 'cuentas'       && <CuentasPanel onDrill={handleDrill} />}
      {tab === 'analisis'      && <AnalisisPanel key={drillCode} initialCode={drillCode} initialName={drillName} />}
      {tab === 'anomalias'     && <AnomaliasPanel onDrill={handleDrill} />}
      {tab === 'clasificacion' && <ClasificacionPanel />}
      {tab === 'operacion'     && <OperacionPanel />}
    </div>
  )
}
