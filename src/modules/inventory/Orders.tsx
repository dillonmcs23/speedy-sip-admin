import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { useOrg } from '../../lib/org'
import type { Store } from '../../lib/org'
import PageHead from '../../components/PageHead'
import { day, isInvOrderer, money, ORDER_COLUMNS, ORDER_STATUS, type Order, type OrderLine } from './data'

type Props = { store: string; storeName: string; stores: Store[] }

export default function Orders({ store, storeName, stores }: Props) {
  const { profile } = useAuth()
  const org = useOrg()
  const navigate = useNavigate()
  const [tab, setTab] = useState<'open' | 'done'>('open')
  const [allStores, setAllStores] = useState(false)
  const [rows, setRows] = useState<(Order & { lines: OrderLine[] })[] | null>(null)

  useEffect(() => {
    setRows(null)
    let q = supabase
      .from('inventory_orders')
      .select(`${ORDER_COLUMNS}, lines:inventory_order_lines(order_id, item_id, cases, case_cost, received_cases)`)
      .order('created_at', { ascending: false })
      .limit(200)
    q = tab === 'open' ? q.in('status', ['draft', 'submitted']) : q.in('status', ['received', 'cancelled'])
    if (!allStores) q = q.eq('store_id', store)
    q.then(({ data }) => setRows((data ?? []) as (Order & { lines: OrderLine[] })[]))
  }, [tab, store, allStores])

  async function newOrder() {
    const { data, error } = await supabase
      .from('inventory_orders')
      .insert({ store_id: store, created_by: profile!.id })
      .select('id')
      .single()
    if (!error) navigate(`/inventory/orders/${data.id}`)
  }

  if (!profile) return null
  return (
    <>
      <PageHead title="Orders" sub={allStores ? 'All your stores' : storeName}>
        {isInvOrderer(profile.role) && (
          <button type="button" onClick={newOrder}>
            New order
          </button>
        )}
      </PageHead>
      <div className="toolbar">
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'open'} onClick={() => setTab('open')}>
            Open
          </button>
          <button type="button" role="tab" aria-selected={tab === 'done'} onClick={() => setTab('done')}>
            Done
          </button>
        </div>
        {stores.length > 1 && (
          <label className="choice">
            <input type="checkbox" checked={allStores} onChange={(e) => setAllStores(e.target.checked)} /> All stores
          </label>
        )}
      </div>
      {rows === null ? (
        <p className="muted">Loading…</p>
      ) : rows.length === 0 ? (
        <div className="card empty">{tab === 'open' ? 'No open orders.' : 'No finished orders yet.'}</div>
      ) : (
        <ul className="list card">
          {rows.map((o) => {
            const total = o.lines.reduce((sum, l) => sum + Number(l.cases) * Number(l.case_cost ?? 0), 0)
            return (
              <li key={o.id}>
                <Link to={`/inventory/orders/${o.id}`} className="row">
                  <span className="row-main">
                    <strong>
                      {allStores && `${org.storeName(o.store_id)} · `}
                      {o.vendor || 'Order'}
                    </strong>
                    <span className="muted">
                      {day(o.created_at)} · {o.lines.length} {o.lines.length === 1 ? 'item' : 'items'}
                      {total > 0 && ` · ${money(total)}`} · {org.personName(o.created_by)}
                    </span>
                  </span>
                  <span className={`pill inv-${o.status}`}>{ORDER_STATUS[o.status]}</span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
