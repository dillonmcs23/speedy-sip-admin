import type { Profile } from '../../auth/AuthProvider'
import type { AppRole } from '../../lib/roles'
import type { Store } from '../../lib/org'

export type WeekStatus = 'draft' | 'published'

export type Week = {
  id: string
  store_id: string
  week_start: string
  status: WeekStatus
  published_at: string | null
  note: string | null
}

export type Shift = {
  id: string
  week_id: string
  store_id: string
  profile_id: string | null
  position: string
  shift_date: string
  start_time: string
  end_time: string
  break_minutes: number
  note: string | null
}

export type Availability = {
  profile_id: string
  weekday: number
  available: boolean
  start_time: string | null
  end_time: string | null
  note: string | null
}

export type TimeOff = {
  id: string
  profile_id: string
  start_date: string
  end_date: string
  reason: string | null
  status: 'pending' | 'approved' | 'denied'
  decided_by: string | null
  decided_at: string | null
  created_at: string
}

export type SchedPerson = { id: string; name: string; role: AppRole; store_id: string }

export type LaborRow = {
  store_id: string
  week_start: string
  status: WeekStatus | null
  shifts: number
  hours: number
  cost: number
  unrated_hours: number
  open_hours: number
  net_sales: number | null
}

export const WEEK_COLUMNS = 'id, store_id, week_start, status, published_at, note'
export const SHIFT_COLUMNS = 'id, week_id, store_id, profile_id, position, shift_date, start_time, end_time, break_minutes, note'
export const TIME_OFF_COLUMNS = 'id, profile_id, start_date, end_date, reason, status, decided_by, decided_at, created_at'

export const POSITIONS = ['Crew', 'Opener', 'Closer', 'Shift lead', 'Manager', 'Training']

// Warn when scheduled labor is above this share of sales.
export const LABOR_TARGET = 0.25

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

// Owners, DMs and GMs build schedules. The database checks the store too.
export function canSchedule(role: AppRole): boolean {
  return role === 'owner' || role === 'dm' || role === 'gm'
}

// Owners and DMs see and set individual wages.
export function canSetWages(role: AppRole): boolean {
  return role === 'owner' || role === 'dm'
}

// Stores this person can see a schedule for.
export function scheduleStores(profile: Profile, stores: Store[]): Store[] {
  const active = stores.filter((s) => s.active)
  if (profile.role === 'owner') return active
  if (profile.role === 'dm') return active.filter((s) => s.district_id === profile.district_id)
  return active.filter((s) => s.id === profile.store_id)
}

// Dates are plain yyyy-mm-dd strings in store-local time.
export function isoDate(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

export function parseDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function addDays(s: string, n: number): string {
  const d = parseDate(s)
  d.setDate(d.getDate() + n)
  return isoDate(d)
}

export function today(): string {
  return isoDate(new Date())
}

// Monday of the week holding this date.
export function mondayOf(s: string): string {
  const d = parseDate(s)
  const back = (d.getDay() + 6) % 7
  return addDays(s, -back)
}

export function weekDates(start: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i))
}

// 1 = Monday ... 7 = Sunday, matching sched_availability.weekday.
export function isoWeekday(s: string): number {
  return ((parseDate(s).getDay() + 6) % 7) + 1
}

function minutes(t: string): number {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

export function shiftHours(s: Pick<Shift, 'start_time' | 'end_time' | 'break_minutes'>): number {
  return Math.max(0, (minutes(s.end_time) - minutes(s.start_time) - s.break_minutes) / 60)
}

export function overlaps(a: Pick<Shift, 'start_time' | 'end_time'>, b: Pick<Shift, 'start_time' | 'end_time'>): boolean {
  return minutes(a.start_time) < minutes(b.end_time) && minutes(b.start_time) < minutes(a.end_time)
}

// '07:30:00' -> '7:30a', '15:00' -> '3p'
export function fmtTime(t: string | null): string {
  if (!t) return ''
  const [h, m] = t.split(':').map(Number)
  const suffix = h < 12 ? 'a' : 'p'
  const hour = h % 12 === 0 ? 12 : h % 12
  return m ? `${hour}:${String(m).padStart(2, '0')}${suffix}` : `${hour}${suffix}`
}

export function fmtRange(start: string, end: string): string {
  return `${fmtTime(start)}–${fmtTime(end)}`
}

export function fmtDay(s: string): string {
  const d = parseDate(s)
  return `${WEEKDAYS[(d.getDay() + 6) % 7]} ${d.getMonth() + 1}/${d.getDate()}`
}

export function fmtLongDay(s: string): string {
  return parseDate(s).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
}

export function fmtWeek(start: string): string {
  const a = parseDate(start)
  const b = parseDate(addDays(start, 6))
  const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }
  return `${a.toLocaleDateString('en-US', opts)} – ${b.toLocaleDateString('en-US', opts)}`
}

export function fmtHours(h: number): string {
  return `${Number(h.toFixed(2))} h`
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
export function money(n: number): string {
  return usd.format(n)
}

export function pct(n: number): string {
  return `${(n * 100).toFixed(1)}%`
}

// '07:00:00' -> '07:00' for <input type="time">
export function timeInput(t: string | null): string {
  return t ? t.slice(0, 5) : ''
}
