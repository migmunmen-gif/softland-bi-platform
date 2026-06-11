import { useState, useCallback } from 'react'
import {
  Database, Server, User, Lock, ChevronDown, ChevronRight,
  CheckCircle2, XCircle, Loader2, Wifi, WifiOff, Eye, EyeOff,
  Shield, AlertTriangle, Zap, RefreshCw
} from 'lucide-react'
import clsx from 'clsx'
import { api } from '../../services/api'
import { useConnectionStore } from '../../store/connectionStore'
import type { AuthType, ConnectionConfig } from '../../types'

const DRIVERS = [
  'ODBC Driver 17 for SQL Server',
  'ODBC Driver 18 for SQL Server',
  'SQL Server Native Client 11.0',
  'SQL Server',
]

type Step = 'form' | 'testing' | 'connecting' | 'success' | 'error'

interface Props {
  onConnected: () => void
}

export function ConnectionModal({ onConnected }: Props) {
  const { config, setConfig, setStatus, setDictionary, setTables } = useConnectionStore()
  const [step, setStep] = useState<Step>('form')
  const [errorMsg, setErrorMsg] = useState('')
  const [errorCode, setErrorCode] = useState('')
  const [serverVersion, setServerVersion] = useState('')
  const [elapsed, setElapsed] = useState(0)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [testResult, setTestResult] = useState<'success' | 'error' | null>(null)
  const [databases, setDatabases] = useState<string[]>([])
  const [loadingDbs, setLoadingDbs] = useState(false)

  const update = useCallback((field: keyof ConnectionConfig, value: string | number | boolean) => {
    setConfig({ [field]: value })
    setTestResult(null)
  }, [setConfig])

  const handleLoadDatabases = async () => {
    if (!config.server) return
    setLoadingDbs(true)
    try {
      const res = await api.getDatabases(config)
      setDatabases(res.databases)
    } catch {
      setDatabases([])
    } finally {
      setLoadingDbs(false)
    }
  }

  const handleTest = async () => {
    setStep('testing')
    setTestResult(null)
    try {
      const res = await api.testConnection(config)
      setTestResult(res.success ? 'success' : 'error')
      if (!res.success) setErrorMsg(res.message)
      else setServerVersion(res.server_version)
      setElapsed(res.elapsed_ms)
    } catch (e: any) {
      setTestResult('error')
      setErrorMsg(e?.response?.data?.detail || 'Error al probar la conexión.')
    } finally {
      setStep('form')
    }
  }

  const handleConnect = async () => {
    setStep('connecting')
    setErrorMsg('')
    try {
      const res = await api.connect(config)
      if (!res.success) {
        setStep('error')
        setErrorMsg(res.message)
        setErrorCode(res.error_code)
        return
      }
      setServerVersion(res.server_version)
      setElapsed(res.elapsed_ms)
      setStatus({
        state: 'connected',
        connected: true,
        server: config.server,
        database: res.database || config.database,
        auth_type: config.authType,
        server_version: res.server_version,
      })
      setStep('success')
      setTimeout(async () => {
        try {
          const dict = await api.buildDictionary()
          setDictionary(dict)
          setTables(dict.all_tables)
        } catch { /* non-fatal */ }
        onConnected()
      }, 1800)
    } catch (e: any) {
      setStep('error')
      setErrorMsg(e?.response?.data?.detail || 'Error inesperado al conectar.')
      setErrorCode('UNEXPECTED_ERROR')
    }
  }

  const canConnect = config.server && config.database &&
    (config.authType === 'windows' || (config.username && config.password))

  // ── Step: connecting ────────────────────────────────────────────────
  if (step === 'connecting') {
    return (
      <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 animate-fade-in">
        <div className="bg-bg-card border border-bg-border rounded-2xl p-10 flex flex-col items-center gap-6 w-80 shadow-modal">
          <div className="relative">
            <div className="w-16 h-16 rounded-full border-2 border-accent-blue/20 flex items-center justify-center">
              <Loader2 className="w-8 h-8 text-accent-blue animate-spin" />
            </div>
            <div className="absolute inset-0 rounded-full border-2 border-accent-blue/40 animate-ping" />
          </div>
          <div className="text-center">
            <p className="text-text-primary font-semibold text-lg">Conectando a SQL Server</p>
            <p className="text-text-secondary text-sm mt-1">{config.server}</p>
            <p className="text-text-muted text-xs mt-1">{config.database}</p>
          </div>
          <div className="flex gap-1.5">
            {[0,1,2].map(i => (
              <div key={i} className="w-2 h-2 rounded-full bg-accent-blue animate-bounce"
                style={{ animationDelay: `${i * 0.15}s` }} />
            ))}
          </div>
        </div>
      </div>
    )
  }

  // ── Step: success ───────────────────────────────────────────────────
  if (step === 'success') {
    return (
      <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 animate-fade-in">
        <div className="bg-bg-card border border-accent-green/30 rounded-2xl p-10 flex flex-col items-center gap-6 w-96 shadow-modal shadow-glow-green">
          <div className="w-16 h-16 rounded-full bg-accent-green/10 border border-accent-green/30 flex items-center justify-center">
            <CheckCircle2 className="w-9 h-9 text-accent-green" />
          </div>
          <div className="text-center">
            <p className="text-accent-green font-bold text-xl">Conexión Exitosa</p>
            <p className="text-text-secondary text-sm mt-2">{config.server} / {config.database}</p>
            <p className="text-text-muted text-xs mt-1 font-mono">{serverVersion.slice(0, 60)}</p>
          </div>
          <div className="bg-bg-elevated rounded-lg px-4 py-2 text-text-secondary text-xs">
            Conectado en {elapsed}ms • Cargando módulos ERP...
          </div>
        </div>
      </div>
    )
  }

  // ── Main form ───────────────────────────────────────────────────────
  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fade-in">
      <div className="bg-bg-card border border-bg-border rounded-2xl shadow-modal w-full max-w-lg overflow-hidden animate-slide-up">

        {/* Header */}
        <div className="bg-gradient-to-r from-accent-blue/10 to-accent-purple/5 border-b border-bg-border px-6 py-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-accent-blue/10 border border-accent-blue/20 flex items-center justify-center">
              <Database className="w-5 h-5 text-accent-blue" />
            </div>
            <div>
              <h2 className="text-text-primary font-bold text-lg leading-none">Conectar a SQL Server</h2>
              <p className="text-text-muted text-xs mt-0.5">Softland ERP — Solo lectura</p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-5">

          {/* Server */}
          <div className="space-y-1.5">
            <label className="text-text-secondary text-xs font-medium uppercase tracking-wider flex items-center gap-1.5">
              <Server className="w-3.5 h-3.5" /> Servidor
            </label>
            <input
              type="text"
              placeholder="ej. SERVIDOR\SQLEXPRESS o 192.168.1.10"
              value={config.server}
              onChange={e => update('server', e.target.value)}
              className="w-full bg-bg-elevated border border-bg-border rounded-lg px-3.5 py-2.5 text-text-primary text-sm placeholder:text-text-muted
                         focus:outline-none focus:border-accent-blue focus:ring-1 focus:ring-accent-blue/30 transition-all"
            />
          </div>

          {/* Database */}
          <div className="space-y-1.5">
            <label className="text-text-secondary text-xs font-medium uppercase tracking-wider flex items-center gap-1.5">
              <Database className="w-3.5 h-3.5" /> Base de Datos
            </label>
            <div className="flex gap-2">
              {databases.length > 0 ? (
                <select
                  value={config.database}
                  onChange={e => update('database', e.target.value)}
                  className="flex-1 bg-bg-elevated border border-bg-border rounded-lg px-3.5 py-2.5 text-text-primary text-sm
                             focus:outline-none focus:border-accent-blue focus:ring-1 focus:ring-accent-blue/30 transition-all"
                >
                  <option value="">— Seleccionar base de datos —</option>
                  {databases.map(db => <option key={db} value={db}>{db}</option>)}
                </select>
              ) : (
                <input
                  type="text"
                  placeholder="Nombre de la base de datos"
                  value={config.database}
                  onChange={e => update('database', e.target.value)}
                  className="flex-1 bg-bg-elevated border border-bg-border rounded-lg px-3.5 py-2.5 text-text-primary text-sm placeholder:text-text-muted
                             focus:outline-none focus:border-accent-blue focus:ring-1 focus:ring-accent-blue/30 transition-all"
                />
              )}
              <button
                onClick={handleLoadDatabases}
                disabled={!config.server || loadingDbs}
                title="Explorar bases de datos"
                className="px-3 bg-bg-elevated border border-bg-border rounded-lg hover:border-accent-blue/50 transition-colors
                           disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {loadingDbs
                  ? <Loader2 className="w-4 h-4 text-accent-blue animate-spin" />
                  : <RefreshCw className="w-4 h-4 text-text-secondary" />}
              </button>
            </div>
          </div>

          {/* Auth type */}
          <div className="space-y-2">
            <label className="text-text-secondary text-xs font-medium uppercase tracking-wider flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5" /> Autenticación
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(['sql', 'windows'] as AuthType[]).map(type => (
                <button
                  key={type}
                  onClick={() => update('authType', type)}
                  className={clsx(
                    'px-4 py-2.5 rounded-lg border text-sm font-medium transition-all text-center',
                    config.authType === type
                      ? 'bg-accent-blue/10 border-accent-blue text-accent-blue-light'
                      : 'bg-bg-elevated border-bg-border text-text-secondary hover:border-accent-blue/40'
                  )}
                >
                  {type === 'sql' ? 'SQL Server' : 'Windows Auth'}
                </button>
              ))}
            </div>
          </div>

          {/* Credentials (SQL only) */}
          {config.authType === 'sql' && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-text-secondary text-xs font-medium uppercase tracking-wider flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5" /> Usuario
                </label>
                <input
                  type="text"
                  placeholder="sa"
                  value={config.username}
                  onChange={e => update('username', e.target.value)}
                  autoComplete="username"
                  className="w-full bg-bg-elevated border border-bg-border rounded-lg px-3.5 py-2.5 text-text-primary text-sm placeholder:text-text-muted
                             focus:outline-none focus:border-accent-blue focus:ring-1 focus:ring-accent-blue/30 transition-all"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-text-secondary text-xs font-medium uppercase tracking-wider flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" /> Contraseña
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="••••••••"
                    value={config.password}
                    onChange={e => update('password', e.target.value)}
                    autoComplete="current-password"
                    className="w-full bg-bg-elevated border border-bg-border rounded-lg px-3.5 py-2.5 pr-10 text-text-primary text-sm placeholder:text-text-muted
                               focus:outline-none focus:border-accent-blue focus:ring-1 focus:ring-accent-blue/30 transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(v => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-secondary transition-colors"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Windows auth notice */}
          {config.authType === 'windows' && (
            <div className="flex items-center gap-2 bg-accent-blue/5 border border-accent-blue/20 rounded-lg px-3.5 py-2.5">
              <Shield className="w-4 h-4 text-accent-blue flex-shrink-0" />
              <p className="text-text-secondary text-xs">
                Se usará la sesión Windows actual. No se requieren credenciales adicionales.
              </p>
            </div>
          )}

          {/* Advanced options */}
          <div>
            <button
              onClick={() => setShowAdvanced(v => !v)}
              className="flex items-center gap-1.5 text-text-muted text-xs hover:text-text-secondary transition-colors"
            >
              {showAdvanced ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              Opciones avanzadas
            </button>
            {showAdvanced && (
              <div className="mt-3 grid grid-cols-2 gap-3 animate-slide-up">
                <div className="space-y-1.5">
                  <label className="text-text-muted text-xs">Puerto</label>
                  <input
                    type="number"
                    value={config.port}
                    onChange={e => update('port', parseInt(e.target.value) || 1433)}
                    className="w-full bg-bg-elevated border border-bg-border rounded-lg px-3.5 py-2 text-text-primary text-sm
                               focus:outline-none focus:border-accent-blue transition-all"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-text-muted text-xs">Timeout (seg)</label>
                  <input
                    type="number"
                    value={config.timeout}
                    onChange={e => update('timeout', parseInt(e.target.value) || 30)}
                    className="w-full bg-bg-elevated border border-bg-border rounded-lg px-3.5 py-2 text-text-primary text-sm
                               focus:outline-none focus:border-accent-blue transition-all"
                  />
                </div>
                <div className="col-span-2 space-y-1.5">
                  <label className="text-text-muted text-xs">Driver ODBC</label>
                  <select
                    value={config.driver}
                    onChange={e => update('driver', e.target.value)}
                    className="w-full bg-bg-elevated border border-bg-border rounded-lg px-3.5 py-2 text-text-primary text-sm
                               focus:outline-none focus:border-accent-blue transition-all"
                  >
                    {DRIVERS.map(d => <option key={d} value={d}>{d}</option>)}
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Test result banner */}
          {testResult === 'success' && (
            <div className="flex items-center gap-2 bg-accent-green/5 border border-accent-green/30 rounded-lg px-3.5 py-2.5 animate-slide-up">
              <CheckCircle2 className="w-4 h-4 text-accent-green flex-shrink-0" />
              <div>
                <p className="text-accent-green text-xs font-medium">Prueba exitosa · {elapsed}ms</p>
                <p className="text-text-muted text-xs font-mono truncate">{serverVersion.slice(0, 55)}</p>
              </div>
            </div>
          )}
          {testResult === 'error' && (
            <div className="flex items-center gap-2 bg-red-500/5 border border-red-500/30 rounded-lg px-3.5 py-2.5 animate-slide-up">
              <XCircle className="w-4 h-4 text-red-400 flex-shrink-0" />
              <p className="text-red-400 text-xs">{errorMsg}</p>
            </div>
          )}

          {/* Error state */}
          {step === 'error' && (
            <div className="bg-red-500/5 border border-red-500/30 rounded-lg px-3.5 py-3 animate-slide-up">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-red-400 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="text-red-400 text-xs font-semibold">{errorCode.replace(/_/g, ' ')}</p>
                  <p className="text-text-secondary text-xs mt-0.5">{errorMsg}</p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 pb-6 flex items-center gap-3">
          <button
            onClick={handleTest}
            disabled={!canConnect || step === 'testing'}
            className="flex items-center gap-2 px-4 py-2.5 bg-bg-elevated border border-bg-border rounded-lg text-text-secondary text-sm font-medium
                       hover:border-accent-blue/40 hover:text-text-primary transition-all disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {step === 'testing'
              ? <><Loader2 className="w-4 h-4 animate-spin" />Probando...</>
              : <><Zap className="w-4 h-4" />Probar</>}
          </button>

          <button
            onClick={() => { setStep('form'); setErrorMsg(''); setErrorCode('') }}
            className="px-4 py-2.5 bg-bg-elevated border border-bg-border rounded-lg text-text-secondary text-sm hover:text-text-primary transition-all"
          >
            Cancelar
          </button>

          <button
            onClick={handleConnect}
            disabled={!canConnect || step === 'testing'}
            className="ml-auto flex items-center gap-2 px-6 py-2.5 bg-accent-blue hover:bg-accent-blue-dim rounded-lg text-white text-sm font-semibold
                       shadow-glow transition-all disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none"
          >
            <Wifi className="w-4 h-4" />
            Conectar
          </button>
        </div>

        {/* Read-only notice */}
        <div className="px-6 pb-4 flex items-center gap-2">
          <div className="flex-1 border-t border-bg-border" />
          <span className="text-text-disabled text-xs flex items-center gap-1">
            <Shield className="w-3 h-3" /> Modo solo lectura — Softland ERP protegido
          </span>
          <div className="flex-1 border-t border-bg-border" />
        </div>
      </div>
    </div>
  )
}
