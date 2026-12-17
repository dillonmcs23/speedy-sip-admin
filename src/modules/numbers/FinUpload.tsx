import { useEffect, useState } from 'react'
import type { Store } from '../../lib/org'
import { supabase } from '../../lib/supabase'
import { dollars } from './data'
import { matchStore } from './data'
import { monthLabel, parseAltametrics, parseBooks, type AltaFile, type BooksFile, type Corporate, type SheetIn } from './financials'
import type { Codes } from './FinSettings'

type Msg = { ok: boolean; text: string } | null

async function readWorkbook(file: File): Promise<SheetIn[]> {
  // Loaded only when someone uploads, to keep the app small.
  const { default: readXlsxFile } = await import('read-excel-file/browser')
  return (await readXlsxFile(file)) as unknown as SheetIn[]
}

// Upload the CPA's workbook and the Altametrics export, and type in the
// numbers that only come from screens (Crisp, invoices, Swig IQ).
export default function FinUpload({ month, stores, codes, corp, onSaved, onMonth }: { month: string; stores: Store[]; codes: Codes; corp: Corporate[]; onSaved: () => void; onMonth: (m: string) => void }) {
  return (
    <div className="card">
      <h2>Add this month's numbers</h2>
      <div className="num-uploads">
        <BooksUpload stores={stores} codes={codes} onSaved={onSaved} onMonth={onMonth} />
        <AltaUpload stores={stores} codes={codes} onSaved={onSaved} onMonth={onMonth} />
      </div>
      <ManualEntry month={month} stores={stores} corp={corp} onSaved={onSaved} />
    </div>
  )
}

function BooksUpload({ stores, codes, onSaved, onMonth }: { stores: Store[]; codes: Codes; onSaved: () => void; onMonth: (m: string) => void }) {
  const [file, setFile] = useState<{ name: string; parsed: BooksFile } | null>(null)
  const [msg, setMsg] = useState<Msg>(null)
  const [saving, setSaving] = useState(false)

  async function pick(f: File | undefined) {
    setMsg(null)
    setFile(null)
    if (!f) return
    try {
      setFile({ name: f.name, parsed: parseBooks(await readWorkbook(f)) })
    } catch (e) {
      setMsg({ ok: false, text: `Couldn't read that file: ${(e as Error).message}` })
    }
  }

  const storeFor = (code: string) => codes.find((c) => c.books_code === code)?.store_id
  const matched = file?.parsed.stores.filter((s) => storeFor(s.code)) ?? []
  const unmatched = file?.parsed.stores.filter((s) => !storeFor(s.code)) ?? []

  async function save() {
    if (!file?.parsed.month || !matched.length) return
    setSaving(true)
    const m = file.parsed.month
    const { error } = await supabase.from('store_month_books').upsert(
      matched.map((s) => ({
        store_id: storeFor(s.code)!,
        month: m,
        net_revenue: s.net_revenue,
        cogs: s.cogs,
        labor: s.labor,
        occupancy: s.occupancy,
        card_fees: s.card_fees,
        other_expenses: s.other_expenses,
        total_expenses: s.total_expenses,
        slebitda: s.slebitda,
        net_income: s.net_income,
        py_net_revenue: s.py_net_revenue,
        py_net_income: s.py_net_income,
        ytd_net_revenue: s.ytd_net_revenue,
        ytd_net_income: s.ytd_net_income,
        inventory_end: s.inventory_end,
        cash_end: s.cash_end,
        lines: s.lines,
        source_file: file.name,
      })),
      { onConflict: 'store_id,month' },
    )
    setSaving(false)
    if (error) return setMsg({ ok: false, text: error.message })
    setMsg({ ok: true, text: `Saved ${matched.length} stores for ${monthLabel(m)}.` })
    setFile(null)
    onMonth(m)
    onSaved()
  }

  return (
    <div className="num-upload">
      <h3>1. CPA workbook</h3>
      <p className="muted small">The monthly "Territory 9 SWIG IS and BS" Excel file, with a tab per store.</p>
      <input type="file" accept=".xlsx" onChange={(e) => pick(e.target.files?.[0])} />
      {file && (
        <div className="num-preview">
          <p>
            <strong>{file.parsed.month ? monthLabel(file.parsed.month) : 'Month not found'}</strong> · {file.parsed.stores.length} store tabs
          </p>
          <ul className="history small">
            {matched.map((s) => (
              <li key={s.code}>
                <span>
                  {s.code} → {stores.find((x) => x.id === storeFor(s.code))?.name}
                </span>
                <span className="muted">{dollars(s.net_revenue)} revenue</span>
              </li>
            ))}
          </ul>
          {unmatched.length > 0 && (
            <p className="error small">
              Not linked to a store (set it under Store codes below): {unmatched.map((s) => `${s.code} ${s.name}`).join(', ')}
            </p>
          )}
          {file.parsed.problems.map((p) => (
            <p key={p} className="error small">
              {p}
            </p>
          ))}
          <button type="button" disabled={saving || !matched.length || !file.parsed.month} onClick={save}>
            {saving ? 'Saving…' : `Save ${matched.length} stores`}
          </button>
        </div>
      )}
      {msg && <p className={msg.ok ? 'notice' : 'error'}>{msg.text}</p>}
    </div>
  )
}

function AltaUpload({ stores, codes, onSaved, onMonth }: { stores: Store[]; codes: Codes; onSaved: () => void; onMonth: (m: string) => void }) {
  const [parsed, setParsed] = useState<AltaFile | null>(null)
  const [msg, setMsg] = useState<Msg>(null)
  const [saving, setSaving] = useState(false)

  async function pick(f: File | undefined) {
    setMsg(null)
    setParsed(null)
    if (!f) return
    try {
      setParsed(parseAltametrics(await readWorkbook(f)))
    } catch (e) {
      setMsg({ ok: false, text: `Couldn't read that file: ${(e as Error).message}` })
    }
  }

  // Site ID first; the site name as a fallback for stores with no ID yet.
  const storeFor = (siteId: string, siteName: string) => codes.find((c) => c.alta_site_id === siteId)?.store_id ?? matchStore(stores, siteName)?.id
  const rows = parsed?.rows.map((r) => ({ ...r, store_id: storeFor(r.site_id, r.site_name) })) ?? []
  const good = rows.filter((r) => r.store_id)

  async function save() {
    if (!parsed?.month || !good.length) return
    setSaving(true)
    const m = parsed.month
    const { error } = await supabase.from('store_month_corporate').upsert(
      good.map((r) => ({
        store_id: r.store_id!,
        month: m,
        alta_net_sales: r.net_sales,
        alta_opening: r.opening,
        alta_deliveries: r.deliveries,
        alta_transfer_in: r.transfer_in,
        alta_transfer_out: r.transfer_out,
        alta_actual_usage: r.actual_usage,
        alta_closing: r.closing,
        alta_status: r.status,
      })),
      { onConflict: 'store_id,month' },
    )
    setSaving(false)
    if (error) return setMsg({ ok: false, text: error.message })
    setMsg({ ok: true, text: `Saved Altametrics for ${good.length} stores, ${monthLabel(m)}.` })
    setParsed(null)
    onMonth(m)
    onSaved()
  }

  return (
    <div className="num-upload">
      <h3>2. Altametrics report</h3>
      <p className="muted small">Zip Reports &gt; Inventory Tracking &gt; Inventory Summary Report, all stores, one month, Monthly, "Run Excel".</p>
      <input type="file" accept=".xlsx" onChange={(e) => pick(e.target.files?.[0])} />
      {parsed && (
        <div className="num-preview">
          <p>
            <strong>{parsed.month ? monthLabel(parsed.month) : 'Month not found'}</strong> · {rows.length} sites
          </p>
          <ul className="history small">
            {rows.map((r) => (
              <li key={r.site_id}>
                <span>
                  {r.site_name} → {r.store_id ? stores.find((s) => s.id === r.store_id)?.name : <span className="num-flag">no store</span>}
                </span>
                <span className="muted">
                  {dollars(r.net_sales)} sales{r.status && r.status !== 'Finalized' ? ` · ${r.status}` : ''}
                </span>
              </li>
            ))}
          </ul>
          {parsed.problems.map((p) => (
            <p key={p} className="error small">
              {p}
            </p>
          ))}
          <button type="button" disabled={saving || !good.length || !parsed.month} onClick={save}>
            {saving ? 'Saving…' : `Save ${good.length} stores`}
          </button>
        </div>
      )}
      {msg && <p className={msg.ok ? 'notice' : 'error'}>{msg.text}</p>}
    </div>
  )
}

type Manual = Record<string, { crisp: string; invoices: string; labor: string }>

function ManualEntry({ month, stores, corp, onSaved }: { month: string; stores: Store[]; corp: Corporate[]; onSaved: () => void }) {
  const [draft, setDraft] = useState<Manual>({})
  const [msg, setMsg] = useState<Msg>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setDraft({})
    setMsg(null)
  }, [month])

  const shown = stores.filter((s) => s.open)
  const value = (id: string, k: 'crisp' | 'invoices' | 'labor') => {
    if (draft[id]) return draft[id][k]
    const c = corp.find((x) => x.store_id === id)
    const v = k === 'crisp' ? c?.crisp_net_sales : k === 'invoices' ? c?.invoice_total : c?.swigiq_labor_pct
    return v == null ? '' : String(v)
  }
  const edit = (id: string, k: 'crisp' | 'invoices' | 'labor', v: string) =>
    setDraft({ ...draft, [id]: { crisp: value(id, 'crisp'), invoices: value(id, 'invoices'), labor: value(id, 'labor'), [k]: v } })

  async function save() {
    const n = (s: string) => (s.trim() === '' ? null : Number(s.replace(/[$,%\s]/g, '')))
    const rows = Object.entries(draft).map(([store_id, d]) => ({ store_id, month, crisp_net_sales: n(d.crisp), invoice_total: n(d.invoices), swigiq_labor_pct: n(d.labor) }))
    if (rows.some((r) => [r.crisp_net_sales, r.invoice_total, r.swigiq_labor_pct].some((v) => v != null && (!Number.isFinite(v) || v < 0)))) return setMsg({ ok: false, text: 'Numbers only, no negatives.' })
    setSaving(true)
    const { error } = await supabase.from('store_month_corporate').upsert(rows, { onConflict: 'store_id,month' })
    setSaving(false)
    if (error) return setMsg({ ok: false, text: error.message })
    setDraft({})
    setMsg({ ok: true, text: `Saved ${rows.length} store${rows.length === 1 ? '' : 's'}.` })
    onSaved()
  }

  return (
    <div className="num-manual">
      <h3>3. From the screens, for {monthLabel(month)}</h3>
      <p className="muted small">Crisp net sales for the month, the total of the month's finalized invoices in Altametrics, and the Swig IQ labor %. Leave blank what you don't have.</p>
      <div className="num-table-wrap">
        <table className="num-table">
          <thead>
            <tr>
              <th>Store</th>
              <th>Crisp net sales ($)</th>
              <th>Invoice total ($)</th>
              <th>Swig IQ labor %</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((s) => (
              <tr key={s.id}>
                <td>{s.name}</td>
                <td>
                  <input inputMode="decimal" value={value(s.id, 'crisp')} onChange={(e) => edit(s.id, 'crisp', e.target.value)} aria-label={`${s.name} Crisp net sales`} />
                </td>
                <td>
                  <input inputMode="decimal" value={value(s.id, 'invoices')} onChange={(e) => edit(s.id, 'invoices', e.target.value)} aria-label={`${s.name} invoice total`} />
                </td>
                <td>
                  <input inputMode="decimal" value={value(s.id, 'labor')} onChange={(e) => edit(s.id, 'labor', e.target.value)} aria-label={`${s.name} Swig IQ labor percent`} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="num-actions">
        <button type="button" disabled={saving || !Object.keys(draft).length} onClick={save}>
          {saving ? 'Saving…' : 'Save these numbers'}
        </button>
        {msg && <span className={msg.ok ? 'notice' : 'error'}>{msg.text}</span>}
      </div>
    </div>
  )
}
