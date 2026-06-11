import { useState } from 'react'
import {
  Database, Server, CheckCircle2, Activity, RefreshCw,
  ChevronRight, Table2, Eye, Search, AlertTriangle, BarChart3,
  Package, ShoppingCart, TrendingUp, Users, DollarSign, Loader2,
  LogOut, Layers
} from 'lucide-react'
import clsx from 'clsx'
import { useConnectionStore } from '../../store/connectionStore'
import { api } from '../../services/api'
import type { ERPModule, TableInfo, ColumnInfo } from '../../types'

const MODULE_ICONS: Record<string, React.FC<{ className?: string }>> = {
  contabilidad: DollarSign,
  inventario: Package,
  ventas: TrendingUp,
  compras: ShoppingCart,
  rrhh: Users,
}

const MODULE_COLORS: Record<string, string> = {
  contabilidad: 'accent-blue',
  inventario: 'accent-cyan',
  ventas: 'accent-green',
  compras: 'accent-amber',
  rrhh: 'accent-purple',
}

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
  return n.toLocaleString('es-CL')
}

interface TablePanelProps {
  tables: TableInfo[]
}

function TablePanel({ tables }: TablePanelProps) {
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<TableInfo | null>(null)
  const [columns, setColumns] = useState<ColumnInfo[]>([])
  const [preview, setPreview] = useState<{ columns: string[]; rows: Record<string, string | null>[] } | null>(null)
  const [loadingCols, setLoadingCols] = useState(false)
  const [loadingPrev, setLoadingPrev] = useState(false)
  const [tab, setTab] = useState<'cols' | 'preview'>('cols')

  const filtered = tables.filter(t =>
    t.name.toLowerCase().includes(search.toLowerCase()) ||
    (t.label ?? '').toLowerCase().includes(search.toLowerCase())
  )

  const handleSelect = async (t: TableInfo) => {
    setSelected(t)
    setTab('cols')
    setLoadingCols(true)
    try {
      const res = await api.getColumns(t.name)
      setColumns(res.columns)
    } catch { setColumns([]) }
    setLoadingCols(false)
  }

  const handlePreview = async () => {
    if (!selected) return
    setTab('preview')
    setLoadingPrev(true)
    try {
      const res = await api.previewTable(selected.name)
      setPreview(res)
    } catch { setPreview(null) }
    setLoadingPrev(false)
  }

  return (
    <div className="grid grid-cols-5 gap-0 h-[520px] bg-bg-card border border-bg-border rounded-xl overflow-hidden">
      {/* Table list */}
      <div className="col-span-2 border-r border-bg-border flex flex-col">
        <div className="p-3 border-b border-bg-border">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-muted" />
            <input
              type="text"
              placeholder="Buscar tabla..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full bg-bg-elevated border border-bg-border rounded-lg pl-8 pr-3 py-2 text-text-primary text-xs
                         focus:outline-none focus:border-accent-blue transition-all"
            />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          {filtered.map(t => (
            <button
              key={t.name}
              onClick={() => handleSelect(t)}
              className={clsx(
                'w-full text-left px-3 py-2.5 flex items-center gap-2 border-b border-bg-border/50 hover:bg-bg-elevated transition-colors',
                selected?.name === t.name && 'bg-accent-blue/5 border-l-2 border-l-accent-blue'
              )}
            >
              <Table2 className={clsx('w-3.5 h-3.5 flex-shrink-0', t.is_softland ? 'text-accent-blue' : 'text-text-muted')} />
              <div className="min-w-0">
                <p className="text-text-primary text-xs font-medium truncate">{t.label || t.name}</p>
                <p className="text-text-muted text-[10px] font-mono truncate">{t.name}</p>
              </div>
              <span className="ml-auto text-text-muted text-[10px] flex-shrink-0">{formatNumber(t.row_count)}</span>
            </button>
          ))}
        </div>
        <div className="p-2 border-t border-bg-border bg-bg-elevated">
          <p className="text-text-muted text-[10px] text-center">{filtered.length} de {tables.length} tablas</p>
        </div>
      </div>

      {/* Detail panel */}
      <div className="col-span-3 flex flex-col">
        {selected ? (
          <>
            <div className="p-4 border-b border-bg-border flex items-center justify-between">
              <div>
                <h3 className="text-text-primary text-sm font-semibold">{selected.label || selected.name}</h3>
                <p className="text-text-muted text-xs font-mono mt-0.5">{selected.schema}.{selected.name}</p>
                {selected.description && (
                  <p className="text-text-secondary text-xs mt-1">{selected.description}</p>
                )}
              </div>
              <span className="text-accent-blue text-sm font-bold">{formatNumber(selected.row_count)}</span>
            </div>
            <div className="flex gap-0 border-b border-bg-border">
              {(['cols', 'preview'] as const).map(t => (
                <button
                  key={t}
                  onClick={() => t === 'preview' ? handlePreview() : setTab('cols')}
                  className={clsx(
                    'flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium border-b-2 transition-all',
                    tab === t
                      ? 'border-accent-blue text-accent-blue-light'
                      : 'border-transparent text-text-muted hover:text-text-secondary'
                  )}
                >
                  {t === 'cols' ? <><Layers className="w-3.5 h-3.5" />Columnas</> : <><Eye className="w-3.5 h-3.5" />Vista previa</>}
                </button>
              ))}
            </div>
            <div className="flex-1 overflow-auto">
              {tab === 'cols' && (
                loadingCols ? (
                  <div className="flex items-center justify-center h-32">
                    <Loader2 className="w-5 h-5 text-accent-blue animate-spin" />
                  </div>
                ) : (
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-bg-elevated border-b border-bg-border">
                      <tr>
                        {['Columna', 'Tipo', 'Nulo', 'PK'].map(h => (
                          <th key={h} className="text-left text-text-muted font-medium px-3 py-2">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {columns.map(c => (
                        <tr key={c.name} className="border-b border-bg-border/30 hover:bg-bg-elevated/50">
                          <td className={clsx('px-3 py-1.5 font-mono font-medium', c.is_pk ? 'text-accent-amber' : 'text-text-primary')}>{c.name}</td>
                          <td className="px-3 py-1.5 text-accent-cyan font-mono">{c.data_type}{c.max_length ? `(${c.max_length})` : ''}</td>
                          <td className="px-3 py-1.5 text-text-muted">{c.nullable ? 'Sí' : 'No'}</td>
                          <td className="px-3 py-1.5">{c.is_pk && <span className="text-accent-amber font-bold">PK</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              )}
              {tab === 'preview' && (
                loadingPrev ? (
                  <div className="flex items-center justify-center h-32">
                    <Loader2 className="w-5 h-5 text-accent-blue animate-spin" />
                  </div>
                ) : preview ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="sticky top-0 bg-bg-elevated border-b border-bg-border">
                        <tr>
                          {preview.columns.map(c => (
                            <th key={c} className="text-left text-text-muted font-mono font-medium px-3 py-2 whitespace-nowrap">{c}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {preview.rows.map((row, i) => (
                          <tr key={i} className="border-b border-bg-border/30 hover:bg-bg-elevated/50">
                            {preview.columns.map(c => (
                              <td key={c} className="px-3 py-1.5 text-text-secondary whitespace-nowrap max-w-32 truncate" title={row[c] ?? ''}>
                                {row[c] ?? <span className="text-text-disabled italic">null</span>}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="flex items-center justify-center h-32 text-text-muted text-xs">
                    No se pudo cargar la vista previa
                  </div>
                )
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-text-muted">
            <Table2 className="w-10 h-10 opacity-30" />
            <p className="text-sm">Seleccione una tabla para explorar</p>
          </div>
        )}
      </div>
    </div>
  )
}

interface ModuleCardProps {
  module: ERPModule
}

function ModuleCard({ module }: ModuleCardProps) {
  const Icon = MODULE_ICONS[module.name] ?? Database
  const color = MODULE_COLORS[module.name] ?? 'accent-blue'

  return (
    <div className={clsx(
      'bg-bg-card border rounded-xl p-4 transition-all',
      module.is_detected
        ? 'border-bg-border hover:border-accent-blue/30'
        : 'border-bg-border/50 opacity-50'
    )}>
      <div className="flex items-start justify-between mb-3">
        <div className={`w-9 h-9 rounded-lg bg-${color}/10 border border-${color}/20 flex items-center justify-center`}>
          <Icon className={`w-4.5 h-4.5 text-${color}`} />
        </div>
        <span className={clsx(
          'text-xs px-2 py-0.5 rounded-full font-medium',
          module.is_detected
            ? 'bg-accent-green/10 text-accent-green border border-accent-green/20'
            : 'bg-bg-elevated text-text-muted border border-bg-border'
        )}>
          {module.is_detected ? 'Detectado' : 'No encontrado'}
        </span>
      </div>
      <h3 className="text-text-primary text-sm font-semibold">{module.display_name}</h3>
      <div className="mt-2 space-y-1">
        <div className="flex justify-between text-xs">
          <span className="text-text-muted">Tablas</span>
          <span className="text-text-secondary">{module.detected_tables.length}/{module.total_tables}</span>
        </div>
        <div className="w-full bg-bg-elevated rounded-full h-1.5">
          <div
            className="h-1.5 rounded-full bg-accent-green transition-all"
            style={{ width: `${module.coverage_pct}%` }}
          />
        </div>
        <div className="flex justify-between text-xs mt-1">
          <span className="text-text-muted">Registros</span>
          <span className="text-accent-blue font-medium">{formatNumber(module.total_records)}</span>
        </div>
      </div>
    </div>
  )
}

interface Props {
  onDisconnect: () => void
}

export function ConnectionDashboard({ onDisconnect }: Props) {
  const { status, dictionary, tables } = useConnectionStore()
  const [refreshing, setRefreshing] = useState(false)
  const { setDictionary, setTables } = useConnectionStore()

  const handleRefresh = async () => {
    setRefreshing(true)
    try {
      const dict = await api.buildDictionary()
      setDictionary(dict)
      setTables(dict.all_tables)
    } catch { }
    setRefreshing(false)
  }

  const handleDisconnect = async () => {
    await api.disconnect()
    onDisconnect()
  }

  const totalRecords = dictionary?.summary.total_softland_records ?? 0

  return (
    <div className="min-h-screen bg-bg-primary p-6 space-y-6 animate-fade-in">

      {/* Top bar */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-2 h-2 rounded-full bg-accent-green animate-pulse" />
          <div>
            <h1 className="text-text-primary font-bold text-xl">Enterprise Intelligence Platform</h1>
            <p className="text-text-muted text-xs mt-0.5">
              {status.server} • {status.database} • {status.auth_type === 'windows' ? 'Windows Auth' : 'SQL Auth'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleRefresh}
            disabled={refreshing}
            className="flex items-center gap-2 px-3 py-2 bg-bg-card border border-bg-border rounded-lg text-text-secondary text-sm hover:border-accent-blue/40 transition-all"
          >
            <RefreshCw className={clsx('w-4 h-4', refreshing && 'animate-spin')} />
            Actualizar
          </button>
          <button
            onClick={handleDisconnect}
            className="flex items-center gap-2 px-3 py-2 bg-bg-card border border-red-500/20 rounded-lg text-red-400 text-sm hover:border-red-500/40 transition-all"
          >
            <LogOut className="w-4 h-4" />
            Desconectar
          </button>
        </div>
      </div>

      {/* Status cards */}
      <div className="grid grid-cols-4 gap-4">
        {[
          {
            label: 'Servidor',
            value: status.server ?? '—',
            icon: Server,
            color: 'accent-blue',
            sub: status.server_version?.slice(0, 30),
          },
          {
            label: 'Base de Datos',
            value: status.database ?? '—',
            icon: Database,
            color: 'accent-cyan',
            sub: 'Activa • Solo lectura',
          },
          {
            label: 'Módulos ERP',
            value: `${dictionary?.summary.detected_modules ?? 0} / ${dictionary?.summary.total_modules ?? 5}`,
            icon: BarChart3,
            color: 'accent-green',
            sub: 'Softland detectado',
          },
          {
            label: 'Total Registros',
            value: formatNumber(totalRecords),
            icon: Activity,
            color: 'accent-purple',
            sub: `${dictionary?.summary.softland_tables ?? 0} tablas Softland`,
          },
        ].map(card => {
          const Icon = card.icon
          return (
            <div key={card.label} className="bg-bg-card border border-bg-border rounded-xl p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-text-muted text-xs font-medium uppercase tracking-wider">{card.label}</span>
                <div className={`w-7 h-7 rounded-lg bg-${card.color}/10 flex items-center justify-center`}>
                  <Icon className={`w-3.5 h-3.5 text-${card.color}`} />
                </div>
              </div>
              <p className="text-text-primary font-bold text-lg leading-tight">{card.value}</p>
              {card.sub && <p className="text-text-muted text-xs mt-1 truncate">{card.sub}</p>}
            </div>
          )
        })}
      </div>

      {/* ERP Modules */}
      {dictionary && (
        <div>
          <div className="flex items-center gap-2 mb-4">
            <CheckCircle2 className="w-4 h-4 text-accent-green" />
            <h2 className="text-text-primary font-semibold text-base">Módulos Softland ERP Detectados</h2>
            <span className="text-text-muted text-xs">· {new Date(dictionary.generated_at).toLocaleString('es-CL')}</span>
          </div>
          <div className="grid grid-cols-5 gap-4">
            {dictionary.modules.map(m => <ModuleCard key={m.name} module={m} />)}
          </div>
        </div>
      )}

      {/* Table explorer */}
      <div>
        <div className="flex items-center gap-2 mb-4">
          <Table2 className="w-4 h-4 text-accent-blue" />
          <h2 className="text-text-primary font-semibold text-base">Explorador de Tablas</h2>
          <span className="ml-auto text-text-muted text-xs">{tables.length} tablas en {status.database}</span>
        </div>
        <TablePanel tables={tables} />
      </div>

      {/* Server version strip */}
      {status.server_version && (
        <div className="flex items-center gap-2 bg-bg-card border border-bg-border rounded-lg px-4 py-2.5">
          <Server className="w-3.5 h-3.5 text-text-muted flex-shrink-0" />
          <span className="text-text-muted text-xs font-mono">{status.server_version}</span>
        </div>
      )}
    </div>
  )
}
