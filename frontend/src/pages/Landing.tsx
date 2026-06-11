import { Database, Shield, Zap, BarChart3, TrendingUp, Lock, Server, Activity } from 'lucide-react'

interface Props {
  onConnect: () => void
}

export function LandingPage({ onConnect }: Props) {
  return (
    <div className="min-h-screen bg-bg-primary flex flex-col">

      {/* Nav */}
      <nav className="border-b border-bg-border px-8 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-accent-blue flex items-center justify-center">
            <BarChart3 className="w-4.5 h-4.5 text-white" />
          </div>
          <span className="text-text-primary font-bold text-base tracking-tight">Enterprise Intelligence</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-text-muted text-xs px-3 py-1 rounded-full border border-bg-border">
            Softland ERP · SQL Server
          </span>
        </div>
      </nav>

      {/* Hero */}
      <div className="flex-1 flex items-center justify-center px-8 py-16">
        <div className="max-w-3xl w-full text-center space-y-8">

          {/* Badge */}
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full border border-accent-blue/30 bg-accent-blue/5 text-accent-blue-light text-xs font-medium">
            <div className="w-1.5 h-1.5 rounded-full bg-accent-green animate-pulse" />
            Plataforma de Inteligencia Empresarial
          </div>

          <div className="space-y-4">
            <h1 className="text-5xl font-bold tracking-tight leading-tight">
              <span className="text-text-primary">Inteligencia Financiera</span>
              <br />
              <span className="text-gradient-blue">conectada a Softland ERP</span>
            </h1>
            <p className="text-text-secondary text-xl leading-relaxed max-w-2xl mx-auto">
              Conecte directamente a SQL Server y transforme sus datos de Softland en
              inteligencia ejecutiva. Sin exportaciones, sin archivos intermedios.
            </p>
          </div>

          {/* CTA */}
          <div className="flex items-center justify-center gap-4">
            <button
              onClick={onConnect}
              className="flex items-center gap-3 px-8 py-4 bg-accent-blue hover:bg-accent-blue-dim rounded-xl text-white font-semibold text-base
                         shadow-glow transition-all hover:scale-105 active:scale-100"
            >
              <Database className="w-5 h-5" />
              Conectar a SQL Server
            </button>
            <div className="text-text-muted text-sm">
              Similar a Power BI · Azure Data Studio
            </div>
          </div>

          {/* Feature grid */}
          <div className="grid grid-cols-3 gap-4 mt-12">
            {[
              {
                icon: Zap,
                title: 'Conexión Real',
                desc: 'pyodbc + SQLAlchemy directo a SQL Server. Sin intermediarios.',
                color: 'accent-amber',
              },
              {
                icon: Shield,
                title: 'Solo Lectura',
                desc: 'Softland ERP protegido. Jamás INSERT, UPDATE o DELETE.',
                color: 'accent-green',
              },
              {
                icon: Activity,
                title: 'Detección Automática',
                desc: 'Detecta módulos Softland: Contabilidad, Ventas, RRHH y más.',
                color: 'accent-blue',
              },
              {
                icon: Server,
                title: 'SQL & Windows Auth',
                desc: 'SQL Server Authentication y Windows Authentication soportados.',
                color: 'accent-purple',
              },
              {
                icon: TrendingUp,
                title: 'Inteligencia Ejecutiva',
                desc: 'Transforma datos ERP en KPIs y dashboards gerenciales.',
                color: 'accent-cyan',
              },
              {
                icon: Lock,
                title: 'Credenciales Seguras',
                desc: 'Credenciales en memoria únicamente. Nunca se persisten.',
                color: 'accent-red',
              },
            ].map(f => {
              const Icon = f.icon
              return (
                <div key={f.title} className="bg-bg-card border border-bg-border rounded-xl p-5 text-left hover:border-accent-blue/20 transition-all group">
                  <div className={`w-9 h-9 rounded-lg bg-${f.color}/10 border border-${f.color}/20 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform`}>
                    <Icon className={`w-4.5 h-4.5 text-${f.color}`} />
                  </div>
                  <h3 className="text-text-primary text-sm font-semibold">{f.title}</h3>
                  <p className="text-text-muted text-xs mt-1 leading-relaxed">{f.desc}</p>
                </div>
              )
            })}
          </div>

          {/* Softland tables strip */}
          <div className="mt-8 bg-bg-card border border-bg-border rounded-xl p-5">
            <p className="text-text-muted text-xs font-medium uppercase tracking-wider mb-3">
              Tablas Softland detectadas automáticamente
            </p>
            <div className="flex flex-wrap gap-2 justify-center">
              {[
                'CWMOVIM', 'CWCPBTE', 'CWPCTAS', 'CWTAUXI', 'NW_NVENTA', 'NW_DETNV',
                'IW_TPROD', 'IW_GMOVI', 'OWORDENCOM', 'PWDOCCOM', 'SW_PERSONAL',
                'CWTCCos', 'CWSalDetCta', 'CWMovEF'
              ].map(t => (
                <span key={t} className="px-2.5 py-1 bg-bg-elevated border border-bg-border rounded-md text-text-muted text-[11px] font-mono hover:text-accent-blue hover:border-accent-blue/30 transition-colors cursor-default">
                  {t}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="border-t border-bg-border px-8 py-4 flex items-center justify-between">
        <span className="text-text-disabled text-xs">Enterprise Intelligence Platform v1.0</span>
        <span className="text-text-disabled text-xs">FastAPI · React · SQL Server · Softland ERP</span>
      </div>
    </div>
  )
}
