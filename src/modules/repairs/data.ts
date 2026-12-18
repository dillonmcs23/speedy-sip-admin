import { supabase } from '../../lib/supabase'
import { shrinkImage } from '../../lib/shrinkImage'
import type { Profile } from '../../auth/AuthProvider'
import type { District, Store } from '../../lib/org'

export type Repair = {
  id: string
  store_id: string
  item: string
  other_item: string | null
  problem: string
  urgency: 'down' | 'week' | 'whenever'
  photo_paths: string[]
  status: 'new' | 'ack' | 'planned' | 'fixed'
  tech_id: string | null
  plan: string | null
  reported_by: string | null
  reporter_name: string | null
  via_qr: boolean
  is_test: boolean
  rate_override: number | null
  fixed_photo_paths: string[]
  created_at: string
  ack_at: string | null
  fixed_at: string | null
}

export type Work = {
  id: string
  repair_id: string
  tech_id: string
  work_date: string
  hours: number
  receipts: number
  note: string | null
  receipt_paths: string[]
  payment_id: string | null
  invoice_id: string | null
  company_receipts: number
  miles: number
  paid_rate: number | null
  created_at: string
}

export const REPAIR_COLUMNS =
  'id, store_id, item, other_item, problem, urgency, photo_paths, status, tech_id, plan, reported_by, reporter_name, via_qr, is_test, rate_override, fixed_photo_paths, created_at, ack_at, fixed_at'

// Stores this person can report for. The database checks this too.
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

export async function uploadPhotos(bucket: string, folder: string, files: File[]): Promise<string[]> {
  const paths: string[] = []
  for (const original of files) {
    const file = await shrinkImage(original)
    const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg'
    const path = `${folder}/${crypto.randomUUID()}.${ext}`
    const { error } = await supabase.storage.from(bucket).upload(path, file, { contentType: file.type })
    if (error) throw error
    paths.push(path)
  }
  return paths
}

export async function signedUrls(bucket: string, paths: string[]): Promise<string[]> {
  if (!paths.length) return []
  const { data } = await supabase.storage.from(bucket).createSignedUrls(paths, 3600)
  return (data ?? []).map((d) => d.signedUrl ?? '').filter(Boolean)
}

export function ago(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (mins < 60) return `${Math.max(mins, 1)}m ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.round(hours / 24)}d ago`
}

export const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
