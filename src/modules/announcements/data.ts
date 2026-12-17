import type { Profile } from '../../auth/AuthProvider'
import type { District, Store } from '../../lib/org'
import { ROLE_LABELS, type AppRole } from '../../lib/roles'

export type Priority = 'normal' | 'important' | 'urgent'

export const PRIORITY: Record<Priority, string> = {
  normal: 'Normal',
  important: 'Important',
  urgent: 'Urgent',
}

// One row of announcement_feed(): a live post meant for me, with my read state.
export type FeedItem = {
  id: string
  title: string
  body: string
  priority: Priority
  pinned: boolean
  requires_ack: boolean
  publish_at: string
  expires_at: string | null
  author_id: string
  read_at: string | null
  acknowledged_at: string | null
}

export type Announcement = {
  id: string
  title: string
  body: string
  priority: Priority
  pinned: boolean
  requires_ack: boolean
  target_districts: string[]
  target_stores: string[]
  target_roles: AppRole[]
  publish_at: string
  expires_at: string | null
  author_id: string
  created_at: string
}

export const ANNOUNCEMENT_COLUMNS =
  'id, title, body, priority, pinned, requires_ack, target_districts, target_stores, target_roles, publish_at, expires_at, author_id, created_at'

// One row of announcement_manage(): a post I wrote or manage, with read counts.
export type ManagedItem = Omit<Announcement, 'body' | 'created_at'> & {
  audience: number
  read: number
  acknowledged: number
}

export type Receipt = {
  person_id: string
  name: string
  role: AppRole
  store_id: string | null
  district_id: string | null
  read_at: string | null
  acknowledged_at: string | null
}

// Roles a post can be aimed at. Owners and techs see company-wide posts anyway.
export const TARGET_ROLES: AppRole[] = ['dm', 'gm', 'shift_lead', 'team_member', 'tech']

export function canPost(role: AppRole): boolean {
  return role === 'owner' || role === 'dm' || role === 'gm'
}

// Districts and stores this person may post to. The database checks this too.
export function postScope(profile: Profile, districts: District[], stores: Store[]) {
  const active = stores.filter((s) => s.active)
  if (profile.role === 'owner') return { everyone: true, districts, stores: active }
  if (profile.role === 'dm')
    return {
      everyone: false,
      districts: districts.filter((d) => d.id === profile.district_id),
      stores: active.filter((s) => s.district_id === profile.district_id),
    }
  if (profile.role === 'gm') return { everyone: false, districts: [], stores: active.filter((s) => s.id === profile.store_id) }
  return { everyone: false, districts: [], stores: [] }
}

export function audienceLabel(
  a: Pick<Announcement, 'target_districts' | 'target_stores' | 'target_roles'>,
  districtName: (id: string) => string,
  storeName: (id: string) => string,
): string {
  const where = [...a.target_districts.map((d) => `${districtName(d)} area`), ...a.target_stores.map(storeName)]
  const place = where.length ? where.join(', ') : 'Everyone'
  if (!a.target_roles.length) return place
  return `${place} · ${a.target_roles.map((r) => pluralRole(r)).join(', ')}`
}

function pluralRole(r: AppRole) {
  return r === 'dm' ? 'DMs' : r === 'gm' ? 'GMs' : `${ROLE_LABELS[r]}s`
}

export function when(iso: string): string {
  const d = new Date(iso)
  const mins = Math.round((Date.now() - d.getTime()) / 60000)
  if (mins >= 0 && mins < 1) return 'just now'
  if (mins >= 0 && mins < 60) return `${mins}m ago`
  if (mins >= 0 && mins < 60 * 24) return `${Math.round(mins / 60)}h ago`
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })
}

// For <input type="datetime-local">, in the browser's time zone.
export function toLocalInput(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
