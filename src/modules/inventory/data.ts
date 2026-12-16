import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import type { Profile } from '../../auth/AuthProvider'
import type { District, Store } from '../../lib/org'
import type { AppRole } from '../../lib/roles'

export type Item = {
  id: string
  name: string
  category: string
  count_unit: string
  per_case: number
  vendor: string | null
  sku: string | null
  case_cost: number | null
  active: boolean
  sort: number
}

export type Par = { store_id: string; item_id: string; par: number }

export type Count = { id: string; store_id: string; counted_by: string; note: string | null; created_at: string }
export type CountLine = { count_id: string; item_id: string; qty: number }

export type OrderStatus = 'draft' | 'submitted' | 'received' | 'cancelled'
export type Order = {
  id: string
  store_id: string
  vendor: string | null
  status: OrderStatus
  note: string | null
  from_count_id: string | null
  created_by: string
  created_at: string
  submitted_by: string | null
  submitted_at: string | null
  received_by: string | null
  received_at: string | null
}
export type OrderLine = { order_id: string; item_id: string; cases: number; case_cost: number | null; received_cases: number | null }

export const ITEM_COLUMNS = 'id, name, category, count_unit, per_case, vendor, sku, case_cost, active, sort'
export const ORDER_COLUMNS =
  'id, store_id, vendor, status, note, from_count_id, created_by, created_at, submitted_by, submitted_at, received_by, received_at'

export const ORDER_STATUS: Record<OrderStatus, string> = {
  draft: 'Draft',
  submitted: 'Ordered',
  received: 'Received',
  cancelled: 'Cancelled',
}

// Same rules as private.inv_manager / inv_orderer in the database.
export const isInvManager = (role: AppRole) => role === 'owner' || role === 'dm' || role === 'gm'
export const isInvOrderer = (role: AppRole) => isInvManager(role) || role === 'shift_lead'

// Stores this person can see. The database checks this too.
export function myStores(profile: Profile, stores: Store[], districts: District[]): Store[] {
  const active = stores.filter((s) => s.active)
  switch (profile.role) {
    case 'owner':
      return active
    case 'dm':
      return active.filter((s) => s.district_id === profile.district_id)
    case 'tech': {
      const mine = new Set(districts.filter((d) => d.tech_id === profile.id).map((d) => d.id))
      if (profile.district_id) mine.add(profile.district_id)
      return active.filter((s) => mine.has(s.district_id))
    }
    default:
      return active.filter((s) => s.id === profile.store_id)
  }
}

const STORE_KEY = 'inventory-store'

// The store you're working on, remembered on this device.
export function useStorePick(choices: Store[]) {
  const [picked, setPicked] = useState(() => localStorage.getItem(STORE_KEY) ?? '')
  const store = choices.find((s) => s.id === picked)?.id ?? choices[0]?.id ?? ''
  const pick = useCallback((id: string) => {
    localStorage.setItem(STORE_KEY, id)
    setPicked(id)
  }, [])
  return { store, pick }
}

export function useItems(includeInactive = false) {
  const [items, setItems] = useState<Item[] | null>(null)
  const reload = useCallback(async () => {
    let q = supabase.from('inventory_items').select(ITEM_COLUMNS).order('sort').order('name')
    if (!includeInactive) q = q.eq('active', true)
    const { data } = await q
    setItems((data ?? []) as Item[])
  }, [includeInactive])
  useEffect(() => {
    reload()
  }, [reload])
  return { items, reload }
}

// Pars and the latest count for one store.
export function useStoreStock(store: string) {
  const [pars, setPars] = useState<Record<string, number>>({})
  const [count, setCount] = useState<Count | null>(null)
  const [onHand, setOnHand] = useState<Record<string, number>>({})
  const [loaded, setLoaded] = useState(false)

  const reload = useCallback(async () => {
    if (!store) return
    setLoaded(false)
    const [p, c] = await Promise.all([
      supabase.from('inventory_pars').select('store_id, item_id, par').eq('store_id', store),
      supabase
        .from('inventory_counts')
        .select('id, store_id, counted_by, note, created_at')
        .eq('store_id', store)
        .order('created_at', { ascending: false })
        .limit(1),
    ])
    setPars(Object.fromEntries(((p.data ?? []) as Par[]).map((r) => [r.item_id, Number(r.par)])))
    const latest = ((c.data ?? []) as Count[])[0] ?? null
    setCount(latest)
    if (latest) {
      const { data } = await supabase.from('inventory_count_lines').select('count_id, item_id, qty').eq('count_id', latest.id)
      setOnHand(Object.fromEntries(((data ?? []) as CountLine[]).map((l) => [l.item_id, Number(l.qty)])))
    } else {
      setOnHand({})
    }
    setLoaded(true)
  }, [store])

  useEffect(() => {
    reload()
  }, [reload])

  return { pars, count, onHand, loaded, reload }
}

// Cases to order to get back to par. Null when there's no par or no count.
export function casesNeeded(item: Item, par: number | undefined, onHand: number | undefined): number | null {
  if (par === undefined || onHand === undefined) return null
  const short = par - onHand
  if (short <= 0) return 0
  return Math.ceil(short / Number(item.per_case))
}

export function useGroups(items: Item[] | null) {
  return useMemo(() => {
    const groups = new Map<string, Item[]>()
    for (const i of items ?? []) {
      const list = groups.get(i.category) ?? []
      list.push(i)
      groups.set(i.category, list)
    }
    return [...groups.entries()]
  }, [items])
}

// Start one draft order per vendor with what's short. Returns the order ids.
export async function startOrders(
  store: string,
  lines: { item: Item; cases: number }[],
  userId: string,
  fromCount: string | null,
): Promise<string[]> {
  const byVendor = new Map<string, { item: Item; cases: number }[]>()
  for (const l of lines) {
    const key = l.item.vendor?.trim() || ''
    byVendor.set(key, [...(byVendor.get(key) ?? []), l])
  }
  const ids: string[] = []
  for (const [vendor, list] of byVendor) {
    const { data, error } = await supabase
      .from('inventory_orders')
      .insert({ store_id: store, vendor: vendor || null, created_by: userId, from_count_id: fromCount })
      .select('id')
      .single()
    if (error) throw error
    const { error: lineError } = await supabase.from('inventory_order_lines').insert(
      list.map((l) => ({ order_id: data.id, item_id: l.item.id, cases: l.cases, case_cost: l.item.case_cost })),
    )
    if (lineError) throw lineError
    ids.push(data.id)
  }
  return ids
}

export const qty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, ''))
export const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
export const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
