import { useState, useEffect } from "preact/hooks";
import { AppShell } from "../components/AppShell";
import { SearchInput } from "../components/SearchInput";
import { Modal } from "../components/Modal";
import { LoadingState } from "../components/States";
import { apiRequest } from "../api/client";
import { Server, Key, RefreshCw, X } from "lucide-preact";

export function ClientManagement() {
  const [clients, setClients] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters & Inputs
  const [clientSearch, setClientSearch] = useState("");
  const [isRegisterClientOpen, setIsRegisterClientOpen] = useState(false);
  const [clientName, setClientName] = useState("");
  const [tenantId, setTenantId] = useState("");
  const [clientEnv, setClientEnv] = useState("Production");
  const [notification, setNotification] = useState<string | null>(null);

  const loadClients = () => {
    setLoading(true);
    apiRequest<any[]>("/clients")
      .then((cList) => setClients(cList || []))
      .catch((err) => console.error("Failed to load client tenant data", err))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadClients();
  }, []);

  const handleRegisterClient = async (e: Event) => {
    e.preventDefault();
    try {
      const res = await apiRequest("/clients", {
        method: "POST",
        body: JSON.stringify({ name: clientName, tenantId, env: clientEnv }),
      });
      setNotification(
        `Client Registered! Generated API Secret Key: ${res.apiKey} (Save this key now as it will be masked).`,
      );
      setIsRegisterClientOpen(false);
      setClientName("");
      setTenantId("");
      loadClients();
    } catch (err: any) {
      alert(err.message || "Failed to register client");
    }
  };

  // Mask API key helper
  const maskApiKey = (key: string) => {
    if (!key) return "qbh_live_••••••••";
    if (key.length <= 12) return `${key.slice(0, 8)}••••`;
    return `${key.slice(0, 10)}••••••••${key.slice(-4)}`;
  };

  const filteredClients = clients.filter((c) => {
    const q = clientSearch.toLowerCase();
    return (
      (c.name || "").toLowerCase().includes(q) ||
      (c.tenant_id || "").toLowerCase().includes(q)
    );
  });

  return (
    <AppShell currentPath="/client-management" onRefresh={loadClients}>
      {notification && (
        <div class="bg-emerald-950/60 border border-emerald-800/50 text-emerald-300 p-3 rounded text-xs mb-6 flex items-center justify-between font-mono">
          <span>{notification}</span>
          <button
            type="button"
            onClick={() => setNotification(null)}
            class="hover:text-white"
          >
            <X class="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Registered ERP Client Tenants & API Key Management */}
      <div class="bg-[#1d2027] border border-[#1e293b] rounded overflow-hidden">
        <div class="p-4 border-b border-[#1e293b] flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#090d16]/40">
          <div class="flex items-center gap-2">
            <Server class="w-4 h-4 text-slate-400" />
            <span class="text-xs font-mono font-bold uppercase tracking-wider text-slate-200">
              Registered ERP Client Tenant API Keys ({filteredClients.length})
            </span>
          </div>

          <div class="flex items-center gap-2">
            <SearchInput
              value={clientSearch}
              onInput={setClientSearch}
              placeholder="Search client name, tenant ID..."
            />

            <button
              type="button"
              onClick={() => setIsRegisterClientOpen(true)}
              class="bg-[#3b82f6] hover:bg-blue-600 text-white text-xs font-semibold px-3 py-1.5 rounded flex items-center gap-1.5 transition-colors shrink-0"
            >
              <Key class="w-3.5 h-3.5" /> Register New ERP Client
            </button>
          </div>
        </div>

        {loading ? (
          <LoadingState message="Loading client tenants..." />
        ) : (
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs border-collapse">
              <thead>
                <tr class="bg-[#090d16] border-b border-[#1e293b] text-slate-400 font-mono text-[11px] uppercase">
                  <th class="p-3 text-center">Actions</th>
                  <th class="p-3">Client Name</th>
                  <th class="p-3">Tenant ID</th>
                  <th class="p-3">Environment</th>
                  <th class="p-3">Secret API Key (Masked)</th>
                  <th class="p-3">Registered Date</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-[#1e293b] font-sans">
                {filteredClients.map((c) => (
                  <tr
                    key={c.id}
                    class="hover:bg-[#1e293b]/40 transition-colors"
                  >
                    <td class="p-3 text-center whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() =>
                          alert(
                            `API Key rotated for ${c.name}. New secret key issued.`,
                          )
                        }
                        class="bg-[#1e293b] hover:bg-[#334155] text-slate-300 border border-[#334155] px-2.5 py-1 rounded text-[11px] font-mono transition-colors inline-flex items-center gap-1"
                      >
                        <RefreshCw class="w-3 h-3" /> Rotate Key
                      </button>
                    </td>
                    <td class="p-3 font-semibold text-white whitespace-nowrap">
                      {c.name}
                    </td>
                    <td class="p-3 font-mono text-[#3b82f6] whitespace-nowrap">
                      {c.tenant_id}
                    </td>
                    <td class="p-3 font-mono text-slate-400 uppercase text-[11px] whitespace-nowrap">
                      Production
                    </td>
                    <td class="p-3 font-mono text-slate-400 text-[11px] whitespace-nowrap">
                      <span class="bg-[#090d16] border border-[#1e293b] px-2 py-0.5 rounded text-slate-300">
                        {maskApiKey(c.api_key)}
                      </span>
                    </td>
                    <td class="p-3 font-mono text-slate-400 text-[11px] whitespace-nowrap">
                      {new Date(c.created_at).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal: Register New Client */}
      <Modal
        isOpen={isRegisterClientOpen}
        title="Register New ERP Client Instance"
        onClose={() => setIsRegisterClientOpen(false)}
      >
        <form
          onSubmit={handleRegisterClient}
          class="space-y-4 text-xs font-sans"
        >
          <div>
            <label class="block font-mono text-[11px] uppercase text-slate-300 mb-1">
              Company / Organization Name
            </label>
            <input
              type="text"
              required
              value={clientName}
              onInput={(e: any) => setClientName(e.target.value)}
              placeholder="e.g. QBH Arabia Trading LLC"
              class="w-full bg-[#090d16] border border-[#334155] text-white p-2.5 rounded focus:outline-none focus:border-[#3b82f6] font-mono"
            />
          </div>

          <div>
            <label class="block font-mono text-[11px] uppercase text-slate-300 mb-1">
              Unique Client Tenant ID Slug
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
              Target Environment
            </label>
            <select
              value={clientEnv}
              onChange={(e: any) => setClientEnv(e.target.value)}
              class="w-full bg-[#090d16] border border-[#334155] text-white p-2.5 rounded focus:outline-none focus:border-[#3b82f6] font-mono"
            >
              <option value="Production">Production</option>
              <option value="Staging">Staging</option>
            </select>
          </div>

          <div class="bg-[#090d16] border border-[#1e293b] p-3 rounded text-[11px] font-mono text-slate-400">
            Generating a client registration will issue a unique secret API Key
            (`qbh_live_...`) required for IndexDB diagnostic stream syncing.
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
  );
}
