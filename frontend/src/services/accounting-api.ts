import axios from 'axios'

const http = axios.create({ baseURL: '/api/v1/accounting', timeout: 180000 })

export const accountingApi = {
  // ── Períodos disponibles ────────────────────────────────────────────
  availablePeriods: () =>
    http.get('/available-periods').then(r => r.data),

  // ── Balance Clasificado ─────────────────────────────────────────────
  balanceClasificado: (resync = false, year?: number, month?: number) =>
    http.get('/balance-clasificado', {
      params: { ...(resync ? { resync: true } : {}), ...(year ? { year } : {}), ...(month ? { month } : {}) },
    }).then(r => r.data),

  // ── Comparación multi-año ───────────────────────────────────────────
  balanceComparison: (years: number[], month?: number) =>
    http.get('/balance-comparison', {
      params: { years: years.join(','), ...(month ? { month } : {}) },
    }).then(r => r.data),

  // ── Ratios Financieros ──────────────────────────────────────────────
  ratios: (periodos = 13) =>
    http.get('/ratios', { params: { periodos } }).then(r => r.data),

  // ── Flujo de Caja Indirecto ─────────────────────────────────────────
  cashflowIndirect: (meses = 13) =>
    http.get('/cashflow-indirect', { params: { meses } }).then(r => r.data),

  // ── Account Analysis ────────────────────────────────────────────────
  accountSummary: (periodos = 3) =>
    http.get('/account-summary', { params: { periodos } }).then(r => r.data),

  accountMovements: (code: string, meses = 6, page = 1, pageSize = 100) =>
    http.get(`/account-movements/${encodeURIComponent(code)}`, {
      params: { meses, page, page_size: pageSize },
    }).then(r => r.data),

  anomalies: (periodos = 6) =>
    http.get('/anomalies', { params: { periodos } }).then(r => r.data),

  searchAccounts: (q: string, limit = 30) =>
    http.get('/search-accounts', { params: { q, limit } }).then(r => r.data),

  // ── Account Mapping ─────────────────────────────────────────────────
  getMapping: (financial_type?: string, statement_type?: string) =>
    http.get('/account-mapping', {
      params: { financial_type, statement_type },
    }).then(r => r.data),

  syncMapping: (force = false) =>
    http.post('/account-mapping/sync', null, { params: { force } }).then(r => r.data),

  updateMapping: (code: string, updates: Record<string, unknown>) =>
    http.put(`/account-mapping/${encodeURIComponent(code)}`, updates).then(r => r.data),

  // ── Summary (multi-call bundle) ─────────────────────────────────────
  financialIntelligenceSummary: () =>
    http.get('/financial-intelligence-summary').then(r => r.data),

  // ── Panel Operación / Tributario (Fase 1) ──────────────────────────
  panels: (year?: number, month?: number) =>
    http.get('/panels', {
      params: { ...(year ? { year } : {}), ...(month ? { month } : {}) },
    }).then(r => r.data),

  panelsPeriods: () =>
    http.get('/panels-periods').then(r => r.data),
}
