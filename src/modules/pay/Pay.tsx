import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { useOrg } from '../../lib/org'
import { EQUIPMENT_LABELS, itemLabel } from '../../lib/equipment'
import PageHead from '../../components/PageHead'
import { money } from '../repairs/data'

type PaidPerson = { id: string; full_name: string | null; email: string; hourly_rate: number | null }
type Line = {
  id: string
  repair_id: string
  tech_id: string
  hours: number
  receipts: number
  company_receipts: number
  note: string | null
  invoice_id: string | null
  payment_id: string | null
  paid_rate: number | null
  work_date: string
  repairs: { store_id: string; item: string; other_item: string | null; rate_override: number | null } | null
}
type Invoice = { id: string; number: number; tech_id: string; hours: number; rate: number; labor: number; receipts: number; company_receipts: number; total: number; note: string | null; status: 'sent' | 'paid'; sent_at: string; emailed_at: string | null; paid_at: string | null }

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

// Invoices. A paid tech (Mark) sees what he hasn't billed yet and sends it as
// one invoice, which is emailed to Speedy Sip AP. Owners see every invoice and
// mark them paid.
export default function Pay() {
  const { profile } = useAuth()
  const org = useOrg()
  const owner = profile?.role === 'owner'
  const [people, setPeople] = useState<PaidPerson[]>([])
  const [lines, setLines] = useState<Line[]>([])
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [confirm, setConfirm] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [p, l, inv] = await Promise.all([
      supabase.from('profiles').select('id, full_name, email, hourly_rate').eq('is_paid', true).eq('active', true),
      supabase
        .from('repair_work')
        .select('id, repair_id, tech_id, hours, receipts, company_receipts, note, invoice_id, payment_id, paid_rate, work_date, repairs(store_id, item, other_item, rate_override)')
        .order('work_date', { ascending: false })
        .limit(2000),
      supabase.from('invoices').select('*').order('sent_at', { ascending: false }).limit(200),
    ])
    setPeople((p.data ?? []) as PaidPerson[])
    setLines((l.data ?? []) as unknown as Line[])
    setInvoices((inv.data ?? []) as Invoice[])
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const rateOf = (techId: string) => Number(people.find((p) => p.id === techId)?.hourly_rate ?? 0)
  const unbilled = (techId: string) => lines.filter((l) => l.tech_id === techId && !l.invoice_id && !l.payment_id)

  async function send(techId: string) {
    const key = `send-${techId}`
    if (confirm !== key) return setConfirm(key)
    setConfirm(null)
    setBusy(true)
    setError(null)
    setMsg(null)
    const body = owner && techId !== profile?.id ? { tech_id: techId, note, labels: EQUIPMENT_LABELS } : { note, labels: EQUIPMENT_LABELS }
    const { data, error } = await supabase.functions.invoke('send-invoice', { body })
    if (error || data?.error) {
      setError(data?.error ?? (await error?.context?.json?.().catch(() => null))?.error ?? 'Could not send it. Try again.')
    } else {
      setNote('')
      setMsg(data.emailed ? `Invoice #${data.number} for ${money(Number(data.total))} was sent to Speedy Sip AP.` : `Invoice #${data.number} was saved, but the email didn't go out. Tell Dillon.`)
    }
    setBusy(false)
    load()
  }

  async function resend(inv: Invoice) {
    setBusy(true)
    setMsg(null)
    const { data, error } = await supabase.functions.invoke('send-invoice', { body: { invoice_id: inv.id, labels: EQUIPMENT_LABELS } })
    setMsg(error || !data?.emailed ? 'The email did not go out.' : `Invoice #${inv.number} was emailed again.`)
    setBusy(false)
  }

  async function setPaid(inv: Invoice, paid: boolean) {
    const key = `paid-${inv.id}`
    if (paid && confirm !== key) return setConfirm(key)
    setConfirm(null)
    const { error } = await supabase.rpc('set_invoice_paid', { p_invoice: inv.id, p_paid: paid })
    if (error) setError(error.message)
    load()
  }

  const byStore = useMemo(() => {
    const out: Record<string, number> = {}
    for (const l of lines) {
      const rate = l.paid_rate ?? l.repairs?.rate_override ?? rateOf(l.tech_id)
      const k = l.repairs?.store_id ?? '?'
      out[k] = (out[k] ?? 0) + Number(l.hours) * Number(rate) + Number(l.receipts) + Number(l.company_receipts ?? 0)
    }
    return Object.entries(out).sort((a, b) => b[1] - a[1])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, people])
  const maxStore = byStore[0]?.[1] ?? 1

  if (!profile) return null
  const billers = owner ? people : people.filter((p) => p.id === profile.id)
  const waiting = invoices.filter((i) => i.status === 'sent')
  const paid = invoices.filter((i) => i.status === 'paid')

  const lineRow = (l: Line) => (
    <li key={l.id}>
      <span>
        {l.work_date} · <Link to={`/repairs/${l.repair_id}`}>{org.storeName(l.repairs?.store_id)} · {l.repairs ? itemLabel(l.repairs.item, l.repairs.other_item) : ''}</Link>
        {l.note && <span className="muted"> · {l.note}</span>}
      </span>
      <span className="muted">
        {Number(l.hours)} hr{Number(l.receipts) > 0 && ` · ${money(Number(l.receipts))} my card`}
        {Number(l.company_receipts) > 0 && ` · ${money(Number(l.company_receipts))} company`}
      </span>
    </li>
  )

  const invoiceCard = (inv: Invoice) => (
    <li key={inv.id} className="card invoice">
      <button type="button" className="plain inv-head" onClick={() => setOpen(open === inv.id ? null : inv.id)} aria-expanded={open === inv.id}>
        <span>
          <strong>Invoice #{inv.number}</strong>
          <span className="muted">
            {' '}
            · {owner ? `${org.personName(inv.tech_id)} · ` : ''}
            {day(inv.sent_at)}
          </span>
        </span>
        <span className="inv-total">
          {money(Number(inv.total))} <span className={`pill ${inv.status === 'paid' ? 'st-fixed' : 'st-new'}`}>{inv.status === 'paid' ? 'Paid' : 'Waiting'}</span>
        </span>
      </button>
      {open === inv.id && (
        <div>
          <ul className="history">{lines.filter((l) => l.invoice_id === inv.id).map(lineRow)}</ul>
          <p className="muted">
            {Number(inv.hours)} hr = {money(Number(inv.labor))} labor + {money(Number(inv.receipts))} pay-back receipts
            {Number(inv.company_receipts) > 0 && ` · ${money(Number(inv.company_receipts))} on company card (not owed)`}
            {inv.paid_at && ` · paid ${day(inv.paid_at)}`}
          </p>
          {inv.note && <p>Note: {inv.note}</p>}
          <div className="steps">
            {owner && inv.status === 'sent' && (
              <button type="button" onClick={() => setPaid(inv, true)}>
                {confirm === `paid-${inv.id}` ? 'Tap again to mark paid' : 'Mark paid'}
              </button>
            )}
            {owner && inv.status === 'paid' && (
              <button type="button" className="secondary" onClick={() => setPaid(inv, false)}>
                Undo paid
              </button>
            )}
            <button type="button" className="secondary" disabled={busy} onClick={() => resend(inv)}>
              Email it again
            </button>
          </div>
        </div>
      )}
    </li>
  )

  return (
    <section className="narrow">
      <PageHead
        title="Invoices"
        sub={owner ? 'Repair hours and receipts. Invoices are emailed to Speedy Sip AP; mark them paid here.' : 'Log hours and receipts on each repair. When you want to get paid, send an invoice here.'}
      />
      {msg && <p className="notice">{msg}</p>}
      {error && <p className="error">{error}</p>}

      {owner && people.length === 0 && <div className="card empty">Nobody is set up to be paid yet. On the Team page, add Mark as a Repair tech and turn on "Paid for repairs" with his hourly rate.</div>}

      {billers.map((p) => {
        const mine = unbilled(p.id)
        const hours = mine.reduce((s, l) => s + Number(l.hours), 0)
        const receipts = mine.reduce((s, l) => s + Number(l.receipts), 0)
        const rate = Number(p.hourly_rate ?? 0)
        const labor = mine.reduce((s, l) => s + Number(l.hours) * Number(l.repairs?.rate_override ?? rate), 0)
        const first = (p.full_name || p.email).split(' ')[0]
        return (
          <div key={p.id} className="card form">
            <h2>{owner ? `${p.full_name || p.email}: not billed yet` : 'Ready to bill'}</h2>
            <p className="big-number">{money(labor + receipts)}</p>
            <p className="muted">
              {hours} hr × {p.hourly_rate ? money(rate) : 'no rate set'} + {money(receipts)} receipts to pay back. Jobs bill on their own when marked Fixed; this sends anything still open.
            </p>
            {mine.length > 0 ? <ul className="history">{mine.map(lineRow)}</ul> : <p className="muted">Nothing to bill. Log hours and receipts on a repair first.</p>}
            {mine.length > 0 && (
              <>
                <label>
                  Note for AP (optional)
                  <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Week of Dec 15" />
                </label>
                <button type="button" className="big" disabled={busy || !p.hourly_rate} onClick={() => send(p.id)}>
                  {busy ? 'Sending…' : confirm === `send-${p.id}` ? `Tap again to send ${money(labor + receipts)}` : owner && p.id !== profile.id ? `Send ${first}'s invoice to AP` : 'Send invoice to Speedy Sip'}
                </button>
                {!p.hourly_rate && <p className="error">An owner needs to set the hourly rate on the Team page first.</p>}
              </>
            )}
          </div>
        )
      })}

      {waiting.length > 0 && (
        <>
          <h2 className="section-title">Waiting to be paid</h2>
          <ul className="list invoices">{waiting.map(invoiceCard)}</ul>
        </>
      )}
      {paid.length > 0 && (
        <>
          <h2 className="section-title">Paid</h2>
          <ul className="list invoices">{paid.map(invoiceCard)}</ul>
        </>
      )}

      {owner && byStore.length > 0 && (
        <div className="card">
          <h2>Repair spend by store</h2>
          {byStore.map(([s, v]) => (
            <div key={s} className="bar-row">
              <span>{org.storeName(s)}</span>
              <span className="bar">
                <span style={{ width: `${(v / maxStore) * 100}%` }} />
              </span>
              <span>{money(v)}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
