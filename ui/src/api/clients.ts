import { apiRequest } from './client'

// Module-level memoization so every page doesn't refetch the same /clients
// list on each mount (AppShell, Overview, Issues, modals, ...).

let clientsPromise: Promise<any[]> | null = null

export function getClients(force: boolean = false): Promise<any[]> {
  if (!clientsPromise || force) {
    clientsPromise = apiRequest<any[]>('/clients').catch((err) => {
      clientsPromise = null
      throw err
    })
  }
  return clientsPromise
}

export function invalidateClients() {
  clientsPromise = null
}
