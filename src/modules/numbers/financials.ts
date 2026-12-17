// Monthly financials: reading the CPA's workbook and the Altametrics export,
// and comparing them. Pure functions, no React, so they can be tested alone.
// Speedy Sip, LLC proprietary and confidential.

export type Cell = string | number | boolean | Date | null
export type SheetIn = { sheet: string; data: Cell[][] }

export type Line = { mtd: number | null; py: number | null; ytd: number | null; pytd: number | null }

export type BooksStore = {
  code: string
  name: string
  net_revenue: number | null
  cogs: number | null
  labor: number | null
  occupancy: number | null
  card_fees: number | null
  other_expenses: number | null
  total_expenses: number | null
  slebitda: number | null
  net_income: number | null
  py_net_revenue: number | null
  py_net_income: number | null
  ytd_net_revenue: number | null
  ytd_net_income: number | null
  inventory_end: number | null
  cash_end: number | null
  lines: Record<string, Line>
}

export type BooksFile = { month: string | null; stores: BooksStore[]; problems: string[] }

export type AltaRow = {
  site_id: string
  site_name: string
  month: string | null
  net_sales: number | null
  opening: number | null
  deliveries: number | null
  transfer_in: number | null
  transfer_out: number | null
  actual_usage: number | null
  closing: number | null
  status: string | null
}

export type AltaFile = { month: string | null; rows: AltaRow[]; problems: string[] }

// ---- Small helpers ----

const num = (v: Cell | undefined): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const text = (v: Cell | undefined): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')
const isDate = (v: Cell | undefined): v is Date => v instanceof Date && !Number.isNaN(v.getTime())

// First day of the month, from a month-end (or any) date. Excel dates come
// in as UTC midnight, so read them in UTC.
export function monthOf(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`
}

export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(y, m - 1 + n, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}

// ---- The CPA's workbook: "<code> IS" and "<code> BS" tabs per store ----

export function parseBooks(sheets: SheetIn[]): BooksFile {
  const problems: string[] = []
  const stores: BooksStore[] = []
  let month: string | null = null

  for (const is of sheets.filter((s) => /\bIS$/i.test(s.sheet.trim()))) {
    const code = is.sheet.trim().replace(/\s*IS$/i, '').trim()
    const rows = is.data
    const name = text(rows[0]?.[1]) || code

    // Header row with "Actual": first is MTD, second is YTD; PY follows each.
    const head = rows.findIndex((r) => r.filter((c) => text(c) === 'Actual').length >= 1)
    if (head < 0) {
      problems.push(`${is.sheet}: couldn't find the "Actual" header row`)
      continue
    }
    const actualCols = rows[head].map((c, i) => (text(c) === 'Actual' ? i : -1)).filter((i) => i >= 0)
    const [mtdCol, ytdCol] = actualCols
    // The MTD date sits above the MTD column.
    const dateCell = rows.slice(0, head).map((r) => r[mtdCol]).find(isDate)
    const sheetMonth = dateCell ? monthOf(dateCell) : null
    if (!sheetMonth) problems.push(`${is.sheet}: no month date found above the MTD column`)
    if (sheetMonth && month && sheetMonth !== month) problems.push(`${is.sheet}: month ${sheetMonth} differs from ${month}`)
    month = month ?? sheetMonth

    // Every labelled line down to Net Income. The ratio block below repeats
    // some names (Labor, Occupancy), so stop at Net Income.
    const lines: Record<string, Line> = {}
    for (let i = head + 1; i < rows.length; i++) {
      const r = rows[i]
      const label = text(r[1])
      if (!label) continue
      if (!(label in lines)) {
        lines[label] = {
          mtd: num(r[mtdCol]),
          py: num(r[mtdCol + 1]),
          ytd: ytdCol != null ? num(r[ytdCol]) : null,
          pytd: ytdCol != null ? num(r[ytdCol + 1]) : null,
        }
      }
      if (label === 'Net Income') break
    }
    const get = (label: string) => lines[label]?.mtd ?? null
    const net_revenue = get('Net Revenue') ?? get('Gross Revenue')
    if (net_revenue == null) problems.push(`${is.sheet}: no Net Revenue line`)
    const labor = get('Labor')
    const occupancy = get('Occupancy')
    const card_fees = get('Credit Card Processing')
    const total_expenses = get('Total Expenses')
    const other_expenses = total_expenses == null ? null : round2(total_expenses - (labor ?? 0) - (occupancy ?? 0) - (card_fees ?? 0))

    // Balance sheet tab for the same store: the column whose date is this month.
    const bs = sheets.find((s) => s.sheet.trim().toUpperCase() === `${code} BS`.toUpperCase())
    let inventory_end: number | null = null
    let cash_end: number | null = null
    if (bs && sheetMonth) {
      const dateRow = bs.data.find((r) => r.some(isDate))
      const col = dateRow ? dateRow.findIndex((c) => isDate(c) && monthOf(c) === sheetMonth) : -1
      if (col >= 0) {
        const rowFor = (label: string) => bs.data.find((r) => r.some((c) => text(c) === label))
        inventory_end = num(rowFor('Inventories')?.[col])
        cash_end = num(rowFor('Cash')?.[col])
      } else problems.push(`${bs.sheet}: no column for ${sheetMonth}`)
    } else if (!bs) problems.push(`${code}: no balance sheet tab`)

    stores.push({
      code,
      name,
      net_revenue,
      cogs: get('COGS'),
      labor,
      occupancy,
      card_fees,
      other_expenses,
      total_expenses,
      slebitda: get('SLEBITDA'),
      net_income: get('Net Income'),
      py_net_revenue: lines['Net Revenue']?.py ?? null,
      py_net_income: lines['Net Income']?.py ?? null,
      ytd_net_revenue: lines['Net Revenue']?.ytd ?? null,
      ytd_net_income: lines['Net Income']?.ytd ?? null,
      inventory_end,
      cash_end,
      lines,
    })
  }
  if (!stores.length) problems.push('No store tabs found. Expected tabs named like "701 IS" and "701 BS".')
  return { month, stores, problems }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

// ---- Altametrics Inventory Summary Report (Excel) ----

const ALTA_COLUMNS: Record<string, keyof AltaRow> = {
  'site id': 'site_id',
  'site name': 'site_name',
  'net sales ($)': 'net_sales',
  'opening ($)': 'opening',
  'deliveries ($)': 'deliveries',
  'transfer in ($)': 'transfer_in',
  'transfer out ($)': 'transfer_out',
  'actual usage ($)': 'actual_usage',
  'inventory value ($)': 'closing',
  status: 'status',
}

export function parseAltametrics(sheets: SheetIn[]): AltaFile {
  const problems: string[] = []
  const rows: AltaRow[] = []
  let month: string | null = null
  for (const s of sheets) {
    const head = s.data.findIndex((r) => r.some((c) => text(c).toLowerCase() === 'site id') && r.some((c) => text(c).toLowerCase() === 'net sales ($)'))
    if (head < 0) continue
    const cols: Partial<Record<keyof AltaRow, number>> = {}
    let dateCol = -1
    s.data[head].forEach((c, i) => {
      const k = text(c).toLowerCase()
      if (ALTA_COLUMNS[k]) cols[ALTA_COLUMNS[k]] = i
      if (k === 'inventory date') dateCol = i
    })
    for (const r of s.data.slice(head + 1)) {
      const site = text(r[cols.site_id ?? -1])
      if (!site) continue
      const d = r[dateCol]
      const m = isDate(d) ? monthOf(d) : null
      if (m && month && m !== month) problems.push(`${text(r[cols.site_name ?? -1])}: inventory date in another month`)
      month = month ?? m
      const n = (k: keyof AltaRow) => num(r[cols[k] ?? -1])
      rows.push({
        site_id: site,
        site_name: text(r[cols.site_name ?? -1]),
        month: m,
        net_sales: n('net_sales'),
        opening: n('opening'),
        deliveries: n('deliveries'),
        transfer_in: n('transfer_in'),
        transfer_out: n('transfer_out'),
        actual_usage: n('actual_usage'),
        closing: n('closing'),
        status: text(r[cols.status ?? -1]) || null,
      })
    }
  }
  if (!rows.length) problems.push('No Altametrics rows found. Use Zip Reports > Inventory Tracking > Inventory Summary Report, monthly, "Run Excel".')
  return { month, rows, problems }
}

// ---- Checks ----

export type Books = Omit<BooksStore, 'code' | 'name' | 'lines'> & { store_id: string; month: string; lines?: Record<string, Line> }

export type Corporate = {
  store_id: string
  month: string
  crisp_net_sales: number | null
  alta_net_sales: number | null
  alta_opening: number | null
  alta_deliveries: number | null
  alta_transfer_in: number | null
  alta_transfer_out: number | null
  alta_actual_usage: number | null
  alta_closing: number | null
  alta_status: string | null
  invoice_total: number | null
  swigiq_labor_pct: number | null
  note: string | null
}

export type Settings = { sales_tolerance_pct: number; dollars_tolerance: number; cogs_goal_pct: number }
export const DEFAULT_SETTINGS: Settings = { sales_tolerance_pct: 2, dollars_tolerance: 50, cogs_goal_pct: 33 }

export type Check = {
  key: string
  label: string
  ours: number | null
  theirs: number | null
  // theirs − ours, and as a % of ours
  diff: number | null
  diffPct: number | null
  flag: boolean
  kind: 'money' | 'pct'
}

export type StoreChecks = {
  sales: { crisp: Check; alta: Check }
  inventoryRollover: Check
  inventoryVsBooks: Check
  deliveries: Check
  cogs: { books: number | null; alta: number | null; recomputed: number | null; goal: number; flags: { books: boolean; alta: boolean; recomputed: boolean } }
  labor: { books: number | null; swigiq: number | null }
  flagCount: number
}

function compare(key: string, label: string, ours: number | null, theirs: number | null, flagIf: (diff: number, pct: number | null) => boolean): Check {
  if (ours == null || theirs == null) return { key, label, ours, theirs, diff: null, diffPct: null, flag: false, kind: 'money' }
  const diff = theirs - ours
  const diffPct = ours ? (diff / ours) * 100 : null
  return { key, label, ours, theirs, diff, diffPct, flag: flagIf(diff, diffPct), kind: 'money' }
}

const pctOf = (part: number | null | undefined, whole: number | null | undefined) => (part != null && whole ? (part / whole) * 100 : null)

export function checkStore(books: Books | undefined, corp: Corporate | undefined, prevCorp: Corporate | undefined, s: Settings): StoreChecks {
  const salesFlag = (_: number, pct: number | null) => pct != null && Math.abs(pct) > s.sales_tolerance_pct
  const dollarFlag = (d: number) => Math.abs(d) > s.dollars_tolerance
  const rev = books?.net_revenue ?? null

  const crisp = compare('crisp', 'Crisp net sales vs books', rev, corp?.crisp_net_sales ?? null, salesFlag)
  const alta = compare('alta', 'Altametrics net sales vs books', rev, corp?.alta_net_sales ?? null, salesFlag)
  const inventoryRollover = compare('rollover', 'Altametrics opening vs last month\u2019s closing', prevCorp?.alta_closing ?? null, corp?.alta_opening ?? null, dollarFlag)
  const inventoryVsBooks = compare('invbooks', 'Altametrics closing vs books inventory', books?.inventory_end ?? null, corp?.alta_closing ?? null, dollarFlag)
  const deliveries = compare('deliveries', 'Altametrics deliveries vs invoices', corp?.invoice_total ?? null, corp?.alta_deliveries ?? null, dollarFlag)

  const cogsBooks = pctOf(books?.cogs, rev)
  const cogsAlta = pctOf(corp?.alta_actual_usage, corp?.alta_net_sales)
  const cogsRe = pctOf(corp?.alta_actual_usage, rev)
  const over = (v: number | null) => v != null && v > s.cogs_goal_pct
  const cogs = { books: cogsBooks, alta: cogsAlta, recomputed: cogsRe, goal: s.cogs_goal_pct, flags: { books: over(cogsBooks), alta: over(cogsAlta), recomputed: over(cogsRe) } }

  const labor = { books: pctOf(books?.labor, rev), swigiq: corp?.swigiq_labor_pct ?? null }

  const flagCount = [crisp, alta, inventoryRollover, inventoryVsBooks, deliveries].filter((c) => c.flag).length
  return { sales: { crisp, alta }, inventoryRollover, inventoryVsBooks, deliveries, cogs, labor, flagCount }
}

// Plain-text summary of the mismatches, ready to paste into an email.
export function mismatchSummary(month: string, rows: { name: string; checks: StoreChecks }[]): string {
  const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
  const signed = (n: number) => `${n >= 0 ? '+' : '\u2212'}${money(Math.abs(n))}`
  const pctS = (n: number | null) => (n == null ? '' : ` (${n >= 0 ? '+' : '\u2212'}${Math.abs(n).toFixed(1)}%)`)
  const out: string[] = [`${monthLabel(month)}: numbers that don't match our books`, '']
  for (const { name, checks } of rows) {
    const items: string[] = []
    for (const c of [checks.sales.crisp, checks.sales.alta, checks.inventoryRollover, checks.inventoryVsBooks, checks.deliveries]) {
      if (!c.flag || c.diff == null) continue
      items.push(`  - ${c.label}: ${money(c.theirs!)} vs ${money(c.ours!)}, ${signed(c.diff)}${pctS(c.diffPct)}`)
    }
    if (items.length) out.push(name, ...items, '')
  }
  if (out.length === 2) out.push('Everything matched within the set tolerances.')
  out.push('Our books: monthly statements from our CPA. Corporate figures: Crisp and the Altametrics Inventory Summary Report.')
  return out.join('\n')
}
