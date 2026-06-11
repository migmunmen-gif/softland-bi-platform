/**
 * Data Query Explorer
 * Explorador ETL: selecciona una tabla Softland, aplica filtros por columna
 * y navega los datos en bruto con paginación y exportación CSV.
 */
import { useState, useEffect, useCallback, useRef } from 'react'
import {
  Filter, Play, Download, X, ChevronLeft, ChevronRight,
  ArrowUpDown, RefreshCw, Database, Search,
  SortAsc, SortDesc, Info, CheckCircle2,
} from 'lucide-react'
import clsx from 'clsx'
import { api } from '../../services/api'
import type { ColumnInfo, TableInfo } from '../../types'

// ─── Softland table catalogue ───────────────────────────────────────────────
const SOFTLAND_TABLES = [
  { name: 'CWPCTAS',                  label: 'Plan de Cuentas',            module: 'Contabilidad' },
  { name: 'CWMOVIM',                  label: 'Movimientos Contables',       module: 'Contabilidad' },
  { name: 'CWSalDetCta',              label: 'Saldos por Cuenta',           module: 'Contabilidad' },
  { name: 'CWTAUXI',                  label: 'Auxiliares (Clientes/Prov.)', module: 'Contabilidad' },
  { name: 'CWTCCos',                  label: 'Centros de Costo',            module: 'Contabilidad' },
  { name: 'CWMovEF',                  label: 'Flujo de Efectivo',           module: 'Contabilidad' },
  { name: 'NW_NVENTA',                label: 'Notas de Venta',              module: 'Ventas' },
  { name: 'NW_DETNV',                 label: 'Detalle Notas de Venta',      module: 'Ventas' },
  { name: 'IW_TPROD',                 label: 'Productos',                   module: 'Inventario' },
  { name: 'IW_GMOVI',                 label: 'Movimientos Inventario',      module: 'Inventario' },
  { name: 'IW_TGRUPO',                label: 'Grupos Productos',            module: 'Inventario' },
  { name: 'IW_TSUBGR',                label: 'Subgrupos Productos',         module: 'Inventario' },
  { name: 'PWDOCCOM',                 label: 'Documentos de Compra',        module: 'Compras' },
  { name: 'OWORDENCOM',               label: 'Órdenes de Compra',           module: 'Compras' },
  { name: 'SW_PERSONAL',              label: 'Personal',                    module: 'RRHH' },
  { name: 'Sw_VariablePersona_NUEVO', label: 'Variables RRHH',              module: 'RRHH' },
  { name: 'SW_VARIABLE',              label: 'Definición de Variables',     module: 'RRHH' },
]

const MODULES = ['Contabilidad', 'Ventas', 'Inventario', 'Compras', 'RRHH'] as const

const MODULE_COLORS: Record<string, string> = {
  Contabilidad: 'accent-blue',
  Ventas:       'accent-green',
  Inventario:   'accent-cyan',
  Compras:      'accent-amber',
  RRHH:         'accent-purple',
}

// ─── Types ──────────────────────────────────────────────────────────────────
interface FilterResult {
  columns: string[]
  rows: Record<string, string | null>[]
  total: number
  count: number
}

// ─── Component ──────────────────────────────────────────────────────────────
export function DataQueryExplorer() {
  const [schema, setSchema]             = useState('dbo')
  const [selectedTable, setSelectedTable] = useState('')
  const [allTables, setAllTables]       = useState<TableInfo[]>([])
  const [tableSearch, setTableSearch]   = useState('')
  const [showDropdown, setShowDropdown] = useState(false)
  const [columns, setColumns]           = useState<ColumnInfo[]>([])
  const [filters, setFilters]           = useState<Record<string, string>>({})
  const [limit, setLimit]               = useState(200)
  const [offset, setOffset]             = useState(0)
  const [orderBy, setOrderBy]           = useState('')
  const [orderDir, setOrderDir]         = useState<'ASC' | 'DESC'>('ASC')
  const [result, setResult]             = useState<FilterResult | null>(null)
  const [loading, setLoading]           = useState(false)
  const [loadingCols, setLoadingCols]   = useState(false)
  const [error, setError]               = useState<string | null>(null)
  const [copiedCell, setCopiedCell]     = useState<string | null>(null)

  const dropdownRef = useRef<HTMLDivElement>(null)

  // ── On mount: load schema + all DB tables ──────────────────────────────
  useEffect(() => {
    api.getSchema().then(r => setSchema(r.schema)).catch(() => {})
    api.getTables().then(r => setAllTables(r.tables)).catch(() => {})
  }, [])

  // Close dropdown on outside click
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setShowDropdown(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  // ── Select table → load columns ────────────────────────────────────────
  const handleSelectTable = useCallback(async (tableName: string, detectedSchema?: string) => {
    const useSchema = detectedSchema || schema
    setSelectedTable(tableName)
    setFilters({})
    setResult(null)
    setOffset(0)
    setOrderBy('')
    setColumns([])
    setShowDropdown(false)
    setTableSearch('')
    if (!tableName) return
    setLoadingCols(true)
    setError(null)
    try {
      const r = await api.getColumns(tableName, useSchema)
      setColumns(r.columns)
    } catch {
      setError('No se encontraron columnas. Verifica el nombre de la tabla.')
    } finally {
      setLoadingCols(false)
    }
  }, [schema])

  // ── Execute filter query ───────────────────────────────────────────────
  const handleRun = useCallback(async (newOffset = 0) => {
    if (!selectedTable) return
    setLoading(true)
    setError(null)
    setOffset(newOffset)
    try {
      const r = await api.filterTable({
        table: selectedTable,
        schema,
        filters,
        limit,
        offset: newOffset,
        order_by: orderBy,
        order_dir: orderDir,
      })
      setResult(r)
    } catch (e: unknown) {
      const msg = (e as { response?: { data?: { detail?: string } }; message?: string })
        ?.response?.data?.detail ?? (e as { message?: string })?.message ?? 'Error al ejecutar consulta'
      setError(msg)
    } finally {
      setLoading(false)
    }
  }, [selectedTable, schema, filters, limit, orderBy, orderDir])

  // ── Sort by column header click ────────────────────────────────────────
  const handleSort = (col: string) => {
    if (orderBy === col) {
      setOrderDir(d => d === 'ASC' ? 'DESC' : 'ASC')
    } else {
      setOrderBy(col)
      setOrderDir('ASC')
    }
  }

  // ── Copy cell value ────────────────────────────────────────────────────
  const handleCopyCell = (val: string | null, id: string) => {
    if (val === null) return
    navigator.clipboard.writeText(val).catch(() => {})
    setCopiedCell(id)
    setTimeout(() => setCopiedCell(null), 1400)
  }

  // ── Export results as CSV ──────────────────────────────────────────────
  const handleExportCSV = () => {
    if (!result) return
    const escape = (v: string | null) => {
      if (v === null) return ''
      const s = String(v)
      return (s.includes(',') || s.includes('"') || s.includes('\n'))
        ? `"${s.replace(/"/g, '""')}"` : s
    }
    const csv = [
      result.columns.join(','),
      ...result.rows.map(row => result.columns.map(c => escape(row[c])).join(',')),
    ].join('\r\n')
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${selectedTable}_${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  // ── Derived state ──────────────────────────────────────────────────────
  const activeFilterCount = Object.values(filters).filter(v => v.trim()).length
  const totalPages  = result ? Math.ceil(result.total / limit) : 0
  const currentPage = Math.floor(offset / limit) + 1

  const filteredAllTables = allTables.filter(t =>
    t.name.toLowerCase().includes(tableSearch.toLowerCase())
  )
  const softlandNames = new Set(SOFTLAND_TABLES.map(t => t.name.toLowerCase()))

  // ══════════════════════════════════════════════════════════════════════
  return (
    <div className="h-full flex flex-col gap-4 overflow-auto p-1">

      {/* ── Table selector ──────────────────────────────────────────── */}
      <div className="bg-bg-secondary border border-bg-border rounded-xl p-4">
        <div className="flex flex-wrap gap-4 items-start">

          {/* Softland presets dropdown */}
          <div className="flex-1 min-w-64">
            <label className="text-[10px] text-text-muted uppercase tracking-widest mb-1.5 block">
              Tabla Softland
            </label>
            <select
              value={selectedTable}
              onChange={e => handleSelectTable(e.target.value)}
              className="w-full bg-bg-card border border-bg-border rounded-lg px-3 py-2 text-sm text-text-primary focus:border-accent-blue focus:outline-none cursor-pointer"
            >
              <option value="">— Seleccionar tabla —</option>
              {MODULES.map(mod => (
                <optgroup key={mod} label={`── ${mod}`}>
                  {SOFTLAND_TABLES.filter(t => t.module === mod).map(t => (
                    <option key={t.name} value={t.name}>
                      {t.name}  ·  {t.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          {/* Search all DB tables */}
          <div className="flex-1 min-w-52 relative" ref={dropdownRef}>
            <label className="text-[10px] text-text-muted uppercase tracking-widest mb-1.5 block">
              Buscar en todas las tablas de la BD
            </label>
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-muted pointer-events-none" />
              <input
                value={tableSearch}
                onChange={e => { setTableSearch(e.target.value); setShowDropdown(true) }}
                onFocus={() => setShowDropdown(true)}
                placeholder="Ej: CWPCTAS, IW_TPROD…"
                className="w-full pl-8 pr-3 py-2 bg-bg-card border border-bg-border rounded-lg text-sm text-text-primary placeholder-text-disabled focus:border-accent-blue focus:outline-none"
              />
            </div>
            {showDropdown && tableSearch && filteredAllTables.length > 0 && (
              <div className="absolute top-full mt-1 left-0 right-0 z-20 bg-bg-elevated border border-bg-border rounded-lg shadow-xl max-h-52 overflow-y-auto">
                {filteredAllTables.slice(0, 30).map(t => (
                  <button
                    key={`${t.schema}.${t.name}`}
                    onClick={() => handleSelectTable(t.name, t.schema)}
                    className="w-full text-left px-3 py-2 hover:bg-bg-card flex items-center justify-between group"
                  >
                    <span className={clsx(
                      'text-xs font-mono',
                      softlandNames.has(t.name.toLowerCase()) ? 'text-accent-blue' : 'text-text-secondary'
                    )}>
                      {t.name}
                    </span>
                    <span className="text-[10px] text-text-disabled group-hover:text-text-muted">
                      {t.schema} · {(t.row_count ?? 0).toLocaleString('es-CL')} filas
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Schema + table info */}
          <div className="flex flex-col gap-1.5 pt-6">
            <span className="inline-flex items-center gap-1.5 text-[10px] bg-accent-blue/10 text-accent-blue border border-accent-blue/20 rounded-full px-2.5 py-1">
              <Database className="w-3 h-3" />
              schema: <strong>{schema}</strong>
            </span>
            {selectedTable && (
              <span className="inline-flex items-center gap-1.5 text-[10px] bg-bg-card text-text-muted border border-bg-border rounded-full px-2.5 py-1">
                <Info className="w-3 h-3" />
                {columns.length} columnas
              </span>
            )}
          </div>
        </div>
      </div>

      {/* ── Loading columns spinner ──────────────────────────────────── */}
      {loadingCols && (
        <div className="flex items-center gap-2 text-text-muted text-xs px-1">
          <RefreshCw className="w-3.5 h-3.5 animate-spin text-accent-blue" />
          Cargando estructura de {selectedTable}…
        </div>
      )}

      {/* ── Filter panel ────────────────────────────────────────────── */}
      {columns.length > 0 && (
        <div className="bg-bg-secondary border border-bg-border rounded-xl p-4">

          {/* Filter header */}
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Filter className="w-3.5 h-3.5 text-accent-cyan" />
              <span className="text-xs font-semibold text-text-primary">Filtros</span>
              {activeFilterCount > 0 && (
                <span className="text-[10px] bg-accent-cyan/10 text-accent-cyan border border-accent-cyan/20 rounded-full px-2 py-0.5">
                  {activeFilterCount} activo{activeFilterCount > 1 ? 's' : ''}
                </span>
              )}
              <span className="text-[10px] text-text-disabled">
                — escribe en cualquier campo y pulsa Enter o Ejecutar
              </span>
            </div>
            {activeFilterCount > 0 && (
              <button
                onClick={() => { setFilters({}); setResult(null) }}
                className="flex items-center gap-1 text-[10px] text-text-muted hover:text-red-400 transition-colors"
              >
                <X className="w-3 h-3" /> Limpiar filtros
              </button>
            )}
          </div>

          {/* Column filter inputs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-2">
            {columns.map(col => (
              <div key={col.name} className="group">
                <label className={clsx(
                  'text-[9px] font-mono uppercase tracking-wide block mb-0.5 truncate',
                  col.is_pk ? 'text-accent-amber' : 'text-text-disabled group-focus-within:text-text-muted'
                )} title={`${col.name} (${col.data_type})`}>
                  {col.name}{col.is_pk ? ' ★' : ''}
                </label>
                <input
                  value={filters[col.name] || ''}
                  onChange={e => setFilters(f => ({ ...f, [col.name]: e.target.value }))}
                  onKeyDown={e => e.key === 'Enter' && handleRun(0)}
                  placeholder={col.data_type}
                  className={clsx(
                    'w-full bg-bg-card border rounded px-2 py-1 text-xs text-text-primary placeholder-text-disabled focus:outline-none transition-colors',
                    filters[col.name]?.trim()
                      ? 'border-accent-cyan/60 bg-accent-cyan/5'
                      : 'border-bg-border focus:border-accent-blue/60'
                  )}
                />
              </div>
            ))}
          </div>

          {/* Controls bar */}
          <div className="flex items-center gap-3 mt-4 flex-wrap">
            {/* Limit */}
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-text-muted">Límite</span>
              <select
                value={limit}
                onChange={e => setLimit(Number(e.target.value))}
                className="bg-bg-card border border-bg-border rounded px-2 py-1 text-xs text-text-primary focus:border-accent-blue focus:outline-none"
              >
                {[50, 100, 200, 500, 1000, 2000].map(n => (
                  <option key={n} value={n}>{n.toLocaleString()} filas</option>
                ))}
              </select>
            </div>

            {/* Order by */}
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-text-muted">Ordenar</span>
              <select
                value={orderBy}
                onChange={e => setOrderBy(e.target.value)}
                className="bg-bg-card border border-bg-border rounded px-2 py-1 text-xs text-text-primary focus:border-accent-blue focus:outline-none max-w-40"
              >
                <option value="">— sin orden —</option>
                {columns.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
              </select>
              <button
                onClick={() => setOrderDir(d => d === 'ASC' ? 'DESC' : 'ASC')}
                title={`Dirección: ${orderDir}`}
                className="text-text-muted hover:text-text-primary transition-colors"
              >
                {orderDir === 'ASC'
                  ? <SortAsc className="w-3.5 h-3.5" />
                  : <SortDesc className="w-3.5 h-3.5" />}
              </button>
            </div>

            {/* Run */}
            <button
              onClick={() => handleRun(0)}
              disabled={loading}
              className="flex items-center gap-1.5 bg-accent-blue hover:bg-accent-blue/90 disabled:opacity-50 text-white rounded-lg px-4 py-1.5 text-xs font-semibold transition-all ml-auto"
            >
              {loading
                ? <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                : <Play className="w-3.5 h-3.5" />}
              Ejecutar
            </button>

            {/* Export CSV */}
            {result && result.rows.length > 0 && (
              <button
                onClick={handleExportCSV}
                className="flex items-center gap-1.5 border border-bg-border hover:border-accent-blue/40 text-text-secondary hover:text-text-primary rounded-lg px-3 py-1.5 text-xs transition-all"
              >
                <Download className="w-3.5 h-3.5" />
                Exportar CSV
              </button>
            )}
          </div>
        </div>
      )}

      {/* ── Error banner ─────────────────────────────────────────────── */}
      {error && (
        <div className="bg-red-900/10 border border-red-500/20 rounded-lg p-3 text-xs text-red-400 flex items-start gap-2">
          <X className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* ── Results grid ─────────────────────────────────────────────── */}
      {result && (
        <div className="flex flex-col bg-bg-secondary border border-bg-border rounded-xl overflow-hidden min-h-0 flex-1">

          {/* Grid header bar */}
          <div className="flex items-center justify-between px-4 py-2 border-b border-bg-border bg-bg-elevated flex-shrink-0">
            <div className="flex items-center gap-2 text-xs text-text-muted">
              <CheckCircle2 className="w-3.5 h-3.5 text-accent-green" />
              <span>
                <strong className="text-text-primary">{result.total.toLocaleString('es-CL')}</strong> filas totales
                {result.total > result.count && (
                  <span className="ml-1 text-text-disabled">
                    · mostrando {offset + 1}–{Math.min(offset + result.count, result.total)}
                  </span>
                )}
              </span>
              {activeFilterCount > 0 && (
                <span className="text-[10px] text-accent-cyan">({activeFilterCount} filtro{activeFilterCount > 1 ? 's' : ''} activo{activeFilterCount > 1 ? 's' : ''})</span>
              )}
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center gap-1.5 text-xs text-text-muted">
                <button
                  onClick={() => handleRun(Math.max(0, offset - limit))}
                  disabled={offset === 0 || loading}
                  className="p-1 hover:text-text-primary disabled:opacity-30 transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-[11px]">
                  Página <strong className="text-text-primary">{currentPage}</strong> / {totalPages}
                </span>
                <button
                  onClick={() => handleRun(offset + limit)}
                  disabled={offset + limit >= result.total || loading}
                  className="p-1 hover:text-text-primary disabled:opacity-30 transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* Table */}
          <div className="overflow-auto flex-1">
            <table className="w-full text-xs border-collapse">
              <thead className="sticky top-0 bg-bg-elevated z-10">
                <tr>
                  {result.columns.map(col => (
                    <th
                      key={col}
                      onClick={() => handleSort(col)}
                      className="px-3 py-2 text-left text-text-disabled font-mono text-[10px] uppercase tracking-wide border-b border-bg-border cursor-pointer hover:text-text-secondary whitespace-nowrap select-none group transition-colors"
                    >
                      <div className="flex items-center gap-1">
                        <span className={col === orderBy ? 'text-accent-blue' : ''}>{col}</span>
                        {col === orderBy
                          ? (orderDir === 'ASC'
                              ? <SortAsc className="w-3 h-3 text-accent-blue" />
                              : <SortDesc className="w-3 h-3 text-accent-blue" />)
                          : <ArrowUpDown className="w-3 h-3 opacity-0 group-hover:opacity-30" />
                        }
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row, ri) => (
                  <tr
                    key={ri}
                    className="border-b border-bg-border/30 hover:bg-bg-elevated/40 transition-colors"
                  >
                    {result.columns.map((col, ci) => {
                      const val = row[col]
                      const cellId = `${ri}-${ci}`
                      const copied = copiedCell === cellId
                      return (
                        <td
                          key={col}
                          onClick={() => handleCopyCell(val, cellId)}
                          title={val !== null ? `${val}\n\n(clic para copiar)` : 'NULL'}
                          className={clsx(
                            'px-3 py-1.5 cursor-pointer max-w-[200px] truncate transition-colors',
                            val === null
                              ? 'text-text-disabled italic text-[10px]'
                              : 'text-text-secondary hover:text-text-primary',
                            copied && 'bg-accent-blue/10 text-accent-blue'
                          )}
                        >
                          {copied
                            ? <span className="flex items-center gap-1"><CheckCircle2 className="w-3 h-3 inline" /> copiado</span>
                            : (val === null ? 'NULL' : val)
                          }
                        </td>
                      )
                    })}
                  </tr>
                ))}
                {result.rows.length === 0 && (
                  <tr>
                    <td
                      colSpan={result.columns.length || 1}
                      className="px-4 py-10 text-center text-text-muted text-xs"
                    >
                      Sin resultados con los filtros aplicados.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── Empty state ──────────────────────────────────────────────── */}
      {!selectedTable && !loading && (
        <div className="flex-1 flex flex-col items-center justify-center text-center py-20">
          <div className="w-14 h-14 rounded-2xl bg-bg-elevated border border-bg-border flex items-center justify-center mb-4">
            <Filter className="w-6 h-6 text-text-disabled" />
          </div>
          <p className="text-text-secondary text-sm font-semibold mb-1">
            Explorador de datos ETL
          </p>
          <p className="text-text-muted text-xs max-w-sm">
            Selecciona una tabla Softland para ver sus columnas,
            aplicar filtros y explorar los datos en bruto antes de construir el ETL.
          </p>
          <div className="mt-6 flex flex-wrap gap-2 justify-center max-w-lg">
            {['CWPCTAS', 'CWTAUXI', 'NW_NVENTA', 'IW_TPROD', 'SW_PERSONAL'].map(t => (
              <button
                key={t}
                onClick={() => handleSelectTable(t)}
                className="text-[11px] font-mono bg-bg-elevated border border-bg-border hover:border-accent-blue/40 text-text-secondary hover:text-accent-blue rounded-lg px-3 py-1.5 transition-all"
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
