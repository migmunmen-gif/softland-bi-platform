import clsx from 'clsx'
import { AlertTriangle, AlertCircle, Info, CheckCircle2 } from 'lucide-react'

interface Risk {
  id: string
  titulo: string
  descripcion: string
  nivel: 'bajo' | 'medio' | 'alto' | 'crítico'
  categoria: string
  valor_actual: number
  valor_referencia: number
  unidad: string
  semaforo: string
  recomendacion?: string
}

interface Props { risk: Risk; compact?: boolean }

const NIVEL_CONFIG = {
  crítico: { bg: 'bg-red-500/8',   border: 'border-red-500/30',   text: 'text-red-400',    badge: 'bg-red-500/15 text-red-400',    icon: AlertTriangle },
  alto:    { bg: 'bg-red-500/5',   border: 'border-red-500/20',   text: 'text-red-400',    badge: 'bg-red-500/10 text-red-400',    icon: AlertCircle },
  medio:   { bg: 'bg-amber-500/5', border: 'border-amber-500/20', text: 'text-amber-400',  badge: 'bg-amber-500/10 text-amber-400', icon: AlertTriangle },
  bajo:    { bg: 'bg-accent-green/5', border: 'border-accent-green/20', text: 'text-accent-green', badge: 'bg-accent-green/10 text-accent-green', icon: CheckCircle2 },
}

export function RiskBadge({ risk, compact }: Props) {
  const cfg = NIVEL_CONFIG[risk.nivel] ?? NIVEL_CONFIG.medio
  const Icon = cfg.icon

  if (compact) {
    return (
      <div className={clsx('flex items-center gap-2 px-3 py-2 rounded-lg border', cfg.bg, cfg.border)}>
        <Icon className={clsx('w-3.5 h-3.5 flex-shrink-0', cfg.text)} />
        <span className="text-text-secondary text-xs truncate">{risk.titulo}</span>
        <span className={clsx('ml-auto text-[10px] font-semibold px-1.5 py-0.5 rounded uppercase', cfg.badge)}>
          {risk.nivel}
        </span>
      </div>
    )
  }

  return (
    <div className={clsx('rounded-xl border p-4', cfg.bg, cfg.border)}>
      <div className="flex items-start gap-3">
        <div className={clsx('w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0', cfg.badge.split(' ')[0])}>
          <Icon className={clsx('w-4 h-4', cfg.text)} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <h4 className="text-text-primary text-sm font-semibold">{risk.titulo}</h4>
            <span className={clsx('text-[10px] font-bold uppercase px-1.5 py-0.5 rounded', cfg.badge)}>
              {risk.nivel}
            </span>
          </div>
          <p className="text-text-secondary text-xs leading-relaxed">{risk.descripcion}</p>
          {risk.valor_actual !== undefined && (
            <div className="flex items-center gap-3 mt-2">
              <span className="text-text-muted text-xs">
                Actual: <span className={clsx('font-bold', cfg.text)}>{risk.valor_actual}{risk.unidad}</span>
              </span>
              <span className="text-text-muted text-xs">
                Umbral: <span className="text-text-secondary font-medium">{risk.valor_referencia}{risk.unidad}</span>
              </span>
            </div>
          )}
          {risk.recomendacion && (
            <p className="text-text-muted text-[11px] mt-2 italic border-l-2 border-bg-border pl-2">
              {risk.recomendacion}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
