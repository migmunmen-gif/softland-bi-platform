import clsx from 'clsx'
import { TrendingUp, TrendingDown, Info, AlertTriangle } from 'lucide-react'

interface Insight {
  categoria: string
  texto: string
  impacto: 'positivo' | 'negativo' | 'neutro'
  prioridad: number
  dato?: string | null
}

interface Props {
  insight: Insight
}

const CATEGORY_LABELS: Record<string, string> = {
  ventas: 'Ventas',
  rentabilidad: 'Rentabilidad',
  liquidez: 'Liquidez',
  costos: 'Costos',
  inventario: 'Inventario',
  comercial: 'Comercial',
  cambiario: 'Tipo de Cambio',
}

export function InsightCard({ insight }: Props) {
  const isPositive = insight.impacto === 'positivo'
  const isNegative = insight.impacto === 'negativo'

  return (
    <div className={clsx(
      'flex items-start gap-3 p-3.5 rounded-xl border transition-all',
      isPositive ? 'bg-accent-green/5 border-accent-green/20' :
      isNegative ? 'bg-red-500/5 border-red-500/20' :
      'bg-bg-elevated border-bg-border'
    )}>
      <div className={clsx(
        'w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5',
        isPositive ? 'bg-accent-green/10' : isNegative ? 'bg-red-500/10' : 'bg-bg-card'
      )}>
        {isPositive ? <TrendingUp className="w-3.5 h-3.5 text-accent-green" /> :
         isNegative ? <AlertTriangle className="w-3.5 h-3.5 text-red-400" /> :
         <Info className="w-3.5 h-3.5 text-text-muted" />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 mb-1">
          <span className={clsx(
            'text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded',
            isPositive ? 'text-accent-green bg-accent-green/10' :
            isNegative ? 'text-red-400 bg-red-500/10' :
            'text-text-muted bg-bg-card'
          )}>
            {CATEGORY_LABELS[insight.categoria] ?? insight.categoria}
          </span>
          {insight.dato && (
            <span className={clsx(
              'text-[10px] font-mono font-bold',
              isPositive ? 'text-accent-green' : isNegative ? 'text-red-400' : 'text-text-muted'
            )}>
              {insight.dato}
            </span>
          )}
        </div>
        <p className="text-text-secondary text-xs leading-relaxed">{insight.texto}</p>
      </div>
    </div>
  )
}
