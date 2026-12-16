import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { useOrg } from '../../lib/org'
import PageHead from '../../components/PageHead'
import { casesNeeded, day, isInvManager, isInvOrderer, qty, startOrders, useGroups, useItems, useStoreStock } from './data'

type Props = { store: string; storeName: string }

// What the store has, what it should have, and what to order.
export default function Overview({ store, storeName }: Props) {
  const { profile } = useAuth()
  const org = useOrg()
  const navigate = useNavigate()
  const { items } = useItems()
  const stock = useStoreStock(store)
  const [shortOnly, setShortOnly] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const groups = useGroups(items)

  if (!profile) return null
  const short = (items ?? [])
    .map((item) => ({ item, cases: casesNeeded(item, stock.pars[item.id], stock.onHand[item.id]) ?? 0 }))
    .filter((l) => l.cases > 0)
  const noPars = Object.keys(stock.pars).length === 0

  async function order() {
    setBusy(true)
    setError(null)
    try {
      const ids = await startOrders(store, short, profile!.id, stock.count?.id ?? null)
      navigate(ids.length === 1 ? `/inventory/orders/${ids[0]}` : '/inventory/orders')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the order.')
      setBusy(false)
    }
  }

  return (
    <>
      <PageHead
        title={`${storeName} stock`}
        sub={
          stock.count
            ? `Last counted ${day(stock.count.created_at)} by ${org.personName(stock.count.counted_by) || 'someone'}.`
            : 'Not counted yet.'
        }
      >
        <Link to="/inventory/count" className="button">
          Count now
        </Link>
        {isInvOrderer(profile.role) && short.length > 0 && (
          <button type="button" className="secondary" onClick={order} disabled={busy}>
            {busy ? 'Starting…' : `Order what's short (${short.length})`}
          </button>
        )}
      </PageHead>
      {error && <p className="error">{error}</p>}
      {noPars && stock.loaded && (
        <div className="card">
          No par levels for this store yet, so the app can't suggest orders.{' '}
          {isInvManager(profile.role) ? <Link to="/inventory/pars">Set par levels</Link> : 'Ask your GM to set them.'}
        </div>
      )}
      <div className="toolbar">
        <label className="choice">
          <input type="checkbox" checked={shortOnly} onChange={(e) => setShortOnly(e.target.checked)} /> Only show what's short
        </label>
      </div>
      {items === null || !stock.loaded ? (
        <p className="muted">Loading…</p>
      ) : (
        <div className="card table-wrap">
          <table className="inv-table">
            <thead>
              <tr>
                <th>Item</th>
                <th className="num">On hand</th>
                <th className="num">Par</th>
                <th className="num">To order</th>
              </tr>
            </thead>
            {groups.map(([category, list]) => {
              const rows = list.filter((i) => !shortOnly || (casesNeeded(i, stock.pars[i.id], stock.onHand[i.id]) ?? 0) > 0)
              if (!rows.length) return null
              return (
                <tbody key={category}>
                  <tr>
                    <td colSpan={4}>
                      <strong className="inv-group">{category}</strong>
                    </td>
                  </tr>
                  {rows.map((i) => {
                    const need = casesNeeded(i, stock.pars[i.id], stock.onHand[i.id])
                    return (
                      <tr key={i.id} className={need ? 'short' : ''}>
                        <td>{i.name}</td>
                        <td className="num">{i.id in stock.onHand ? `${qty(stock.onHand[i.id])} ${i.count_unit}` : '–'}</td>
                        <td className="num">{i.id in stock.pars ? qty(stock.pars[i.id]) : '–'}</td>
                        <td className="num">{need ? `${need} ${need === 1 ? 'case' : 'cases'}` : need === 0 ? 'OK' : '–'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              )
            })}
          </table>
        </div>
      )}
    </>
  )
}
