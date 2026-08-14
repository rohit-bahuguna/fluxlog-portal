import { useState, useEffect } from 'preact/hooks'
import { AppShell } from '../components/AppShell'
import { SearchInput } from '../components/SearchInput'
import { Modal } from '../components/Modal'
import { LoadingState } from '../components/States'
import { apiRequest } from '../api/client'
import { Server, Key, X, Copy, Check, Globe, HelpCircle, Eye, EyeOff, AlertTriangle } from 'lucide-preact'
import { useToast } from '../hooks/useToast'
import { invalidateClients } from '../api/clients'

type SDKTab = 'vanilla' | 'react' | 'angular' | 'vue'

export function ClientManagement() {
  const { showToast } = useToast()
  const [clients, setClients] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  // Filters & Inputs
  const [clientSearch, setClientSearch] = useState('')
  const [isRegisterClientOpen, setIsRegisterClientOpen] = useState(false)
  const [clientName, setClientName] = useState('')
  const [tenantId, setTenantId] = useState('')
  const [allowedOriginsInput, setAllowedOriginsInput] = useState('')
  
  // Details View & SDK Tabs
  const [selectedClient, setSelectedClient] = useState<any | null>(null)
  const [sdkTab, setSdkTab] = useState<SDKTab>('vanilla')
  const [copiedText, setCopiedText] = useState<string | null>(null)
  const [showDsn, setShowDsn] = useState(false)
  
  useEffect(() => {
    setShowDsn(false)
  }, [selectedClient])
  
  // Notification State
  const [notification, setNotification] = useState<string | null>(null)
  const [issuedSecret, setIssuedSecret] = useState<string | null>(null)

  // The API returns a masked key for users without view_passwords.
  // The DSN would be useless (and misleading) if we built it from a masked key.
  const isKeyMasked = (c: any) => !c?.apiKey || String(c.apiKey).includes('•')

  const loadClients = () => {
    setLoading(true)
    apiRequest<any[]>('/clients')
      .then((cList) => {
        setClients(cList || [])
        if (cList && cList.length > 0 && !selectedClient) {
          setSelectedClient(cList[0])
        } else if (cList) {
          // Keep selection updated
          const updated = cList.find((c) => c.id === selectedClient?.id)
          if (updated) setSelectedClient(updated)
        }
      })
      .catch((err) => console.error('Failed to load clients', err))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    loadClients()
  }, [])

  const handleRegisterClient = async (e: Event) => {
    e.preventDefault()
    try {
      const res = await apiRequest('/clients', {
        method: 'POST',
        body: JSON.stringify({ 
          name: clientName, 
          tenantId, 
          allowedOrigins: allowedOriginsInput 
        }),
      })
      // C16: the full key is returned exactly once at creation time — but only if
      // the actor holds view_passwords. If the server masked it, don't build an
      // unusable one-time DSN; direct the user to an admin instead.
      if (isKeyMasked(res)) {
        setIssuedSecret(null)
        setNotification(
          'Client registered, but you do not have view_passwords, so the API key was masked. Ask an admin with that permission to reveal the DSN.'
        )
      } else {
        const dsn = `${window.location.origin}/${res.tenantId}?key=${res.apiKey}`
        setIssuedSecret(dsn)
        setNotification(
          'Client Registered! Copy the DSN below now — the secret key is masked on every later view.'
        )
      }
      setIsRegisterClientOpen(false)
      setClientName('')
      setTenantId('')
      setAllowedOriginsInput('')
      invalidateClients()
      loadClients()
      showToast(`Client "${res.name}" registered successfully!`)
    } catch (err: any) {
      const msg = err.message || 'Failed to register client'
      showToast(msg, 'error')
    }
  }

  const handleUpdateOrigins = async (c: any, newOrigins: string) => {
    try {
      await apiRequest(`/clients/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          isActive: Boolean(c.isActive),
          allowedOrigins: newOrigins || null,
        }),
      })
      invalidateClients()
      loadClients()
      showToast('Client allowed origins updated successfully!')
    } catch (err: any) {
      const msg = err.message || 'Failed to update origins'
      showToast(msg, 'error')
    }
  }

  const handleToggleActive = async (c: any) => {
    try {
      await apiRequest(`/clients/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          isActive: !c.isActive,
          allowedOrigins: c.allowedOrigins,
        }),
      })
      invalidateClients()
      loadClients()
      showToast(`Client status updated to ${!c.isActive ? 'Active' : 'Inactive'}`)
    } catch (err: any) {
      const msg = err.message || 'Failed to update status'
      showToast(msg, 'error')
    }
  }

  const handleCopy = (text: string, label: string) => {
    navigator.clipboard.writeText(text)
    setCopiedText(label)
    setTimeout(() => setCopiedText(null), 2000)
  }

  const maskApiKey = (key: string) => {
    if (!key) return 'flux_live_••••••••'
    if (key.length <= 16) return `${key.slice(0, 10)}••••`
    return `${key.slice(0, 14)}••••••••${key.slice(-4)}`
  }

  const getDsn = (c: any) => {
    if (!c) return ''
    return `${window.location.origin}/${c.tenantId}?key=${c.apiKey}`
  }

  const getIntegrationCode = (c: any) => {
    const dsn = getDsn(c)
    switch (sdkTab) {
      case 'react':
        return `import React from 'react'
import ReactDOM from 'react-dom'
import { FluxLogProvider } from '@fluxlog/react'
import App from './App'

ReactDOM.render(
  <FluxLogProvider dsn="${dsn}">
    <App />
  </FluxLogProvider>,
  document.getElementById('root')
)`
      case 'angular':
        return `import { NgModule } from '@angular/core'
import { FluxLogModule } from '@fluxlog/angular'
import { AppComponent } from './app.component'

@NgModule({
  declarations: [AppComponent],
  imports: [
    FluxLogModule.forRoot({
      dsn: '${dsn}',
      debug: false
    })
  ],
  bootstrap: [AppComponent]
})
export class AppModule { }`
      case 'vue':
        return `import { createApp } from 'vue'
import { FluxLogVue } from '@fluxlog/vue'
import App from './App.vue'

const app = createApp(App)

app.use(FluxLogVue, {
  dsn: '${dsn}',
  debug: false
})

app.mount('#app')`
      case 'vanilla':
      default:
        return `<script src="https://cdn.jsdelivr.net/npm/@fluxlog/browser/dist/index.global.js"></script>
<script>
  FluxLog.init({
    dsn: "${dsn}",
    debug: false
  });
</script>`
    }
  }

  const filteredClients = clients.filter((c) => {
    const q = clientSearch.toLowerCase()
    return (c.name || '').toLowerCase().includes(q) || (c.tenant_id || '').toLowerCase().includes(q)
  })

  return (
    <AppShell currentPath="/client-management" onRefresh={loadClients}>
      {notification && (
        <div class="bg-emerald-950/60 border border-emerald-800/50 text-emerald-300 p-3.5 rounded text-xs mb-6 flex items-center justify-between font-mono">
          <span>{notification}</span>
          <button type="button" onClick={() => setNotification(null)} class="hover:text-white ml-2">
            <X class="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {issuedSecret && (
        <div class="bg-[#1d2027] border border-[#3b82f6]/50 rounded p-3.5 mb-6">
          <div class="flex items-center justify-between mb-2">
            <span class="text-xs font-mono font-bold text-white uppercase tracking-wider">
              One-Time Connection DSN — store it now
            </span>
            <button
              type="button"
              onClick={() => setIssuedSecret(null)}
              class="text-slate-400 hover:text-white ml-2"
            >
              <X class="w-3.5 h-3.5" />
            </button>
          </div>
          <div class="flex items-center gap-1 bg-[#090d16] border border-[#1e293b] rounded p-2 overflow-hidden">
            <code class="text-[10px] font-mono text-[#adc6ff] flex-1 select-all break-all">{issuedSecret}</code>
            <button
              type="button"
              onClick={() => handleCopy(issuedSecret, 'issued')}
              class="text-slate-400 hover:text-white p-1 shrink-0"
              title="Copy DSN"
            >
              {copiedText === 'issued' ? <Check class="w-3.5 h-3.5 text-emerald-400" /> : <Copy class="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      )}

      <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Columns: Client Keys List */}
        <div class="lg:col-span-2 space-y-4">
          <div class="bg-[#1d2027] border border-[#1e293b] rounded overflow-hidden shadow-xl">
            <div class="p-4 border-b border-[#1e293b] flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#090d16]/40">
              <div class="flex items-center gap-2">
                <Server class="w-4 h-4 text-[#adc6ff]" />
                <span class="text-xs font-mono font-bold uppercase tracking-wider text-slate-200">
                  Registered Clients & Keys ({filteredClients.length})
                </span>
              </div>

              <div class="flex items-center gap-2">
                <SearchInput value={clientSearch} onInput={setClientSearch} placeholder="Search clients..." />
                <button
                  type="button"
                  onClick={() => setIsRegisterClientOpen(true)}
                  class="bg-[#3b82f6] hover:bg-blue-600 text-white text-xs font-semibold px-3 py-1.5 rounded flex items-center gap-1.5 transition-colors shrink-0 font-mono"
                >
                  <Key class="w-3.5 h-3.5" /> Register Client
                </button>
              </div>
            </div>

            {loading ? (
              <LoadingState message="Loading client registry..." />
            ) : (
              <div class="overflow-x-auto">
                <table class="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr class="bg-[#090d16] border-b border-[#1e293b] text-slate-400 font-mono text-[10px] uppercase">
                      <th class="p-3">Client Name</th>
                      <th class="p-3">Tenant ID</th>
                      <th class="p-3">API Key (Masked)</th>
                      <th class="p-3 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-[#1e293b] font-sans">
                    {filteredClients.map((c) => (
                      <tr
                        key={c.id}
                        onClick={() => setSelectedClient(c)}
                        class={`cursor-pointer transition-colors ${
                          selectedClient?.id === c.id ? 'bg-[#3a4a5f]/20' : 'hover:bg-[#1e293b]/40'
                        }`}
                      >
                        <td class="p-3 font-semibold text-white">{c.name}</td>
                        <td class="p-3 font-mono text-[#adc6ff]">{c.tenantId}</td>
                        <td class="p-3 font-mono text-slate-400">
                          <span class="bg-[#090d16] border border-[#1e293b] px-2 py-0.5 rounded text-[11px]">
                            {maskApiKey(c.apiKey)}
                          </span>
                        </td>
                        <td class="p-3 text-center">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              handleToggleActive(c)
                            }}
                            class={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase transition-all ${
                              c.isActive
                                ? 'bg-emerald-950 border border-emerald-800 text-emerald-400'
                                : 'bg-red-950 border border-red-800 text-red-400'
                            }`}
                          >
                            {c.isActive ? 'Active' : 'Suspended'}
                          </button>
                        </td>
                      </tr>
                    ))}
                    {filteredClients.length === 0 && (
                      <tr>
                        <td colSpan={4} class="p-6 text-center text-slate-500 font-mono">
                          No registered clients found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Right 1 Column: DSN & Integration Guides */}
        <div class="lg:col-span-1">
          {selectedClient ? (
            <div class="bg-[#1d2027] border border-[#1e293b] rounded p-5 space-y-5 shadow-xl">
              <div>
                <h3 class="text-xs font-mono font-bold uppercase tracking-wider text-white border-b border-[#1e293b] pb-2 mb-3 flex items-center gap-1.5">
                  <Globe class="w-3.5 h-3.5 text-[#adc6ff]" /> Configuration Details
                </h3>
                <div class="space-y-1 text-slate-300">
                  <div class="text-[11px]"><span class="text-slate-500 font-mono">Name:</span> {selectedClient.name}</div>
                  <div class="text-[11px] font-mono"><span class="text-slate-500">Project:</span> {selectedClient.tenantId}</div>
                </div>
              </div>

              {/* DSN Copy Area */}
              <div class="space-y-1.5">
                <span class="block font-mono text-[9px] font-bold uppercase text-slate-400">Connection DSN String</span>
                {isKeyMasked(selectedClient) ? (
                  <div class="bg-amber-950/40 border border-amber-800/50 rounded p-2.5 flex items-start gap-2">
                    <AlertTriangle class="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                    <div class="text-[10px] font-mono text-amber-200/90 leading-relaxed">
                      The full API key is only shown at creation time. Ask an admin with the
                      <em>view_passwords</em> permission to reveal the DSN, or re-issue this client.
                    </div>
                  </div>
                ) : (
                  <div class="flex items-center gap-1 bg-[#090d16] border border-[#1e293b] rounded p-2 overflow-hidden">
                    <input
                      type={showDsn ? "text" : "password"}
                      readOnly
                      value={getDsn(selectedClient)}
                      class="bg-transparent text-[10px] font-mono text-[#adc6ff] flex-1 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowDsn(!showDsn)}
                      class="text-slate-400 hover:text-white p-1"
                      title={showDsn ? "Hide DSN String" : "Show DSN String"}
                    >
                      {showDsn ? <EyeOff class="w-3.5 h-3.5" /> : <Eye class="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopy(getDsn(selectedClient), 'dsn')}
                      class="text-slate-400 hover:text-white p-1"
                      title="Copy DSN String"
                    >
                      {copiedText === 'dsn' ? <Check class="w-3.5 h-3.5 text-emerald-400" /> : <Copy class="w-3.5 h-3.5" />}
                    </button>
                  </div>
                )}
              </div>

              {/* Whitelisting Input */}
              <div class="space-y-2">
                <div class="flex items-center justify-between">
                  <span class="flex font-mono text-[9px] font-bold uppercase text-slate-400 items-center gap-1">
                    Allowed CORS Origins
                  </span>
                  <span class="text-[9px] font-mono text-slate-500">Comma-separated</span>
                </div>
                <input
                  key={selectedClient.id}
                  type="text"
                  placeholder="e.g. https://domain.com, *.local.dev"
                  defaultValue={selectedClient.allowedOrigins || ''}
                  onBlur={(e: any) => handleUpdateOrigins(selectedClient, e.target.value)}
                  class="w-full bg-[#090d16] border border-[#1e293b] rounded text-slate-200 font-mono text-[11px] p-2 focus:outline-none focus:border-[#adc6ff] transition-all"
                />
              </div>

              {/* Tabbed Integration Guide */}
              <div class="space-y-3">
                <span class="flex font-mono text-[9px] font-bold uppercase text-slate-400 items-center gap-1">
                  <HelpCircle class="w-3.5 h-3.5" /> Integration Guides
                </span>
                
                {/* Tabs Header */}
                <div class="flex border-b border-[#1e293b] text-[10px] font-mono">
                  {(['vanilla', 'react', 'angular', 'vue'] as SDKTab[]).map((tab) => (
                    <button
                      key={tab}
                      onClick={() => setSdkTab(tab)}
                      class={`px-2.5 py-1.5 border-b-2 uppercase ${
                        sdkTab === tab
                          ? 'border-[#adc6ff] text-[#adc6ff] font-bold'
                          : 'border-transparent text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>

                {/* Code Window */}
                <div class="relative bg-[#090d16] border border-[#1e293b] rounded p-3">
                  <pre class="text-[9px] font-mono text-slate-300 overflow-x-auto whitespace-pre leading-relaxed select-all">
                    {getIntegrationCode(selectedClient)}
                  </pre>
                  <button
                    onClick={() => handleCopy(getIntegrationCode(selectedClient), 'code')}
                    class="absolute top-2 right-2 bg-[#1d2027] border border-[#1e293b] hover:bg-[#32353c] text-slate-400 hover:text-white p-1.5 rounded"
                    title="Copy Code"
                  >
                    {copiedText === 'code' ? <Check class="w-3 h-3 text-emerald-400" /> : <Copy class="w-3 h-3" />}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div class="bg-[#1d2027] border border-[#1e293b] rounded p-6 text-center text-slate-500 font-mono text-xs shadow-xl">
              Select a client to view settings & guides.
            </div>
          )}
        </div>
      </div>

      {/* Modal: Register New Client */}
      <Modal
        isOpen={isRegisterClientOpen}
        title="Register New Client Project"
        onClose={() => setIsRegisterClientOpen(false)}
      >
        <form onSubmit={handleRegisterClient} class="space-y-4 text-xs font-sans">
          <div>
            <label class="block font-mono text-[11px] uppercase text-slate-300 mb-1">
              Company / Project Name
            </label>
            <input
              type="text"
              required
              value={clientName}
              onInput={(e: any) => setClientName(e.target.value)}
              placeholder="e.g. Acme Corporation"
              class="w-full bg-[#090d16] border border-[#334155] text-white p-2.5 rounded focus:outline-none focus:border-[#3b82f6] font-mono"
            />
          </div>

          <div>
            <label class="block font-mono text-[11px] uppercase text-slate-300 mb-1">
              Unique Project ID Slug (tenant_id)
            </label>
            <input
              type="text"
              required
              value={tenantId}
              onInput={(e: any) => setTenantId(e.target.value)}
              placeholder="e.g. Nabco"
              class="w-full bg-[#090d16] border border-[#334155] text-white p-2.5 rounded focus:outline-none focus:border-[#3b82f6] font-mono"
            />
          </div>

          <div>
            <label class="block font-mono text-[11px] uppercase text-slate-300 mb-1">
              CORS Allowed Origins
            </label>
            <input
              type="text"
              value={allowedOriginsInput}
              onInput={(e: any) => setAllowedOriginsInput(e.target.value)}
              placeholder="e.g. https://my-app.com, http://localhost:*"
              class="w-full bg-[#090d16] border border-[#334155] text-white p-2.5 rounded focus:outline-none focus:border-[#3b82f6] font-mono"
            />
          </div>

          <div class="bg-[#090d16] border border-[#1e293b] p-3 rounded text-[10px] font-mono text-slate-500 leading-normal">
            Registering a client issues a unique `flux_live_...` API credential key required by the SDK client timeline sync engines.
          </div>

          <div class="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsRegisterClientOpen(false)}
              class="bg-[#1e293b] hover:bg-[#334155] text-slate-300 px-4 py-2 rounded font-mono font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              class="bg-[#3b82f6] hover:bg-blue-600 text-white px-4 py-2 rounded font-mono font-semibold"
            >
              Issue Secret API Key
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  )
}
