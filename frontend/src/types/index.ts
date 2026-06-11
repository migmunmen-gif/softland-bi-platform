export type AuthType = 'sql' | 'windows'
export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error' | 'timeout'

export interface ConnectionConfig {
  server: string
  database: string
  authType: AuthType
  username: string
  password: string
  port: number
  timeout: number
  driver: string
  trustServerCertificate: boolean
}

export interface ConnectionResult {
  success: boolean
  state: ConnectionState
  message: string
  server_version: string
  database: string
  elapsed_ms: number
  error_code: string
}

export interface ConnectionStatus {
  state: ConnectionState
  connected: boolean
  server: string | null
  database: string | null
  auth_type: AuthType | null
  server_version: string
}

export interface TableInfo {
  schema: string
  name: string
  type: string
  row_count: number
  label?: string
  description?: string
  key_fields?: string[]
  is_softland?: boolean
}

export interface ColumnInfo {
  name: string
  data_type: string
  max_length: number | null
  nullable: boolean
  default: string | null
  position: number
  is_pk: boolean
}

export interface ERPModule {
  name: string
  display_name: string
  total_tables: number
  detected_tables: string[]
  missing_tables: string[]
  coverage_pct: number
  record_counts: Record<string, number>
  is_detected: boolean
  total_records: number
}

export interface ERPDictionary {
  generated_at: string
  modules: ERPModule[]
  all_tables: TableInfo[]
  summary: {
    total_tables: number
    softland_tables: number
    detected_modules: number
    total_modules: number
    total_softland_records: number
  }
}
