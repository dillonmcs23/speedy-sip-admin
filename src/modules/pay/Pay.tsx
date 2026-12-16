import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useOrg } from '../../lib/org'
import { itemLabel } from '../../lib/equipment'
import PageHead from '../../components/PageHead'
import { money } from '../repairs/data'

type PaidPerson = { id: string; full_name: string | null; email: string; hourly_rate: number | null }
type Line = { id: string; tech_id: string; hours: number; receipts: number; payment_id: string | null; paid_rate: number | null; work_date: string; repairs: { store_id: string; item: string; other_item: string | null } | null }
type Payment = { id: string; tech_id: string; paid_on: string; hours: number; rate: number; labor: number; receipts: number; total: number }

// Owners only (area 'pay'; the tables also check is_owner).
export default function Pay() {
  const org = useOrg()
  const [people, setPeople] = useState<PaidPerson[]>([])
  const [lines, setLines] = useState<Line[]>([])
  const [payments, setPayments] = useState<Payment[]>([])
  const [confirm, setConfirm] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [p, l, pay] = await Promise.all([
      supabase.from('profiles').select('id, full_name, email, hourly_rate').eq('is_paid', true).eq('active', true),
      supabase.from('repair_work').select('id, tech_id, hours, receipts, payment_id, paid_rate, work_date, repairs(store_id, item, other_item)').order('work_date', { ascending: false }).limit(2000),
      supabase.from('payments').select('id, tech_id, paid_on, hours, rate, labor, receipts, total').order('paid_on', { ascending: false }).limit(100),
    ])
    setPeople((p.data ?? []) as PaidPerson[])
    setLines((l.data ?? []) as unknown as Line[])
    setPayments((pay.data ?? []) as Payment[])
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const byStore = useMemo(() => {
    const out: Record<string, number> = {}
    for (const l of lines) {
      const rate = l.paid_rate ?? people.find((p) => p.id === l.tech_id)?.hourly_rate ?? 0
      const k = l.repairs?.store_id ?? '?'
      out[k] = (out[k] ?? 0) + Number(l.hours) * Number(rate) + Number(l.receipts)
    }
    return Object.entries(out).sort((a, b) => b[1] - a[1])
  }, [lines, people])
  const maxStore = byStore[0]?.[1] ?? 1

  async function pay(id: string) {
    if (confirm !== id) return setConfirm(id)
    setConfirm(null)
    setError(null)
    const { error } = await supabase.rpc('record_payment', { p_tech: id })
    if (error) setError(error.message)
    load()
  }

  return (
    <section>
      <PageHead title="Repair pay" sub="What we owe for repair hours and receipts. Set rates on the Team page." />
      {people.length === 0 && <div className="card empty">Nobody is marked as paid yet. Turn on "Paid for repairs" for Mark on the Team page.</div>}
      <div className="tiles">
        {people.map((p) => {
          const unpaid = lines.filter((l) => l.tech_id === p.id && !l.payment_id)
          const hours = unpaid.reduce((s, l) => s + Number(l.hours), 0)
          const receipts = unpaid.reduce((s, l) => s + Number(l.receipts), 0)
          const rate = Number(p.hourly_rate ?? 0)
          return (
            <div key={p.id} className="card">
              <h2>{p.full_name || p.email}</h2>
              <p className="big-number">{money(hours * rate + receipts)}</p>
              <p className="muted">
                {hours} hr × {p.hourly_rate ? money(rate) : 'no rate set'} + {money(receipts)} receipts · {unpaid.length} entries
              </p>
              <button type="button" disabled={!unpaid.length || !p.hourly_rate} onClick={() => pay(p.id)}>
                {confirm === p.id ? 'Tap again to record payment' : `Record payment to ${(p.full_name || p.email).split(' ')[0]}`}
              </button>
            </div>
          )
        })}
      </div>
      {error && <p className="error">{error}</p>}

      <div className="card">
        <h2>Unpaid entries</h2>
        <ul className="history">
          {lines.filter((l) => !l.payment_id).map((l) => (
            <li key={l.id}>
              <span>
                {l.work_date} · {org.storeName(l.repairs?.store_id)} · {l.repairs ? itemLabel(l.repairs.item, l.repairs.other_item) : ''}
              </span>
              <span className="muted">
                {Number(l.hours)} hr · {money(Number(l.receipts))}
              </span>
            </li>
          ))}
        </ul>
      </div>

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

      <div className="card">
        <h2>Payments</h2>
        <ul className="history">
          {payments.map((p) => (
            <li key={p.id}>
              <span>
                {p.paid_on} · {org.personName(p.tech_id)}
              </span>
              <span className="muted">
                {Number(p.hours)} hr × {money(Number(p.rate))} + {money(Number(p.receipts))} = <strong>{money(Number(p.total))}</strong>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
