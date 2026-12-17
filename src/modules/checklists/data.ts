import type { Profile } from '../../auth/AuthProvider'
import type { Store } from '../../lib/org'

export type Shift = 'opening' | 'mid' | 'closing' | 'other'

export const SHIFTS: Record<Shift, string> = {
  opening: 'Opening',
  mid: 'Mid-shift',
  closing: 'Closing',
  other: 'Other',
}
export const SHIFT_ORDER: Shift[] = ['opening', 'mid', 'closing', 'other']

export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export type Template = {
  id: string
  name: string
  shift: Shift
  district_id: string | null
  store_id: string | null
  days: number[]
  due_time: string | null
  active: boolean
  sort: number
  created_at: string
}

export type Task = {
  id: string
  template_id: string
  sort: number
  label: string
  kind: 'check' | 'number' | 'note'
  required: boolean
  min_value: number | null
  max_value: number | null
  unit: string | null
  help: string | null
}

export type Run = {
  id: string
  template_id: string
  store_id: string
  run_date: string
  opened_at: string
  completed_at: string | null
  signed_off_by: string | null
  signed_off_at: string | null
  sign_off_note: string | null
}

export type Entry = {
  run_id: string
  task_id: string
  value: number | null
  note: string | null
  done_by: string | null
  done_at: string
}

export const TEMPLATE_COLUMNS = 'id, name, shift, district_id, store_id, days, due_time, active, sort, created_at'
export const TASK_COLUMNS = 'id, template_id, sort, label, kind, required, min_value, max_value, unit, help'
export const RUN_COLUMNS =
  'id, template_id, store_id, run_date, opened_at, completed_at, signed_off_by, signed_off_at, sign_off_note'

// All Swig Idaho stores are on Mountain time. Days and due times use it.
export const TZ = 'America/Boise'

const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
const hm = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

// yyyy-mm-dd in Idaho.
export function idahoDate(d: Date = new Date()): string {
  return ymd.format(d)
}

// HH:MM in Idaho.
export function idahoTime(d: Date = new Date()): string {
  return hm.format(d)
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function weekday(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay()
}

export function niceDate(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })
}

export function niceTime(t: string | null): string {
  if (!t) return ''
  const [h, m] = t.split(':').map(Number)
  const am = h < 12
  const h12 = h % 12 || 12
  return `${h12}:${String(m).padStart(2, '0')} ${am ? 'AM' : 'PM'}`
}

export function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ })
}

// Stores this person works checklists for. The database checks this too.
export function checklistStores(profile: Profile, stores: Store[]): Store[] {
  const active = stores.filter((s) => s.active && s.open)
  switch (profile.role) {
    case 'owner':
      return active
    case 'dm':
      return active.filter((s) => s.district_id === profile.district_id)
    default:
      return active.filter((s) => s.id === profile.store_id)
  }
}

export function fits(t: Template, store: Store): boolean {
  if (t.store_id) return t.store_id === store.id
  if (t.district_id) return t.district_id === store.district_id
  return true
}

// Templates used at this store on this day, in shift order.
export function templatesFor(templates: Template[], store: Store, date: string): Template[] {
  const day = weekday(date)
  return templates
    .filter((t) => t.active && t.days.includes(day) && fits(t, store) && t.created_at.slice(0, 10) <= date)
    .sort((a, b) => SHIFT_ORDER.indexOf(a.shift) - SHIFT_ORDER.indexOf(b.shift) || a.sort - b.sort || a.name.localeCompare(b.name))
}

export type Status = 'todo' | 'started' | 'done' | 'signed' | 'late' | 'missed'

export const STATUS_LABEL: Record<Status, string> = {
  todo: 'Not started',
  started: 'In progress',
  done: 'Needs sign-off',
  signed: 'Signed off',
  late: 'Late',
  missed: 'Missed',
}

// Where a checklist stands. "Late" means past its due time and not finished;
// "missed" means the day is over and it never got finished.
export function statusOf(t: Template, date: string, run: Run | undefined, now = new Date()): Status {
  if (run?.signed_off_at) return 'signed'
  if (run?.completed_at) return 'done'
  const today = idahoDate(now)
  if (date < today) return 'missed'
  if (t.due_time && date === today && idahoTime(now) > t.due_time.slice(0, 5)) return 'late'
  return run ? 'started' : 'todo'
}

// Finished, and on time if it has a due time.
export function onTime(t: Template, run: Run): boolean {
  if (!run.completed_at) return false
  if (!t.due_time) return true
  const doneDay = idahoDate(new Date(run.completed_at))
  if (doneDay !== run.run_date) return doneDay < run.run_date
  return idahoTime(new Date(run.completed_at)) <= t.due_time.slice(0, 5)
}

export function outOfRange(task: Task, value: number | null | undefined): boolean {
  if (value === null || value === undefined) return false
  return (task.min_value !== null && value < task.min_value) || (task.max_value !== null && value > task.max_value)
}

export function rangeText(task: Task): string {
  const u = task.unit ? (task.unit === '$' ? '' : task.unit) : ''
  if (task.min_value !== null && task.max_value !== null) return `${task.min_value} to ${task.max_value}${u}`
  if (task.min_value !== null) return `at least ${task.min_value}${u}`
  if (task.max_value !== null) return `at most ${task.max_value}${u}`
  return ''
}

export function formatValue(task: Task, value: number | null): string {
  if (value === null) return ''
  if (task.unit === '$') return value.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
  return `${value}${task.unit ? (task.unit.startsWith('°') ? task.unit : ` ${task.unit}`) : ''}`
}

// Owners edit every template; DMs their district; GMs their store. The database checks this too.
export function canEditTemplates(profile: Profile): boolean {
  return profile.role === 'owner' || profile.role === 'dm' || profile.role === 'gm'
}

export function canEditTemplate(profile: Profile, t: Pick<Template, 'store_id' | 'district_id'>, stores: Store[]): boolean {
  if (profile.role === 'owner') return true
  if (profile.role === 'dm') {
    if (t.district_id) return t.district_id === profile.district_id
    if (t.store_id) return stores.find((s) => s.id === t.store_id)?.district_id === profile.district_id
    return false
  }
  if (profile.role === 'gm') return !!t.store_id && t.store_id === profile.store_id
  return false
}

export function canSignOff(profile: Profile): boolean {
  return ['owner', 'dm', 'gm', 'shift_lead'].includes(profile.role)
}

export function canReopen(profile: Profile): boolean {
  return ['owner', 'dm', 'gm'].includes(profile.role)
}

export function errorText(e: unknown): string {
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: string }).message)
  return 'Something went wrong. Try again.'
}
