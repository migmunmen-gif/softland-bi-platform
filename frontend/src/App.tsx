import { useState, useEffect } from 'react'
import { ConnectionModal } from './components/ConnectionModal/ConnectionModal'
import { ConnectionDashboard } from './components/Dashboard/ConnectionDashboard'
import { AppLayout } from './components/layout/AppLayout'
import { LandingPage } from './pages/Landing'
import { ExecutiveDashboard } from './pages/Executive/ExecutiveDashboard'
import { FinancialIntelligence } from './pages/Financial/FinancialIntelligence'
import { CommercialIntelligence } from './pages/Commercial/CommercialIntelligence'
import { RiskCenter } from './pages/Risk/RiskCenter'
import { ForecastCenter } from './pages/Forecast/ForecastCenter'
import { DataQueryExplorer } from './pages/ETL/DataQueryExplorer'
import { AccountAnalysis } from './pages/Accounting/AccountAnalysis'
import { useConnectionStore } from './store/connectionStore'
import { api } from './services/api'
import type { PageId } from './components/layout/Sidebar'

type Screen = 'landing' | 'dashboard'

const PAGE_META: Record<PageId, { title: string; subtitle: string }> = {
  executive:  { title: 'Executive Intelligence',   subtitle: 'Vista ejecutiva consolidada · KPIs · Insights · Alertas' },
  financial:  { title: 'Financial Intelligence',   subtitle: 'Balance General · Estado de Resultados · Flujo de Caja · Ratios CFO' },
  accounting: { title: 'Análisis Contable',        subtitle: 'Cuentas · Drill-down · Anomalías · Clasificación Financiera' },
  commercial: { title: 'Commercial Intelligence',  subtitle: 'Ventas · Clientes · Productos · Proveedores' },
  risk:       { title: 'Risk Center',              subtitle: 'Alertas automáticas · Semáforos · Scoring de riesgo' },
  forecast:   { title: 'Forecast Center',          subtitle: 'Proyecciones · Escenarios · Tendencias futuras' },
  erp:        { title: 'ERP Explorer',             subtitle: 'Tablas · Módulos Softland · Metadata SQL Server' },
  query:      { title: 'Data Query Explorer',      subtitle: 'Filtros por columna · Búsqueda en crudo · Preparación ETL' },
}

export default function App() {
  const { status, setStatus, reset } = useConnectionStore()
  const [screen, setScreen] = useState<Screen>('landing')
  const [showModal, setShowModal] = useState(false)
  const [activePage, setActivePage] = useState<PageId>('executive')

  useEffect(() => {
    api.getStatus().then(s => {
      if (s.connected) {
        setStatus(s)
        setScreen('dashboard')
      }
    }).catch(() => {})
  }, [])

  const handleConnected = () => {
    setShowModal(false)
    setScreen('dashboard')
  }

  const handleDisconnect = () => {
    reset()
    setScreen('landing')
    setActivePage('executive')
  }

  if (screen === 'dashboard') {
    const meta = PAGE_META[activePage]
    return (
      <AppLayout
        activePage={activePage}
        onPageChange={setActivePage}
        onDisconnect={handleDisconnect}
        title={meta.title}
        subtitle={meta.subtitle}
      >
        {activePage === 'executive'  && <ExecutiveDashboard onNavigate={(page) => setActivePage(page as PageId)} />}
        {activePage === 'financial'  && <FinancialIntelligence />}
        {activePage === 'accounting' && <AccountAnalysis />}
        {activePage === 'commercial' && <CommercialIntelligence />}
        {activePage === 'risk'       && <RiskCenter />}
        {activePage === 'forecast'   && <ForecastCenter />}
        {activePage === 'erp'        && (
          <ConnectionDashboard onDisconnect={handleDisconnect} />
        )}
        {activePage === 'query'      && <DataQueryExplorer />}
      </AppLayout>
    )
  }

  return (
    <>
      <LandingPage onConnect={() => setShowModal(true)} />
      {showModal && <ConnectionModal onConnected={handleConnected} />}
    </>
  )
}
