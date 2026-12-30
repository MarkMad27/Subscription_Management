import type { HouseholdSettings, Item, ItemInput, Me, Role, Snapshot } from '../shared/types'

/** Everything the screens can ask for. The server and the sample-data version both provide it. */
export interface Backend {
  demo: boolean
  load(): Promise<Snapshot>
  watch(onChange: () => void, onStatus: (live: boolean) => void): () => void
  addItem(input: ItemInput): Promise<unknown>
  importItems(items: ItemInput[]): Promise<unknown>
  updateItem(item: Item, input: ItemInput, correction: boolean): Promise<unknown>
  setPaid(itemId: string, date: string, paid: boolean): Promise<unknown>
  deleteItem(itemId: string): Promise<unknown>
  saveSettings(settings: HouseholdSettings): Promise<unknown>
  invite(role: Role): Promise<{ token: string }>
  setRole(memberId: string, role: Role): Promise<unknown>
  removeMember(memberId: string): Promise<unknown>
  resetFeed(): Promise<unknown>
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

export async function call<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method, headers: { 'X-Requested-With': 'duekeeper', ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, method === 'GET' ? 'You seem to be offline. Your expenses show up again once you are connected.' : 'You seem to be offline. Nothing was changed.')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'The server did not answer properly. Try again.')
  return data as T
}

export function serverBackend(householdId: string): Backend {
  const base = `/households/${householdId}`
  return {
    demo: false,
    load: () => call('GET', base),
    watch(onChange, onStatus) {
      const source = new EventSource(`/api${base}/events`)
      let opened = false
      source.onopen = () => {
        onStatus(true)
        if (opened) onChange() // Catch up on anything missed while disconnected.
        opened = true
      }
      source.onerror = () => {
        onStatus(false)
        if (source.readyState === EventSource.CLOSED) onChange() // Signed out or removed: loading again finds out which.
      }
      source.addEventListener('changed', onChange)
      return () => source.close()
    },
    addItem: (input) => call('POST', `${base}/items`, input),
    importItems: (items) => call('POST', `${base}/import`, { items }),
    updateItem: (item, input, correction) => call('PUT', `${base}/items/${item.id}`, { ...input, rev: item.rev, correction }),
    setPaid: (id, date, paid) => call('POST', `${base}/items/${id}/paid`, { date, paid }),
    deleteItem: (id) => call('DELETE', `${base}/items/${id}`),
    saveSettings: (settings) => call('PUT', `${base}/settings`, settings),
    invite: (role) => call('POST', `${base}/invites`, { role }),
    setRole: (id, role) => call('PATCH', `${base}/members/${id}`, { role }),
    removeMember: (id) => call('DELETE', `${base}/members/${id}`),
    resetFeed: () => call('POST', `${base}/feed`),
  }
}

export const loadMe = () => call<Me>('GET', '/me')
