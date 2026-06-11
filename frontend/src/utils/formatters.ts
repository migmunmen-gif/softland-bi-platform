/**
 * Shared financial formatters — single source of truth.
 * Import from here instead of defining fmtM/fmtCLP locally in each module.
 */

/**
 * CLP amounts abreviados.
 * Escala correcta para español chileno:
 *   MM = miles de millones  (10^9)  — NO "B" que en español = billón = 10^12
 *   M  = millones           (10^6)
 */
export function fmtCLP(v: number, digits = 1): string {
  if (!isFinite(v) || v === 0) return '$0'
  const abs  = Math.abs(v)
  const sign = v < 0 ? '-' : ''
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(digits)} Bill.`  // billón real
  if (abs >= 1e9)  return `${sign}$${(abs / 1e9 ).toFixed(digits)} MM`     // miles de millones
  if (abs >= 1e6)  return `${sign}$${(abs / 1e6 ).toFixed(digits)} M`      // millones
  if (abs >= 1e3)  return `${sign}$${(abs / 1e3 ).toFixed(0)} K`
  return `${sign}$${Math.round(abs).toLocaleString('es-CL')}`
}

/**
 * Formato financiero para TABLAS: siempre en millones, con 3 decimales
 * para evitar pérdida de precisión en tablas contables.
 * Ejemplo: $1.234.567.890 → "$1.235 M"
 *          $456.789.012   → "$456,8 M"
 */
export function fmtM(v: number): string {
  if (v == null || !isFinite(v) || v === 0) return '—'
  const abs  = Math.abs(v)
  const sign = v < 0 ? '-' : ''
  const m    = abs / 1e6
  if (m >= 1000) {
    // Mostrar como miles de millones con 1 decimal: "$1.234,5 M"
    return `${sign}$${m.toLocaleString('es-CL', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} M`
  }
  if (m >= 100)  return `${sign}$${m.toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} M`
  if (m >= 10)   return `${sign}$${m.toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} M`
  if (m >= 0.1)  return `${sign}$${m.toLocaleString('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} M`
  // Menos de 100K — mostrar en miles
  const k = abs / 1e3
  return `${sign}$${k.toLocaleString('es-CL', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} K`
}

/** Full CLP with dot-thousands: $1.234.567 */
export function fmtCLPFull(v: number): string {
  if (!isFinite(v)) return '$0'
  const abs  = Math.abs(v)
  const sign = v < 0 ? '-' : ''
  const n    = Math.round(abs).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${sign}$${n}`
}

/** Percentage: 12.3% */
export function fmtPct(v: number, digits = 1): string {
  if (!isFinite(v)) return '0.0%'
  return `${v.toFixed(digits)}%`
}

/** Days: 45 días */
export function fmtDays(v: number): string {
  return `${Math.round(v)} días`
}

/** Multiples: 2.34x */
export function fmtX(v: number, digits = 2): string {
  return `${v.toFixed(digits)}x`
}

/** Integer with locale separators */
export function fmtInt(v: number): string {
  return Math.round(v).toLocaleString('es-CL')
}

/** Variation badge: +12.3% or −5.1% */
export function fmtVar(v: number | null | undefined, digits = 1): string {
  if (v == null || !isFinite(v)) return '—'
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}%`
}

// ─── Tailwind class helpers ───────────────────────────────────────────────────

/** Text color for a variation value */
export function varTextClass(v: number | null | undefined, higherIsBetter = true): string {
  if (v == null) return 'text-text-muted'
  const good = higherIsBetter ? v > 0 : v < 0
  return good ? 'text-emerald-400' : v === 0 ? 'text-text-muted' : 'text-red-400'
}

/** Badge background + text for a variation value */
export function varBadgeClass(v: number | null | undefined, higherIsBetter = true): string {
  if (v == null) return 'bg-bg-elevated text-text-muted'
  const good = higherIsBetter ? v > 0 : v < 0
  if (good) return 'bg-emerald-500/10 text-emerald-400'
  if (v === 0) return 'bg-bg-elevated text-text-muted'
  return 'bg-red-500/10 text-red-400'
}
