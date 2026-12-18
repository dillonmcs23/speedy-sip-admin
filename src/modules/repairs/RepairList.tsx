import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useOrg } from '../../lib/org'
import { itemLabel, STATUS } from '../../lib/equipment'
import PageHead from '../../components/PageHead'
import { ago, REPAIR_COLUMNS, type Repair } from './data'

const URGENT_FIRST = { down: 0, week: 1, whenever: 2 }

export default function RepairList() {
  const org = useOrg()
  const [rows, setRows] = useState<Repair[] | null>(null)
  const [tab, setTab] = useState<'open' | 'fixed'>('open')
  const [store, setStore] = useState('')

  useEffect(() => {
    let q = supabase.from('repairs').select(REPAIR_COLUMNS).order('created_at', { ascending: false }).limit(300)
    q = tab === 'open' ? q.neq('status', 'fixed') : q.eq('status', 'fixed')
    q.then(({ data }) => setRows((data ?? []) as Repair[]))
  }, [tab])

  const shown = useMemo(() => {
    const list = (rows ?? []).filter((r) => !store || r.store_id === store)
    if (tab === 'open') list.sort((a, b) => URGENT_FIRST[a.urgency] - URGENT_FIRST[b.urgency])
    return list
  }, [rows, store, tab])

  const storesWithRows = org.stores.filter((s) => rows?.some((r) => r.store_id === s.id))

  return (
    <section>
      <PageHead title="Repairs" sub="Report it, and the tech for your store gets it.">
        <Link to="/repairs/new" className="button">
          Report something
        </Link>
      </PageHead>
      <div className="toolbar">
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'open'} onClick={() => setTab('open')}>
            Open
          </button>
          <button type="button" role="tab" aria-selected={tab === 'fixed'} onClick={() => setTab('fixed')}>
            Fixed
          </button>
        </div>
        {storesWithRows.length > 1 && (
          <select value={store} onChange={(e) => setStore(e.target.value)} aria-label="Store">
            <option value="">All stores</option>
            {storesWithRows.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
      </div>
      {rows === null ? (
        <p className="muted">Loading…</p>
      ) : shown.length === 0 ? (
        <div className="card empty">{tab === 'open' ? 'Nothing broken right now.' : 'No fixed repairs yet.'}</div>
      ) : (
        <ul className="list">
          {shown.map((r) => (
            <li key={r.id}>
              <Link to={`/repairs/${r.id}`} className={`row urg-${r.urgency}`}>
                <span className="row-main">
                  <strong>
                    {r.is_test && <span className="pill">Test</span>} {itemLabel(r.item, r.other_item)}
                  </strong>
                  <span className="muted">
                    {org.storeName(r.store_id)} · {ago(r.created_at)}
                    {r.tech_id && ` · ${org.personName(r.tech_id)}`}
                  </span>
                </span>
                <span className={`pill st-${r.status}`}>{r.urgency === 'down' && r.status !== 'fixed' ? 'Down' : STATUS[r.status]}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
