import { supabase } from '../../lib/supabase'
import type { Profile } from '../../auth/AuthProvider'
import type { Store } from '../../lib/org'

// Store numbers data. Weeks run Monday to Sunday and are keyed by the Monday.

export type WeekRow = {
  id: string
  store_id: string
  week_start: string
  net_sales: number
  transactions: number | null
  labor_hours: number | null
  labor_cost: number | null
  source: 'manual' | 'csv' | 'import'
  note: string | null
  entered_by: string
  updated_at: string
}

export type Goal = {
  store_id: string
  effective_from: string
  weekly_sales_goal: number | null
  labor_pct_target: number | null
}

export type Spend = { store_id: string; week_start: string; spend: number; hours: number; receipts: number }

export const WEEK_COLUMNS =
  'id, store_id, week_start, net_sales, transactions, labor_hours, labor_cost, source, note, entered_by, updated_at'

// ---- Dates (local calendar, as YYYY-MM-DD strings) ----

function iso(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

function parse(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function mondayOf(d: Date | string): string {
  const x = typeof d === 'string' ? parse(d) : new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const back = (x.getDay() + 6) % 7
  x.setDate(x.getDate() - back)
  return iso(x)
}

export function addWeeks(week: string, n: number): string {
  const x = parse(week)
  x.setDate(x.getDate() + n * 7)
  return iso(x)
}

// The last full week (Monday of last week). Numbers for the current week are
// usually not in yet.
export function lastFullWeek(today = new Date()): string {
  return addWeeks(mondayOf(today), -1)
}

export function weekLabel(week: string): string {
  const a = parse(week)
  const b = parse(addWeeks(week, 1))
  b.setDate(b.getDate() - 1)
  const f = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  return `${f(a)} – ${f(b)}`
}

export function weekEnd(week: string): string {
  const b = parse(addWeeks(week, 1))
  b.setDate(b.getDate() - 1)
  return iso(b)
}

// ---- Formatting ----

export function dollars(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return '–'
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
}

export function cents(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return '–'
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
}

export function pct(n: number | null | undefined, digits = 1): string {
  if (n == null || !Number.isFinite(n)) return '–'
  return `${n.toFixed(digits)}%`
}

export function change(now: number | null, before: number | null): number | null {
  if (now == null || before == null || before === 0) return null
  return ((now - before) / before) * 100
}

// ---- Totals ----

export type Totals = {
  sales: number
  transactions: number | null
  laborCost: number | null
  laborHours: number | null
  repair: number
  stores: number
}

export function sumRows(rows: (WeekRow | undefined)[], spend: number[]): Totals {
  const have = rows.filter(Boolean) as WeekRow[]
  const sumOrNull = (get: (r: WeekRow) => number | null) => {
    const vals = have.map(get).filter((v): v is number => v != null)
    return vals.length ? vals.reduce((s, v) => s + Number(v), 0) : null
  }
  return {
    sales: have.reduce((s, r) => s + Number(r.net_sales), 0),
    transactions: sumOrNull((r) => r.transactions),
    laborCost: sumOrNull((r) => r.labor_cost),
    laborHours: sumOrNull((r) => r.labor_hours),
    repair: spend.reduce((s, v) => s + v, 0),
    stores: have.length,
  }
}

export function laborPct(t: { sales: number; laborCost: number | null }): number | null {
  if (t.laborCost == null || !t.sales) return null
  return (t.laborCost / t.sales) * 100
}

export function avgTicket(t: { sales: number; transactions: number | null }): number | null {
  if (!t.transactions) return null
  return t.sales / t.transactions
}

// Goal in effect for a store in a given week.
export function goalFor(goals: Goal[], store: string, week: string): Goal | undefined {
  return goals
    .filter((g) => g.store_id === store && g.effective_from <= week)
    .sort((a, b) => (a.effective_from < b.effective_from ? 1 : -1))[0]
}

// ---- Who can do what (the database checks all of this too) ----

export function canEnter(profile: Profile, store: Store): boolean {
  if (profile.role === 'owner') return true
  if (profile.role === 'dm') return profile.district_id === store.district_id
  if (profile.role === 'gm') return profile.store_id === store.id
  return false
}

// ---- Loading ----

export async function loadRange(from: string, to: string) {
  const [w, g, s] = await Promise.all([
    supabase.from('store_weekly_numbers').select(WEEK_COLUMNS).gte('week_start', from).lte('week_start', to),
    supabase.from('store_goals').select('store_id, effective_from, weekly_sales_goal, labor_pct_target').lte('effective_from', to),
    supabase.rpc('numbers_repair_spend', { p_from: from, p_to: weekEnd(to) }),
  ])
  const error = w.error?.message ?? g.error?.message ?? s.error?.message ?? null
  const num = (v: unknown) => (v == null ? null : Number(v))
  const weeks = ((w.data ?? []) as WeekRow[]).map((r) => ({
    ...r,
    net_sales: Number(r.net_sales),
    transactions: num(r.transactions),
    labor_hours: num(r.labor_hours),
    labor_cost: num(r.labor_cost),
  }))
  const goals = ((g.data ?? []) as Goal[]).map((r) => ({
    ...r,
    weekly_sales_goal: num(r.weekly_sales_goal),
    labor_pct_target: num(r.labor_pct_target),
  }))
  const spend = ((s.data ?? []) as Spend[]).map((r) => ({ ...r, spend: Number(r.spend), hours: Number(r.hours), receipts: Number(r.receipts) }))
  return { weeks, goals, spend, error }
}

// ---- CSV ----

export type CsvLine = {
  line: number
  store_id: string | null
  storeText: string
  week_start: string | null
  net_sales: number | null
  transactions: number | null
  labor_hours: number | null
  labor_cost: number | null
  problem: string | null
}

export const CSV_TEMPLATE = 'store,week_start,net_sales,transactions,labor_hours,labor_cost\nNampa,2026-12-07,18250.40,3120,410.5,5120.75\n'

function splitCsvLine(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"'
        i++
      } else if (c === '"') quoted = false
      else cur += c
    } else if (c === '"') quoted = true
    else if (c === ',') {
      out.push(cur)
      cur = ''
    } else cur += c
  }
  out.push(cur)
  return out.map((s) => s.trim())
}

const ALIASES: Record<string, string> = {
  store: 'store',
  location: 'store',
  store_id: 'store',
  week: 'week_start',
  week_start: 'week_start',
  week_of: 'week_start',
  net_sales: 'net_sales',
  sales: 'net_sales',
  transactions: 'transactions',
  tickets: 'transactions',
  guests: 'transactions',
  labor_hours: 'labor_hours',
  hours: 'labor_hours',
  labor_cost: 'labor_cost',
  labor: 'labor_cost',
  labor_dollars: 'labor_cost',
}

function money(s: string | undefined): number | null {
  if (s == null || s.trim() === '') return null
  const n = Number(s.replace(/[$,\s]/g, ''))
  return Number.isFinite(n) ? n : NaN
}

function dateText(s: string | undefined): string | null {
  if (!s) return null
  const t = s.trim()
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/)
  if (m) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3]
    return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`
  }
  return null
}

// Match "Nampa", "Swig Nampa", "nampa" or "ten-mile" to a store.
export function matchStore(stores: Store[], text: string): Store | undefined {
  const norm = (s: string) => s.toLowerCase().replace(/^swig\s+/, '').replace(/[^a-z0-9]/g, '')
  const want = norm(text)
  if (!want) return undefined
  const exact = stores.find((s) => s.id === text.trim().toLowerCase() || norm(s.name) === want || norm(s.id) === want)
  if (exact) return exact
  // "Ten Mile Road" for "Swig Ten Mile": accept a one-sided prefix if only one store fits.
  const near = stores.filter((s) => {
    const n = norm(s.name)
    return n.length >= 4 && (want.startsWith(n) || n.startsWith(want))
  })
  return near.length === 1 ? near[0] : undefined
}

export function parseCsv(text: string, stores: Store[]): { lines: CsvLine[]; headerProblem: string | null } {
  const rows = text.replace(/\r/g, '').split('\n').filter((l) => l.trim() !== '')
  if (!rows.length) return { lines: [], headerProblem: 'The file is empty.' }
  const header = splitCsvLine(rows[0]).map((h) => ALIASES[h.toLowerCase().replace(/[^a-z]+/g, '_').replace(/^_|_$/g, '')] ?? '')
  if (!header.includes('store') || !header.includes('week_start') || !header.includes('net_sales')) {
    return { lines: [], headerProblem: 'The first row needs at least these columns: store, week_start, net_sales.' }
  }
  const lines = rows.slice(1).map((raw, i) => {
    const cells = splitCsvLine(raw)
    const get = (k: string) => cells[header.indexOf(k)]
    const storeText = get('store') ?? ''
    const store = matchStore(stores, storeText)
    const date = dateText(get('week_start'))
    const week = date ? mondayOf(date) : null
    const line: CsvLine = {
      line: i + 2,
      store_id: store?.id ?? null,
      storeText,
      week_start: week,
      net_sales: money(get('net_sales')),
      transactions: money(get('transactions')),
      labor_hours: money(get('labor_hours')),
      labor_cost: money(get('labor_cost')),
      problem: null,
    }
    const bad = [line.net_sales, line.transactions, line.labor_hours, line.labor_cost].some((v) => v != null && (Number.isNaN(v) || v < 0))
    if (!store) line.problem = `No store called "${storeText}"`
    else if (!week) line.problem = 'Week date not readable (use 2026-12-07 or 12/7/2026)'
    else if (line.net_sales == null) line.problem = 'Sales missing'
    else if (bad) line.problem = 'A number is not readable'
    return line
  })
  return { lines, headerProblem: null }
}
