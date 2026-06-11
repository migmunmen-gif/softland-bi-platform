import { useState } from 'react'
import { LogOut, RefreshCw } from 'lucide-react'
import { Sidebar, type PageId } from './Sidebar'
import { useConnectionStore } from '../../store/connectionStore'
import { api } from '../../services/api'

interface Props {
  children: React.ReactNode
  activePage: PageId
  onPageChange: (id: PageId) => void
  onDisconnect: () => void
  title: string
  subtitle?: string
}

export function AppLayout({ children, activePage, onPageChange, onDisconnect, title, subtitle }: Props) {
  const { status } = useConnectionStore()
  const [disconnecting, setDisconnecting] = useState(false)

  const handleDisconnect = async () => {
    setDisconnecting(true)
    await api.disconnect().catch(() => {})
    onDisconnect()
  }

  return (
    <div className="flex min-h-screen bg-bg-primary">
      <Sidebar
        active={activePage}
        onChange={onPageChange}
        server={status.server}
        database={status.database}
      />
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top bar */}
        <header className="border-b border-bg-border px-6 py-3.5 flex items-center justify-between bg-bg-secondary flex-shrink-0">
          <div>
            <h1 className="text-text-primary font-bold text-base leading-none">{title}</h1>
            {subtitle && <p className="text-text-muted text-xs mt-0.5">{subtitle}</p>}
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 bg-bg-elevated border border-bg-border rounded-lg px-3 py-1.5">
              <div className="w-1.5 h-1.5 rounded-full bg-accent-green animate-pulse" />
              <span className="text-text-secondary text-xs">{status.server}</span>
              <span className="text-text-disabled text-xs">·</span>
              <span className="text-text-muted text-xs">{status.database}</span>
            </div>
            <button
              onClick={handleDisconnect}
              disabled={disconnecting}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-bg-elevated border border-red-500/20 rounded-lg text-red-400 text-xs hover:border-red-500/40 transition-all"
            >
              <LogOut className="w-3.5 h-3.5" />
              Desconectar
            </button>
          </div>
        </header>
        {/* Page content */}
        <main className="flex-1 overflow-auto p-6">
          {children}
        </main>
      </div>
    </div>
  )
}
