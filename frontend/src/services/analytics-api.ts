import axios from 'axios'

const http = axios.create({ baseURL: '/api/v1/analytics', timeout: 120000 })

export const analyticsApi = {
  // Executive
  executiveSummary: () => http.get('/executive-summary').then(r => r.data),
  executiveIntelligence: () => http.get('/executive-intelligence').then(r => r.data),
  allKpis: () => http.get('/kpis').then(r => r.data),
  risks: () => http.get('/risks').then(r => r.data),
  insights: () => http.get('/insights').then(r => r.data),

  // Financial
  balanceSheet: () => http.get('/financials/balance-sheet').then(r => r.data),
  incomeStatement: (periodos = 13, year?: number, month?: number, modo = 'mensual') =>
    http.get('/financials/income-statement', {
      params: {
        periodos,
        ...(modo !== 'mensual' ? { modo } : {}),
        ...(year  ? { year }  : {}),
        ...(month ? { month } : {}),
      },
    }).then(r => r.data),
  verticalAnalysis: () => http.get('/financials/vertical-analysis').then(r => r.data),
  horizontalAnalysis: (periodos = 13) => http.get('/financials/horizontal-analysis', { params: { periodos } }).then(r => r.data),
  cashflow: (meses = 13) => http.get('/financials/cashflow', { params: { meses } }).then(r => r.data),
  lineaCuentas: (categoria: string, periodo?: string) =>
    http.get('/financials/linea-cuentas', { params: { categoria, ...(periodo ? { periodo } : {}) } }).then(r => r.data),

  // Commercial — existing
  ventasEvolucion: (meses = 13) => http.get('/commercial/ventas-evolucion', { params: { meses } }).then(r => r.data),
  topClientes: (meses = 3, top_n = 10) => http.get('/commercial/top-clientes', { params: { meses, top_n } }).then(r => r.data),
  topProductos: (meses = 3, top_n = 15) => http.get('/commercial/top-productos', { params: { meses, top_n } }).then(r => r.data),
  porCanal: (meses = 3) => http.get('/commercial/por-canal', { params: { meses } }).then(r => r.data),
  porVendedor: (meses = 3, top_n = 10) => http.get('/commercial/por-vendedor', { params: { meses, top_n } }).then(r => r.data),
  comprasEvolucion: (meses = 13) => http.get('/commercial/compras-evolucion', { params: { meses } }).then(r => r.data),
  topProveedores: (meses = 3, top_n = 10) => http.get('/commercial/top-proveedores', { params: { meses, top_n } }).then(r => r.data),
  // Commercial — Phase 1 additions
  commercialOverview: () => http.get('/commercial/overview').then(r => r.data),
  agingCxc: () => http.get('/commercial/aging-cxc').then(r => r.data),
  paretoClientes: (meses = 3) => http.get('/commercial/pareto-clientes', { params: { meses } }).then(r => r.data),
  paretoProductos: (meses = 3) => http.get('/commercial/pareto-productos', { params: { meses } }).then(r => r.data),
  margenProductos: (meses = 3) => http.get('/commercial/margen-productos', { params: { meses } }).then(r => r.data),
  ventasDetalle: (p: { anio?: number; mes?: number; cod_cliente?: string; meses?: number } = {}) =>
    http.get('/commercial/ventas-detalle', { params: { meses: 24, ...p } }).then(r => r.data),
  ventasDashboard: (p: { anio?: number; mes?: number; cliente?: string; granularidad?: string } = {}) =>
    http.get('/commercial/ventas-dashboard', { params: p }).then(r => r.data),

  // Forecast
  forecastVentas: (n_meses = 6) => http.get('/forecast/ventas', { params: { n_meses } }).then(r => r.data),
  forecastResultados: (n_meses = 6) => http.get('/forecast/resultados', { params: { n_meses } }).then(r => r.data),
  forecastFlujoCaja: (n_meses = 6) => http.get('/forecast/flujo-caja', { params: { n_meses } }).then(r => r.data),
}
