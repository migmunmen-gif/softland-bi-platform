import { create } from 'zustand'
import type { ConnectionConfig, ConnectionStatus, ERPDictionary, TableInfo } from '../types'

interface ConnectionStore {
  config: ConnectionConfig
  status: ConnectionStatus
  dictionary: ERPDictionary | null
  tables: TableInfo[]
  isLoading: boolean

  setConfig: (cfg: Partial<ConnectionConfig>) => void
  setStatus: (s: ConnectionStatus) => void
  setDictionary: (d: ERPDictionary) => void
  setTables: (t: TableInfo[]) => void
  setLoading: (v: boolean) => void
  reset: () => void
}

const defaultConfig: ConnectionConfig = {
  server: '',
  database: '',
  authType: 'sql',
  username: '',
  password: '',
  port: 1433,
  timeout: 30,
  driver: 'ODBC Driver 17 for SQL Server',
  trustServerCertificate: true,
}

const defaultStatus: ConnectionStatus = {
  state: 'disconnected',
  connected: false,
  server: null,
  database: null,
  auth_type: null,
  server_version: '',
}

export const useConnectionStore = create<ConnectionStore>((set) => ({
  config: defaultConfig,
  status: defaultStatus,
  dictionary: null,
  tables: [],
  isLoading: false,

  setConfig: (cfg) => set((s) => ({ config: { ...s.config, ...cfg } })),
  setStatus: (status) => set({ status }),
  setDictionary: (dictionary) => set({ dictionary }),
  setTables: (tables) => set({ tables }),
  setLoading: (isLoading) => set({ isLoading }),
  reset: () => set({ config: defaultConfig, status: defaultStatus, dictionary: null, tables: [] }),
}))
