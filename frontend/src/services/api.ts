import axios from 'axios'
import type {
  ConnectionConfig, ConnectionResult, ConnectionStatus,
  TableInfo, ColumnInfo, ERPModule, ERPDictionary
} from '../types'

const http = axios.create({ baseURL: '/api/v1', timeout: 60000 })

function toBackendPayload(cfg: ConnectionConfig) {
  return {
    server: cfg.server,
    database: cfg.database,
    auth_type: cfg.authType,
    username: cfg.username || undefined,
    password: cfg.password || undefined,
    port: cfg.port,
    timeout: cfg.timeout,
    driver: cfg.driver,
    trust_server_certificate: cfg.trustServerCertificate,
  }
}

export const api = {
  // ── Connection ──────────────────────────────────────────────────────
  testConnection: (cfg: ConnectionConfig): Promise<ConnectionResult> =>
    http.post('/connections/test', toBackendPayload(cfg)).then(r => r.data),

  connect: (cfg: ConnectionConfig): Promise<ConnectionResult> =>
    http.post('/connections/connect', toBackendPayload(cfg)).then(r => r.data),

  disconnect: (): Promise<{ message: string }> =>
    http.delete('/connections/disconnect').then(r => r.data),

  getStatus: (): Promise<ConnectionStatus> =>
    http.get('/connections/status').then(r => r.data),

  getDatabases: (cfg: Omit<ConnectionConfig, 'database'>): Promise<{ databases: string[] }> =>
    http.get('/connections/databases', {
      params: {
        server: cfg.server,
        auth_type: cfg.authType,
        username: cfg.username || undefined,
        password: cfg.password || undefined,
        driver: cfg.driver,
        port: cfg.port,
        timeout: cfg.timeout,
      }
    }).then(r => r.data),

  // ── Explorer ────────────────────────────────────────────────────────
  getTables: (): Promise<{ tables: TableInfo[] }> =>
    http.get('/explorer/tables').then(r => r.data),

  getColumns: (table: string, schema = 'dbo'): Promise<{ table: string; columns: ColumnInfo[] }> =>
    http.get(`/explorer/tables/${table}/columns`, { params: { schema } }).then(r => r.data),

  previewTable: (table: string, limit = 50): Promise<{ columns: string[]; rows: Record<string, string | null>[] }> =>
    http.get(`/explorer/tables/${table}/preview`, { params: { limit } }).then(r => r.data),

  getRowCount: (table: string): Promise<{ table: string; row_count: number }> =>
    http.get(`/explorer/tables/${table}/count`).then(r => r.data),

  executeQuery: (sql: string, maxRows = 500): Promise<{ columns: string[]; rows: Record<string, unknown>[]; count: number }> =>
    http.post('/explorer/query', { sql, max_rows: maxRows }).then(r => r.data),

  detectERP: (): Promise<{ modules: ERPModule[]; total_detected: number; total_modules: number }> =>
    http.get('/explorer/erp/detect').then(r => r.data),

  buildDictionary: (): Promise<ERPDictionary> =>
    http.get('/explorer/erp/dictionary').then(r => r.data),

  getLastActivity: (): Promise<Record<string, string | null>> =>
    http.get('/explorer/erp/activity').then(r => r.data),

  getSchema: (): Promise<{ schema: string }> =>
    http.get('/explorer/schema').then(r => r.data),

  filterTable: (req: {
    table: string
    schema: string
    filters: Record<string, string>
    limit: number
    offset: number
    order_by: string
    order_dir: string
  }): Promise<{
    columns: string[]
    rows: Record<string, string | null>[]
    total: number
    count: number
    limit: number
    offset: number
  }> =>
    http.post('/explorer/filter', req).then(r => r.data),

  health: () => axios.get('/api/health').then(r => r.data),
}
