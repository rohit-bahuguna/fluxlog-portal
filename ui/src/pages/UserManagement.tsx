import { useState, useEffect } from 'preact/hooks'
import { AppShell } from '../components/AppShell'
import { SearchInput } from '../components/SearchInput'
import { StatusBadge } from '../components/StatusBadge'
import { Modal } from '../components/Modal'
import { LoadingState } from '../components/States'
import { apiRequest } from '../api/client'
import { Users, UserPlus, X, Edit, Trash2, Lock, ShieldCheck } from 'lucide-preact'

const PERMISSIONS_CATALOG = [
  {
    category: '🎟️ Issues & Tickets (/issues)',
    items: [
      { key: 'create_ticket', label: 'Create / Open Tickets (manual or from telemetry stream)' },
      { key: 'change_ticket_status', label: 'Change Ticket Status (OPEN, IN_PROGRESS, RESOLVED, CLOSED)' },
      { key: 'assign_ticket', label: 'Assign Developers to Tickets' },
      { key: 'delete_ticket', label: 'Delete Tickets' },
    ],
  },
  {
    category: '🏢 Client Management (/client-management)',
    items: [
      { key: 'manage_clients', label: 'Create & Manage Client Tenants and API Keys' },
    ],
  },
  {
    category: '👥 User Management (/user-management)',
    items: [
      { key: 'manage_users', label: 'Create, Edit & Delete Portal Users' },
    ],
  },
]

const ALL_PERMISSIONS = PERMISSIONS_CATALOG.flatMap((cat) => cat.items.map((i) => i.key))

export function UserManagement() {
  const [users, setUsers] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  // Filters
  const [userSearch, setUserSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('ALL')
  const [statusFilter, setStatusFilter] = useState('ALL')

  // Modals
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false)
  const [editingUser, setEditingUser] = useState<any | null>(null)

  // Invite Form Inputs
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<'ADMIN' | 'DEVELOPER' | 'TESTER'>('DEVELOPER')
  const [invitePermissions, setInvitePermissions] = useState<string[]>([
    'create_ticket',
    'change_ticket_status',
    'assign_ticket',
  ])

  // Edit User Inputs
  const [editEmail, setEditEmail] = useState('')
  const [editRole, setEditRole] = useState<'ADMIN' | 'DEVELOPER' | 'TESTER'>('DEVELOPER')
  const [editPassword, setEditPassword] = useState('')
  const [editPermissions, setEditPermissions] = useState<string[]>([])

  const [notification, setNotification] = useState<string | null>(null)

  const loadUsers = () => {
    setLoading(true)
    apiRequest<any[]>('/users')
      .then((uList) => setUsers(uList || []))
      .catch((err) => console.error('Failed to load user management data', err))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    loadUsers()
  }, [])

  const handleRoleChangeInvite = (role: 'ADMIN' | 'DEVELOPER' | 'TESTER') => {
    setInviteRole(role)
    if (role === 'ADMIN') {
      setInvitePermissions([...ALL_PERMISSIONS])
    } else if (role === 'TESTER') {
      setInvitePermissions([])
    } else {
      setInvitePermissions(['create_ticket', 'change_ticket_status', 'assign_ticket'])
    }
  }

  const handleRoleChangeEdit = (role: 'ADMIN' | 'DEVELOPER' | 'TESTER') => {
    setEditRole(role)
    if (role === 'ADMIN') {
      setEditPermissions([...ALL_PERMISSIONS])
    }
  }

  const toggleInvitePermission = (key: string) => {
    if (inviteRole === 'ADMIN') return
    setInvitePermissions((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    )
  }

  const toggleEditPermission = (key: string) => {
    if (editRole === 'ADMIN') return
    setEditPermissions((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    )
  }

  const openEditModal = (userObj: any) => {
    setEditingUser(userObj)
    setEditEmail(userObj.email || '')
    setEditRole(userObj.role || 'DEVELOPER')
    setEditPassword('')
    const userPerms = Array.isArray(userObj.permissions) ? userObj.permissions : []
    setEditPermissions(userObj.role === 'ADMIN' ? [...ALL_PERMISSIONS] : userPerms)
  }

  const handleInviteUser = async (e: Event) => {
    e.preventDefault()
    try {
      const permsToSubmit = inviteRole === 'ADMIN' ? ALL_PERMISSIONS : invitePermissions
      const res = await apiRequest<any>('/users', {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail, role: inviteRole, permissions: permsToSubmit }),
      })
      setNotification(`User invited successfully! Initial default password: ${res.defaultPassword}`)
      setIsInviteModalOpen(false)
      setInviteEmail('')
      loadUsers()
    } catch (err: any) {
      alert(err.message || 'Failed to invite user')
    }
  }

  const handleEditUserSubmit = async (e: Event) => {
    e.preventDefault()
    if (!editingUser) return
    try {
      const permsToSubmit = editRole === 'ADMIN' ? ALL_PERMISSIONS : editPermissions
      await apiRequest(`/users/${editingUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          email: editEmail,
          role: editRole,
          password: editPassword.trim() || undefined,
          permissions: permsToSubmit,
        }),
      })
      setNotification(`User ${editEmail} updated successfully!${editPassword ? ' Password reset complete.' : ''}`)
      setEditingUser(null)
      setEditPassword('')
      loadUsers()
    } catch (err: any) {
      alert(err.message || 'Failed to update user')
    }
  }

  const handleDeleteUser = async (userObj: any) => {
    if (!confirm(`Are you sure you want to permanently delete user "${userObj.email}"? This action cannot be undone.`)) {
      return
    }

    try {
      await apiRequest(`/users/${userObj.id}`, {
        method: 'DELETE',
      })
      setNotification(`User ${userObj.email} deleted permanently.`)
      loadUsers()
    } catch (err: any) {
      alert(err.message || 'Failed to delete user')
    }
  }

  const handleToggleUserStatus = async (id: number, currentActive: boolean) => {
    try {
      await apiRequest(`/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !currentActive }),
      })
      loadUsers()
    } catch (err: any) {
      alert(err.message || 'Failed to update user status')
    }
  }

  const filteredUsers = users.filter((u) => {
    const matchesSearch = userSearch === '' || u.email.toLowerCase().includes(userSearch.toLowerCase())
    const matchesRole = roleFilter === 'ALL' || u.role === roleFilter
    const matchesStatus = statusFilter === 'ALL' || (u.is_active ? 'ACTIVE' : 'INACTIVE') === statusFilter
    return matchesSearch && matchesRole && matchesStatus
  })

  return (
    <AppShell currentPath="/user-management" onRefresh={loadUsers}>
      {notification && (
        <div class="bg-emerald-950/60 border border-emerald-800/50 text-emerald-300 p-3 rounded text-xs mb-6 flex items-center justify-between font-mono">
          <span>{notification}</span>
          <button type="button" onClick={() => setNotification(null)} class="hover:text-white">
            <X class="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Portal Users Table */}
      <div class="bg-[#1d2027] border border-[#1e293b] rounded overflow-hidden">
        <div class="p-4 border-b border-[#1e293b] flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#090d16]/40">
          <div class="flex items-center gap-2">
            <Users class="w-4 h-4 text-slate-400" />
            <span class="text-xs font-mono font-bold uppercase tracking-wider text-slate-200">
              Portal Access Users & RBAC Roles ({filteredUsers.length})
            </span>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <SearchInput value={userSearch} onInput={setUserSearch} placeholder="Filter email..." />

            <select
              value={roleFilter}
              onChange={(e: any) => setRoleFilter(e.target.value)}
              class="bg-[#090d16] border border-[#334155] rounded text-slate-300 font-mono text-xs py-1.5 px-2 focus:outline-none"
            >
              <option value="ALL">Role: All</option>
              <option value="ADMIN">ADMIN</option>
              <option value="DEVELOPER">DEVELOPER</option>
              <option value="TESTER">TESTER</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e: any) => setStatusFilter(e.target.value)}
              class="bg-[#090d16] border border-[#334155] rounded text-slate-300 font-mono text-xs py-1.5 px-2 focus:outline-none"
            >
              <option value="ALL">Status: All</option>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </select>

            <button
              type="button"
              onClick={() => {
                setInviteEmail('')
                handleRoleChangeInvite('DEVELOPER')
                setIsInviteModalOpen(true)
              }}
              class="bg-[#3b82f6] hover:bg-blue-600 text-white font-semibold text-xs px-3 py-1.5 rounded flex items-center gap-1.5 transition-colors"
            >
              <UserPlus class="w-3.5 h-3.5" /> Invite User
            </button>
          </div>
        </div>

        {loading ? (
          <LoadingState message="Loading portal users..." />
        ) : (
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs border-collapse">
              <thead>
                <tr class="bg-[#090d16] border-b border-[#1e293b] text-slate-400 font-mono text-[11px] uppercase">
                  <th class="p-3 text-center">Actions</th>
                  <th class="p-3">User Email</th>
                  <th class="p-3">Role</th>
                  <th class="p-3">Granted Action Permissions</th>
                  <th class="p-3">Status</th>
                  <th class="p-3">Joined Date</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-[#1e293b] font-sans">
                {filteredUsers.map((u) => {
                  const userPerms: string[] = Array.isArray(u.permissions) ? u.permissions : []
                  return (
                    <tr key={u.id} class="hover:bg-[#1e293b]/40 transition-colors">
                      <td class="p-3 text-center whitespace-nowrap">
                        <div class="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(u)}
                            title="Edit User Details & Permissions"
                            class="bg-[#1e293b] hover:bg-[#334155] text-slate-200 border border-[#334155] px-2 py-1 rounded text-[11px] font-mono transition-colors flex items-center gap-1"
                          >
                            <Edit class="w-3 h-3 text-[#3b82f6]" /> Edit
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleUserStatus(u.id, u.is_active)}
                            class={`px-2 py-1 rounded text-[11px] font-mono transition-colors ${
                              u.is_active
                                ? 'bg-[#1e293b] hover:bg-[#334155] text-slate-300 border border-[#334155]'
                                : 'bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-300 border border-emerald-800/50'
                            }`}
                          >
                            {u.is_active ? 'Deactivate' : 'Activate'}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteUser(u)}
                            title="Delete User"
                            class="bg-red-950/40 hover:bg-red-900/60 text-red-400 border border-red-800/40 px-2 py-1 rounded text-[11px] font-mono transition-colors"
                          >
                            <Trash2 class="w-3 h-3" />
                          </button>
                        </div>
                      </td>

                      <td class="p-3 font-semibold text-white font-mono whitespace-nowrap">{u.email}</td>
                      <td class="p-3 whitespace-nowrap">
                        <StatusBadge status={u.role} />
                      </td>

                      {/* Granular Action Permissions Pill Badges */}
                      <td class="p-3">
                        {u.role === 'ADMIN' ? (
                          <span class="bg-blue-950 text-blue-300 border border-blue-800 text-[10px] px-2 py-0.5 rounded font-mono font-bold">
                            ⚡ FULL ADMIN PERMISSIONS
                          </span>
                        ) : userPerms.length === 0 ? (
                          <span class="text-slate-500 font-mono text-[11px]">View Only (No Mutation Permissions)</span>
                        ) : (
                          <div class="flex flex-wrap gap-1 max-w-xs">
                            {userPerms.map((pKey) => (
                              <span key={pKey} class="bg-[#090d16] text-slate-300 border border-[#334155] text-[10px] px-1.5 py-0.5 rounded font-mono">
                                {pKey}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>

                      <td class="p-3 whitespace-nowrap">
                        <StatusBadge status={u.is_active ? 'ACTIVE' : 'INACTIVE'} />
                      </td>
                      <td class="p-3 font-mono text-slate-400 text-[11px] whitespace-nowrap">
                        {new Date(u.created_at).toLocaleDateString()}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal: Invite User */}
      <Modal isOpen={isInviteModalOpen} title="Invite Portal Access User" onClose={() => setIsInviteModalOpen(false)} maxWidth="max-w-3xl">
        <form onSubmit={handleInviteUser} class="space-y-4 text-xs font-sans">
          <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Left Column: Core Access Configuration */}
            <div class="space-y-4">
              <div>
                <label class="block font-mono text-[11px] uppercase text-slate-300 mb-1">User Email Address</label>
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onInput={(e: any) => setInviteEmail(e.target.value)}
                  placeholder="e.g. dev@company.com"
                  class="w-full bg-[#090d16] border border-[#334155] text-white p-2.5 rounded focus:outline-none focus:border-[#3b82f6] font-mono"
                />
              </div>

              <div>
                <label class="block font-mono text-[11px] uppercase text-slate-300 mb-1">RBAC Role Access</label>
                <select
                  value={inviteRole}
                  onChange={(e: any) => handleRoleChangeInvite(e.target.value)}
                  class="w-full bg-[#090d16] border border-[#334155] text-white p-2.5 rounded focus:outline-none focus:border-[#3b82f6] font-mono"
                >
                  <option value="DEVELOPER">DEVELOPER (Custom Page Action Permissions)</option>
                  <option value="TESTER">TESTER (Read-only / Custom Action Permissions)</option>
                  <option value="ADMIN">ADMIN (Full Admin Access & Security)</option>
                </select>
              </div>
            </div>

            {/* Right Column: Permissions Checklist */}
            <div>
              <label class="font-mono text-[11px] uppercase text-[#adc6ff] mb-2 flex items-center gap-1 font-bold">
                <ShieldCheck class="w-3.5 h-3.5 text-[#3b82f6]" /> Granular Page-Action Permissions
              </label>
              <div class="bg-[#090d16] border border-[#1e293b] p-3 rounded space-y-3">
                {PERMISSIONS_CATALOG.map((cat) => (
                  <div key={cat.category} class="space-y-1.5">
                    <div class="font-mono text-[11px] font-bold text-slate-300 border-b border-[#1e293b] pb-1">
                      {cat.category}
                    </div>
                    <div class="space-y-1 pl-1">
                      {cat.items.map((item) => {
                        const isChecked = inviteRole === 'ADMIN' || invitePermissions.includes(item.key)
                        return (
                          <label
                            key={item.key}
                            onClick={() => toggleInvitePermission(item.key)}
                            class={`flex items-start gap-2 text-[11px] font-mono p-1 rounded cursor-pointer transition-colors ${
                              isChecked ? 'text-white' : 'text-slate-500 hover:text-slate-300'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              disabled={inviteRole === 'ADMIN'}
                              class="mt-0.5 rounded border-[#334155] text-[#3b82f6] focus:ring-0 cursor-pointer"
                            />
                            <div>
                              <span class="font-bold text-slate-200">{item.key}</span>
                              <span class="text-slate-400 block text-[10px] font-sans">{item.label}</span>
                            </div>
                          </label>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div class="flex justify-end gap-2 border-t border-[#1e293b] pt-4 mt-2">
            <button
              type="button"
              onClick={() => setIsInviteModalOpen(false)}
              class="bg-[#1e293b] hover:bg-[#334155] text-slate-300 px-4 py-2 rounded font-mono font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              class="bg-[#3b82f6] hover:bg-blue-600 text-white px-4 py-2 rounded font-mono font-semibold"
            >
              Send Invite
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Edit User & Permissions */}
      {editingUser && (
        <Modal isOpen={!!editingUser} title={`Edit User & Permissions (${editingUser.email})`} onClose={() => setEditingUser(null)} maxWidth="max-w-3xl">
          <form onSubmit={handleEditUserSubmit} class="space-y-4 text-xs font-sans">
            <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Left Column: Core Fields */}
              <div class="space-y-4">
                <div>
                  <label class="block font-mono text-[11px] uppercase text-slate-300 mb-1">Email Address</label>
                  <input
                    type="email"
                    required
                    value={editEmail}
                    onInput={(e: any) => setEditEmail(e.target.value)}
                    class="w-full bg-[#090d16] border border-[#334155] text-white p-2.5 rounded focus:outline-none focus:border-[#3b82f6] font-mono"
                  />
                </div>

                <div>
                  <label class="block font-mono text-[11px] uppercase text-slate-300 mb-1">Role Permission</label>
                  <select
                    value={editRole}
                    onChange={(e: any) => handleRoleChangeEdit(e.target.value)}
                    class="w-full bg-[#090d16] border border-[#334155] text-white p-2.5 rounded focus:outline-none focus:border-[#3b82f6] font-mono"
                  >
                    <option value="DEVELOPER">DEVELOPER</option>
                    <option value="TESTER">TESTER</option>
                    <option value="ADMIN">ADMIN</option>
                  </select>
                </div>

                <div>
                  <label class="font-mono text-[11px] uppercase text-slate-300 mb-1 flex items-center gap-1">
                    <Lock class="w-3.5 h-3.5 text-[#3b82f6]" /> Reset Password (Optional)
                  </label>
                  <input
                    type="password"
                    value={editPassword}
                    onInput={(e: any) => setEditPassword(e.target.value)}
                    placeholder="Leave blank to keep existing password"
                    class="w-full bg-[#090d16] border border-[#334155] text-white p-2.5 rounded focus:outline-none focus:border-[#3b82f6] font-mono"
                  />
                </div>
              </div>

              {/* Right Column: Permissions Checklist */}
              <div>
                <label class="font-mono text-[11px] uppercase text-[#adc6ff] mb-2 flex items-center gap-1 font-bold">
                  <ShieldCheck class="w-3.5 h-3.5 text-[#3b82f6]" /> Granular Page-Action Permissions
                </label>
                <div class="bg-[#090d16] border border-[#1e293b] p-3 rounded space-y-3">
                  {PERMISSIONS_CATALOG.map((cat) => (
                    <div key={cat.category} class="space-y-1.5">
                      <div class="font-mono text-[11px] font-bold text-slate-300 border-b border-[#1e293b] pb-1">
                        {cat.category}
                      </div>
                      <div class="space-y-1 pl-1">
                        {cat.items.map((item) => {
                          const isChecked = editRole === 'ADMIN' || editPermissions.includes(item.key)
                          return (
                            <label
                              key={item.key}
                              onClick={() => toggleEditPermission(item.key)}
                              class={`flex items-start gap-2 text-[11px] font-mono p-1 rounded cursor-pointer transition-colors ${
                                isChecked ? 'text-white' : 'text-slate-500 hover:text-slate-300'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                disabled={editRole === 'ADMIN'}
                                class="mt-0.5 rounded border-[#334155] text-[#3b82f6] focus:ring-0 cursor-pointer"
                              />
                              <div>
                                <span class="font-bold text-slate-200">{item.key}</span>
                                <span class="text-slate-400 block text-[10px] font-sans">{item.label}</span>
                              </div>
                            </label>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div class="flex justify-end gap-2 border-t border-[#1e293b] pt-4 mt-2">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                class="bg-[#1e293b] hover:bg-[#334155] text-slate-300 px-4 py-2 rounded font-mono font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                class="bg-[#3b82f6] hover:bg-blue-600 text-white px-4 py-2 rounded font-mono font-semibold"
              >
                Save Changes
              </button>
            </div>
          </form>
        </Modal>
      )}
    </AppShell>
  )
}
