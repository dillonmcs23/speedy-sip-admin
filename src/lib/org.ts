import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { AppRole } from './roles'

export type District = { id: string; name: string; sort: number; tech_id: string | null }
export type Store = { id: string; name: string; district_id: string; open: boolean; address: string | null; sort: number; active: boolean; report_token?: string }
export type Person = { id: string; name: string; role: AppRole }

// Districts, stores and everyone's names. Small tables, so load them whole.
export function useOrg() {
  const [districts, setDistricts] = useState<District[]>([])
  const [stores, setStores] = useState<Store[]>([])
  const [people, setPeople] = useState<Person[]>([])
  const [loaded, setLoaded] = useState(false)

  const reload = useCallback(async () => {
    const [d, s, p] = await Promise.all([
      supabase.from('districts').select('id, name, sort, tech_id').order('sort'),
      supabase.from('stores').select('id, name, district_id, open, address, sort, active, report_token').order('sort'),
      supabase.rpc('team_names'),
    ])
    setDistricts((d.data ?? []) as District[])
    setStores((s.data ?? []) as Store[])
    setPeople((p.data ?? []) as Person[])
    setLoaded(true)
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  const storeName = (id: string | null | undefined) => stores.find((s) => s.id === id)?.name ?? id ?? ''
  const personName = (id: string | null | undefined) => people.find((p) => p.id === id)?.name ?? ''
  return { districts, stores, people, loaded, reload, storeName, personName }
}
