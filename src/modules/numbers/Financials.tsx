import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react'
import { useOrg, type Store } from '../../lib/org'
import { supabase } from '../../lib/supabase'
import PageHead from '../../components/PageHead'
import { dollars, pct } from './data'
import {
  addMonths,
  checkStore,
  DEFAULT_SETTINGS,
  mismatchSummary,
  monthLabel,
  type Books,
  type Check,
  type Corporate,
  type Settings,
  type StoreChecks,
} from './financials'
import FinUpload from './FinUpload'
import FinSettings, { type Codes } from './FinSettings'

const BOOKS_COLUMNS =
  'store_id, month, net_revenue, cogs, labor, occupancy, card_fees, other_expenses, total_expenses, slebitda, net_income, py_net_revenue, py_net_income, ytd_net_revenue, ytd_net_income, inventory_end, cash_end'
const CORP_COLUMNS =
  'store_id, month, crisp_net_sales, alta_net_sales, alta_opening, alta_deliveries, alta_transfer_in, alta_transfer_out, alta_actual_usage, alta_closing, alta_status, invoice_total, swigiq_labor_pct, note'

function lastClosedMonth(): string {
  const d = new Date()
  return addMonths(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`, -1)
}

function numbers<T extends object>(rows: T[]): T[] {
  return rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v])) as T)
}

// Owners only. Our monthly P&L per store from the CPA, checked against
// Crisp and Altametrics.
export default function Financials() {
  const org = useOrg()
  const [month, setMonth] = useState(lastClosedMonth())
  const [books, setBooks] = useState<Books[]>([])
  const [corp, setCorp] = useState<Corporate[]>([])
  const [prevCorp, setPrevCorp] = useState<Corporate[]>([])
  const [months, setMonths] = useState<string[]>([])
  const [codes, setCodes] = useState<Codes>([])
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [b, c, p, m, cd, st] = await Promise.all([
      supabase.from('store_month_books').select(BOOKS_COLUMNS).eq('month', month),
      supabase.from('store_month_corporate').select(CORP_COLUMNS).eq('month', month),
      supabase.from('store_month_corporate').select(CORP_COLUMNS).eq('month', addMonths(month, -1)),
      supabase.from('store_month_books').select('month').order('month', { ascending: false }).limit(500),
      supabase.from('numbers_store_codes').select('store_id, books_code, alta_site_id'),
      supabase.from('numbers_check_settings').select('sales_tolerance_pct, dollars_tolerance, cogs_goal_pct').maybeSingle(),
    ])
    setError(b.error?.message ?? c.error?.message ?? cd.error?.message ?? null)
    setBooks(numbers((b.data ?? []) as Books[]))
    setCorp(numbers((c.data ?? []) as Corporate[]))
    setPrevCorp(numbers((p.data ?? []) as Corporate[]))
    setMonths([...new Set(((m.data ?? []) as { month: string }[]).map((r) => r.month))])
    setCodes((cd.data ?? []) as Codes)
    if (st.data) setSettings(numbers([st.data as Settings])[0])
  }, [month])

  useEffect(() => {
    load()
  }, [load])

  const stores = org.stores.filter((s) => s.active !== false)
  const monthOptions = useMemo(() => {
    const set = new Set([...months, lastClosedMonth(), addMonths(lastClosedMonth(), -1), month])
    return [...set].sort().reverse()
  }, [months, month])

  const rows = useMemo(
    () =>
      stores.map((s) => ({
        store: s,
        books: books.find((b) => b.store_id === s.id),
        corp: corp.find((c) => c.store_id === s.id),
        checks: checkStore(
          books.find((b) => b.store_id === s.id),
          corp.find((c) => c.store_id === s.id),
          prevCorp.find((c) => c.store_id === s.id),
          settings,
        ),
      })),
    [stores, books, corp, prevCorp, settings],
  )

  const haveAny = books.length > 0 || corp.length > 0

  return (
    <section>
      <PageHead title="Financials" sub="Our books from the CPA, checked against Crisp and Altametrics. Owners only.">
        <label className="inline">
          Month
          <select value={month} onChange={(e) => setMonth(e.target.value)}>
            {monthOptions.map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
          </select>
        </label>
      </PageHead>
      {error && <p className="error">{error}</p>}

      <FinUpload month={month} stores={stores} codes={codes} corp={corp} onSaved={load} onMonth={setMonth} />

      {!haveAny && <div className="card empty">Nothing for {monthLabel(month)} yet. Upload the CPA's workbook and the Altametrics report above.</div>}

      {books.length > 0 && <PnlTable month={month} rows={rows} districts={org.districts} />}
      {haveAny && <ChecksTable rows={rows} settings={settings} />}
      {haveAny && <Summary month={month} rows={rows} />}

      <FinSettings stores={stores} codes={codes} settings={settings} onSaved={load} />
    </section>
  )
}

type Row = { store: Store; books?: Books; corp?: Corporate; checks: StoreChecks }

function PnlTable({ month, rows, districts }: { month: string; rows: Row[]; districts: { id: string; name: string }[] }) {
  type T = { rev: number; py: number; pyRev: number; cogs: number; labor: number; slebitda: number; net: number; ytd: number; n: number }
  const sum = (list: Row[]): T =>
    list.reduce(
      (t, r) => {
        const b = r.books
        if (!b) return t
        return {
          rev: t.rev + (b.net_revenue ?? 0),
          // Last-year comparison only over stores that were open last year.
          py: t.py + (b.py_net_revenue ?? 0),
          pyRev: t.pyRev + (b.py_net_revenue ? (b.net_revenue ?? 0) : 0),
          cogs: t.cogs + (b.cogs ?? 0),
          labor: t.labor + (b.labor ?? 0),
          slebitda: t.slebitda + (b.slebitda ?? 0),
          net: t.net + (b.net_income ?? 0),
          ytd: t.ytd + (b.ytd_net_revenue ?? 0),
          n: t.n + 1,
        }
      },
      { rev: 0, py: 0, pyRev: 0, cogs: 0, labor: 0, slebitda: 0, net: 0, ytd: 0, n: 0 },
    )
  const line = (key: string, label: string, t: T, cls = '') => {
    if (!t.n) return null
    const vsPy = t.py ? ((t.pyRev - t.py) / t.py) * 100 : null
    const ratio = (v: number) => (t.rev ? (v / t.rev) * 100 : null)
    return (
      <tr key={key} className={cls}>
        <td>{label}</td>
        <td>{dollars(t.rev)}</td>
        <td>{vsPy == null ? '–' : <span className={vsPy >= 0 ? 'num-up' : 'num-down'}>{(vsPy >= 0 ? '+' : '') + vsPy.toFixed(1)}%</span>}</td>
        <td>{pct(ratio(t.cogs))}</td>
        <td>{pct(ratio(t.labor))}</td>
        <td className={t.slebitda < 0 ? 'num-down' : ''}>{dollars(t.slebitda)}</td>
        <td>{pct(ratio(t.slebitda))}</td>
        <td className={t.net < 0 ? 'num-down' : ''}>{dollars(t.net)}</td>
        <td>{dollars(t.ytd)}</td>
      </tr>
    )
  }
  const out: (ReactElement | null)[] = []
  const shown = districts.filter((d) => rows.some((r) => r.store.district_id === d.id && r.books))
  for (const d of shown) {
    const list = rows.filter((r) => r.store.district_id === d.id && r.books)
    for (const r of list) out.push(line(r.store.id, r.store.name, sum([r])))
    if (list.length > 1) out.push(line(`d-${d.id}`, `${d.name} total`, sum(list), 'num-district'))
  }
  if (shown.length > 1) out.push(line('all', 'All stores', sum(rows), 'num-total'))
  const missing = rows.filter((r) => !r.books && r.store.open)

  return (
    <div className="card num-table-wrap">
      <h2>{monthLabel(month)} P&amp;L, from our books</h2>
      <table className="num-table">
        <thead>
          <tr>
            <th>Store</th>
            <th>Net revenue</th>
            <th title="Same stores only: stores not open last year are left out">vs last yr</th>
            <th>COGS %</th>
            <th>Labor %</th>
            <th>SLEBITDA</th>
            <th>SLEBITDA %</th>
            <th>Net income</th>
            <th>YTD revenue</th>
          </tr>
        </thead>
        <tbody>{out}</tbody>
      </table>
      {missing.length > 0 && <p className="muted small">Not in the CPA's workbook this month: {missing.map((r) => r.store.name).join(', ')}.</p>}
    </div>
  )
}

function Diff({ c, pctOnly }: { c: Check; pctOnly?: boolean }) {
  if (c.theirs == null) return <span className="muted">–</span>
  if (c.diff == null) return <span>{dollars(c.theirs)}</span>
  const sign = c.diff >= 0 ? '+' : '\u2212'
  const label = pctOnly && c.diffPct != null ? `${sign}${Math.abs(c.diffPct).toFixed(1)}%` : `${sign}${dollars(Math.abs(c.diff))}`
  return (
    <span title={`${dollars(c.theirs)} vs ${dollars(c.ours)}`}>
      {dollars(c.theirs)} <span className={c.flag ? 'num-flag' : 'num-good'}>{label}</span>
    </span>
  )
}

function ChecksTable({ rows, settings }: { rows: Row[]; settings: Settings }) {
  const list = rows.filter((r) => r.books || r.corp)
  const flagged = list.reduce((n, r) => n + r.checks.flagCount, 0)
  const cogsCell = (v: number | null, flag: boolean) => <span className={flag ? 'num-flag' : ''}>{pct(v)}</span>
  return (
    <div className="card num-table-wrap">
      <div className="card-head">
        <h2>Checks against corporate numbers</h2>
        <span className={flagged ? 'pill st-new' : 'pill st-fixed'}>{flagged ? `${flagged} mismatch${flagged === 1 ? '' : 'es'}` : 'All matched'}</span>
      </div>
      <p className="muted small">
        Red when sales differ by more than {settings.sales_tolerance_pct}% or dollar amounts by more than {dollars(settings.dollars_tolerance)}. Corporate figure first, then the gap from ours. COGS goal {settings.cogs_goal_pct}%.
      </p>
      <table className="num-table num-checks">
        <thead>
          <tr>
            <th>Store</th>
            <th>Books sales</th>
            <th>Crisp</th>
            <th>Altametrics</th>
            <th>Opening vs last close</th>
            <th>Closing vs books inv.</th>
            <th>Deliveries vs invoices</th>
            <th>COGS % books / Alta / re-done</th>
            <th>Labor % books / Swig IQ</th>
          </tr>
        </thead>
        <tbody>
          {list.map(({ store, books, checks }) => (
            <tr key={store.id}>
              <td>{store.name}</td>
              <td>{dollars(books?.net_revenue)}</td>
              <td>
                <Diff c={checks.sales.crisp} pctOnly />
              </td>
              <td>
                <Diff c={checks.sales.alta} pctOnly />
              </td>
              <td>
                <Diff c={checks.inventoryRollover} />
              </td>
              <td>
                <Diff c={checks.inventoryVsBooks} />
              </td>
              <td>
                <Diff c={checks.deliveries} />
              </td>
              <td>
                {cogsCell(checks.cogs.books, checks.cogs.flags.books)} / {cogsCell(checks.cogs.alta, checks.cogs.flags.alta)} / {cogsCell(checks.cogs.recomputed, checks.cogs.flags.recomputed)}
              </td>
              <td>
                {pct(checks.labor.books)} / {pct(checks.labor.swigiq)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">
        "Re-done" COGS = Altametrics actual usage ÷ our books sales. Books labor % includes all labor; Swig IQ counts hourly wages only, so expect it lower.
      </p>
    </div>
  )
}

function Summary({ month, rows }: { month: string; rows: Row[] }) {
  const [copied, setCopied] = useState(false)
  const text = mismatchSummary(
    month,
    rows.filter((r) => r.books || r.corp).map((r) => ({ name: r.store.name, checks: r.checks })),
  )
  async function copy() {
    await navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return (
    <div className="card">
      <div className="card-head">
        <h2>Summary to send corporate</h2>
        <button type="button" className="small" onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <textarea readOnly rows={Math.min(18, text.split('\n').length + 1)} value={text} className="num-summary" />
    </div>
  )
}
