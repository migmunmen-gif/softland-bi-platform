import clsx from 'clsx'
import {
  LayoutDashboard, TrendingUp, ShoppingCart, AlertTriangle,
  Zap, BarChart3, Database, ChevronRight, Activity,
  DollarSign, Filter, BookOpen
} from 'lucide-react'

export type PageId =
  | 'executive' | 'financial' | 'commercial'
  | 'risk' | 'forecast' | 'erp' | 'query' | 'accounting'

interface NavItem {
  id: PageId
  label: string
  sublabel: string
  Icon: React.FC<{ className?: string }>
  color: string
}

const NAV_ITEMS: NavItem[] = [
  { id: 'executive',  label: 'Executive',        sublabel: 'Vista gerencial',          Icon: LayoutDashboard, color: 'accent-blue' },
  { id: 'financial',  label: 'Financiero',        sublabel: 'Balance · P&L · Flujo',    Icon: DollarSign,      color: 'accent-green' },
  { id: 'accounting', label: 'Análisis Contable', sublabel: 'Cuentas · Ratios · Mapping', Icon: BookOpen,       color: 'accent-purple' },
  { id: 'commercial', label: 'Comercial',         sublabel: 'Ventas · Clientes',        Icon: TrendingUp,      color: 'accent-cyan' },
  { id: 'risk',       label: 'Risk Center',       sublabel: 'Alertas · Semáforos',      Icon: AlertTriangle,   color: 'accent-amber' },
  { id: 'forecast',   label: 'Forecast',          sublabel: 'Proyecciones',             Icon: Zap,             color: 'accent-purple' },
  { id: 'erp',        label: 'ERP Explorer',      sublabel: 'Tablas · Módulos',         Icon: Database,        color: 'text-secondary' },
  { id: 'query',      label: 'Data Query',        sublabel: 'Filtros · ETL · Columnas', Icon: Filter,          color: 'accent-cyan' },
]

interface Props {
  active: PageId
  onChange: (id: PageId) => void
  server: string | null
  database: string | null
}

export function Sidebar({ active, onChange, server, database }: Props) {
  return (
    <aside className="w-56 flex-shrink-0 bg-bg-secondary border-r border-bg-border flex flex-col min-h-screen">
      {/* Logo */}
      <div className="px-4 py-5 border-b border-bg-border">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-accent-blue flex items-center justify-center flex-shrink-0">
            <BarChart3 className="w-4 h-4 text-white" />
          </div>
          <div className="min-w-0">
            <p className="text-text-primary text-sm font-bold leading-none">Enterprise</p>
            <p className="text-text-muted text-[10px] mt-0.5">Intelligence Platform</p>
          </div>
        </div>
      </div>

      {/* Connection status */}
      <div className="px-3 py-3 border-b border-bg-border">
        <div className="flex items-center gap-2 bg-accent-green/5 border border-accent-green/20 rounded-lg px-2.5 py-2">
          <div className="w-1.5 h-1.5 rounded-full bg-accent-green animate-pulse flex-shrink-0" />
          <div className="min-w-0">
            <p className="text-accent-green text-[10px] font-medium truncate">{server || 'Conectado'}</p>
            <p className="text-text-muted text-[10px] truncate">{database || ''}</p>
          </div>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-2 py-3 space-y-0.5">
        <p className="text-text-disabled text-[9px] font-semibold uppercase tracking-widest px-2 pb-2 pt-1">
          Módulos
        </p>
        {NAV_ITEMS.map(item => {
          const Icon = item.Icon
          const isActive = active === item.id
          return (
            <button
              key={item.id}
              onClick={() => onChange(item.id)}
              className={clsx(
                'w-full flex items-center gap-2.5 px-2.5 py-2.5 rounded-lg text-left transition-all group',
                isActive
                  ? 'bg-accent-blue/10 border border-accent-blue/20'
                  : 'hover:bg-bg-elevated border border-transparent'
              )}
            >
              <div className={clsx(
                'w-7 h-7 rounded-md flex items-center justify-center flex-shrink-0 transition-all',
                isActive ? `bg-${item.color}/15` : 'bg-bg-elevated group-hover:bg-bg-card'
              )}>
                <Icon className={clsx('w-3.5 h-3.5', isActive ? `text-${item.color}` : 'text-text-muted group-hover:text-text-secondary')} />
              </div>
              <div className="min-w-0 flex-1">
                <p className={clsx('text-xs font-semibold leading-none', isActive ? 'text-text-primary' : 'text-text-secondary')}>
                  {item.label}
                </p>
                <p className="text-[10px] text-text-muted mt-0.5 truncate">{item.sublabel}</p>
              </div>
              {isActive && <ChevronRight className="w-3 h-3 text-accent-blue flex-shrink-0" />}
            </button>
          )
        })}
      </nav>

      {/* Footer */}
      <div className="px-3 pb-4 pt-2 border-t border-bg-border">
        <p className="text-text-disabled text-[9px] text-center">v1.0 · Solo lectura · Softland ERP</p>
      </div>
    </aside>
  )
}
