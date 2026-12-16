import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { useOrg } from '../../lib/org'
import PageHead from '../../components/PageHead'
import { day, isInvManager, isInvOrderer, money, ORDER_COLUMNS, ORDER_STATUS, qty, useItems, type Order, type OrderLine } from './data'

export default function OrderDetail() {
  const { id } = useParams()
  const { profile } = useAuth()
  const org = useOrg()
  const navigate = useNavigate()
  const { items } = useItems(true)
  const [order, setOrder] = useState<Order | null | undefined>(undefined)
  const [lines, setLines] = useState<OrderLine[]>([])
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [adding, setAdding] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  const load = useCallback(async () => {
    const [o, l] = await Promise.all([
      supabase.from('inventory_orders').select(ORDER_COLUMNS).eq('id', id!).maybeSingle(),
      supabase.from('inventory_order_lines').select('order_id, item_id, cases, case_cost, received_cases').eq('order_id', id!),
    ])
    setOrder((o.data as Order) ?? null)
    setLines((l.data ?? []) as OrderLine[])
    setEdits({})
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  const itemById = useMemo(() => new Map((items ?? []).map((i) => [i.id, i])), [items])
  const sorted = useMemo(
    () => [...lines].sort((a, b) => (itemById.get(a.item_id)?.sort ?? 0) - (itemById.get(b.item_id)?.sort ?? 0)),
    [lines, itemById],
  )

  if (order === undefined || !profile) return <p className="muted">Loading…</p>
  if (order === null) return <div className="card empty">That order isn't here, or it's at a store you can't see.</div>

  const draft = order.status === 'draft'
  const submitted = order.status === 'submitted'
  const canEdit = draft && isInvOrderer(profile.role)
  const canManage = isInvManager(profile.role)
  const canReceive = submitted && isInvOrderer(profile.role)
  const total = lines.reduce((sum, l) => sum + Number(l.cases) * Number(l.case_cost ?? 0), 0)

  async function run(work: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true)
    setError(null)
    const { error } = await work()
    if (error) setError(error.message)
    await load()
    setBusy(false)
  }

  // Save typed amounts: case counts on a draft, received amounts once ordered.
  async function saveEdits() {
    const field = draft ? 'cases' : 'received_cases'
    for (const [item_id, v] of Object.entries(edits)) {
      const n = Math.max(0, Number(v))
      if (Number.isNaN(n)) continue
      const { error } = await supabase.from('inventory_order_lines').update({ [field]: n }).eq('order_id', order!.id).eq('item_id', item_id)
      if (error) return { error }
    }
    return { error: null }
  }

  function setStatus(status: Order['status']) {
    return run(async () => {
      if (status !== 'cancelled') {
        const saved = await saveEdits()
        if (saved.error) return saved
      }
      if (status === 'received') {
        // Lines nobody touched arrived in full.
        for (const l of lines.filter((l) => l.received_cases === null && !(l.item_id in edits))) {
          const r = await supabase.from('inventory_order_lines').update({ received_cases: l.cases }).eq('order_id', order!.id).eq('item_id', l.item_id)
          if (r.error) return r
        }
      }
      return supabase.from('inventory_orders').update({ status }).eq('id', order!.id)
    })
  }

  function addItem() {
    const item = itemById.get(adding)
    if (!item) return
    setAdding('')
    run(() => supabase.from('inventory_order_lines').insert({ order_id: order!.id, item_id: item.id, cases: 1, case_cost: item.case_cost }))
  }

  function removeLine(itemId: string) {
    run(() => supabase.from('inventory_order_lines').delete().eq('order_id', order!.id).eq('item_id', itemId))
  }

  async function deleteDraft() {
    if (!confirm('Delete this draft order?')) return
    const { error } = await supabase.from('inventory_orders').delete().eq('id', order!.id)
    if (error) setError(error.message)
    else navigate('/inventory/orders')
  }

  // Plain text for a vendor email or text.
  async function copyText() {
    const text = [
      `${org.storeName(order!.store_id)} order${order!.vendor ? ` for ${order!.vendor}` : ''}`,
      ...sorted.map((l) => {
        const i = itemById.get(l.item_id)
        return `${qty(Number(edits[l.item_id] ?? l.cases))} case(s)  ${i?.name ?? ''}${i?.sku ? ` (${i.sku})` : ''}`
      }),
    ].join('\n')
    await navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const notOnOrder = (items ?? []).filter((i) => i.active && !lines.some((l) => l.item_id === i.id))

  return (
    <div>
      <PageHead
        title={`${org.storeName(order.store_id)} order`}
        sub={`Started ${day(order.created_at)} by ${org.personName(order.created_by)}${
          order.submitted_at ? ` · ordered ${day(order.submitted_at)} by ${org.personName(order.submitted_by)}` : ''
        }${order.received_at ? ` · received ${day(order.received_at)} by ${org.personName(order.received_by)}` : ''}`}
      >
        <span className={`pill inv-${order.status}`}>{ORDER_STATUS[order.status]}</span>
      </PageHead>
      <p>
        <Link to="/inventory/orders">← All orders</Link>
      </p>

      <div className="card">
        {canEdit ? (
          <label className="inline">
            Vendor
            <input
              defaultValue={order.vendor ?? ''}
              maxLength={80}
              placeholder="Who this order goes to"
              onBlur={(e) => {
                const v = e.target.value.trim() || null
                if (v !== order.vendor) run(() => supabase.from('inventory_orders').update({ vendor: v }).eq('id', order.id))
              }}
            />
          </label>
        ) : (
          order.vendor && (
            <p>
              <strong>Vendor:</strong> {order.vendor}
            </p>
          )
        )}

        <div className="table-wrap">
          <table className="inv-table">
            <thead>
              <tr>
                <th>Item</th>
                <th className="num">Cases</th>
                {!draft && <th className="num">Received</th>}
                <th className="num">Cost</th>
                {canEdit && <th />}
              </tr>
            </thead>
            <tbody>
              {sorted.map((l) => {
                const i = itemById.get(l.item_id)
                const short = l.received_cases !== null && Number(l.received_cases) < Number(l.cases)
                return (
                  <tr key={l.item_id} className={short ? 'short' : ''}>
                    <td>
                      {i?.name}
                      {i && <span className="muted small"> · {qty(Number(i.per_case))} {i.count_unit} per case</span>}
                    </td>
                    <td className="num">
                      {canEdit ? (
                        <input
                          className="num"
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="any"
                          value={edits[l.item_id] ?? String(l.cases)}
                          onChange={(e) => setEdits({ ...edits, [l.item_id]: e.target.value })}
                          aria-label={`${i?.name} cases`}
                        />
                      ) : (
                        qty(Number(l.cases))
                      )}
                    </td>
                    {!draft && (
                      <td className="num">
                        {canReceive ? (
                          <input
                            className="num"
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="any"
                            value={edits[l.item_id] ?? String(l.received_cases ?? l.cases)}
                            onChange={(e) => setEdits({ ...edits, [l.item_id]: e.target.value })}
                            aria-label={`${i?.name} received`}
                          />
                        ) : l.received_cases === null ? (
                          '–'
                        ) : (
                          qty(Number(l.received_cases))
                        )}
                      </td>
                    )}
                    <td className="num">{l.case_cost !== null ? money(Number(l.cases) * Number(l.case_cost)) : '–'}</td>
                    {canEdit && (
                      <td className="num">
                        <button type="button" className="link" onClick={() => removeLine(l.item_id)} disabled={busy}>
                          Remove
                        </button>
                      </td>
                    )}
                  </tr>
                )
              })}
              {!lines.length && (
                <tr>
                  <td colSpan={5} className="muted">
                    Nothing on this order yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {total > 0 && (
          <p>
            <strong>Estimated total: {money(total)}</strong>
          </p>
        )}

        {canEdit && notOnOrder.length > 0 && (
          <div className="toolbar" style={{ marginTop: 12 }}>
            <select value={adding} onChange={(e) => setAdding(e.target.value)} aria-label="Add an item">
              <option value="">Add an item…</option>
              {notOnOrder.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </select>
            <button type="button" className="secondary small" onClick={addItem} disabled={!adding || busy}>
              Add
            </button>
          </div>
        )}
      </div>

      {error && <p className="error">{error}</p>}

      <div className="toolbar">
        {canEdit && Object.keys(edits).length > 0 && (
          <button type="button" className="secondary" disabled={busy} onClick={() => run(saveEdits)}>
            Save changes
          </button>
        )}
        {draft && canManage && (
          <button type="button" disabled={busy || !lines.length} onClick={() => setStatus('submitted')}>
            Mark as ordered
          </button>
        )}
        {draft && !canManage && canEdit && <span className="muted small">Your GM reviews and places the order.</span>}
        {canReceive && (
          <button type="button" disabled={busy} onClick={() => setStatus('received')}>
            Mark received
          </button>
        )}
        {lines.length > 0 && (
          <button type="button" className="secondary" onClick={copyText}>
            {copied ? 'Copied' : 'Copy order as text'}
          </button>
        )}
        {(draft || submitted) && (canManage || (draft && order.created_by === profile.id)) && (
          <button type="button" className="secondary" disabled={busy} onClick={() => setStatus('cancelled')}>
            Cancel order
          </button>
        )}
        {draft && (canManage || order.created_by === profile.id) && (
          <button type="button" className="link" onClick={deleteDraft}>
            Delete draft
          </button>
        )}
      </div>
    </div>
  )
}
