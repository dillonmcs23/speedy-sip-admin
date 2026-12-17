import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { useOrg } from '../../lib/org'
import { supabase } from '../../lib/supabase'
import { itemLabel, STATUS } from '../../lib/equipment'
import PageHead from '../../components/PageHead'
import { addWeeks, avgTicket, canEnter, dollars, goalFor, laborPct, lastFullWeek, loadRange, pct, sumRows, weekLabel, type Goal, type Spend, type WeekRow } from './data'

const WEEKS = 13

type OpenRepair = { id: string; item: string; other_item: string | null; status: string; urgency: string; created_at: string }

// One store: the last 13 weeks of sales, labor % and repair spend, plus its open repairs.
export default function StoreDetail() {
  const { id = '' } = useParams()
  const { profile } = useAuth()
  const org = useOrg()
  const store = org.stores.find((s) => s.id === id)
  const last = lastFullWeek()
  const first = addWeeks(last, -(WEEKS - 1))
  const [data, setData] = useState<{ weeks: WeekRow[]; goals: Goal[]; spend: Spend[] } | null>(null)
  const [repairs, setRepairs] = useState<OpenRepair[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    loadRange(first, last).then((r) => {
      if (!live) return
      setData({ ...r, weeks: r.weeks.filter((w) => w.store_id === id), spend: r.spend.filter((s) => s.store_id === id) })
      setError(r.error)
    })
    supabase
      .from('repairs')
      .select('id, item, other_item, status, urgency, created_at')
      .eq('store_id', id)
      .neq('status', 'fixed')
      .order('created_at', { ascending: false })
      .then(({ data: rows }) => live && setRepairs((rows ?? []) as OpenRepair[]))
    return () => {
      live = false
    }
  }, [id, first, last])

  const weeks = useMemo(() => {
    const out = []
    for (let w = last; w >= first; w = addWeeks(w, -1)) {
      const row = data?.weeks.find((r) => r.week_start === w)
      const spend = data?.spend.filter((s) => s.week_start === w).map((s) => s.spend) ?? []
      const t = sumRows([row], spend)
      out.push({ week: w, row, t, goal: data ? goalFor(data.goals, id, w) : undefined })
    }
    return out
  }, [data, first, last, id])

  if (!profile) return null
  const entered = weeks.filter((w) => w.row)
  const maxSales = Math.max(1, ...weeks.map((w) => w.t.sales), ...weeks.map((w) => w.goal?.weekly_sales_goal ?? 0))
  const total = sumRows(entered.map((w) => w.row), weeks.map((w) => w.t.repair))
  const goal = goalFor(data?.goals ?? [], id, last)

  return (
    <section>
      <PageHead title={store?.name ?? 'Store'} sub={`Last ${WEEKS} weeks, ${weekLabel(first)} to ${weekLabel(last)}`}>
        <Link to="/numbers" className="button secondary small">
          Back to scoreboard
        </Link>
        {store && canEnter(profile, store) && (
          <Link to={`/numbers/enter?store=${id}`} className="button small">
            Enter numbers
          </Link>
        )}
      </PageHead>
      {error && <p className="error">{error}</p>}

      <div className="num-kpis">
        <div className="num-kpi">
          <span>Sales, {WEEKS} weeks</span>
          <strong>{dollars(total.sales)}</strong>
          <small>{entered.length ? `${dollars(total.sales / entered.length)} a week on average` : 'Nothing entered yet'}</small>
        </div>
        <div className="num-kpi">
          <span>Labor %</span>
          <strong>{pct(laborPct(total))}</strong>
          <small>{goal?.labor_pct_target != null ? `Target ${pct(goal.labor_pct_target, 0)}` : 'No target set'}</small>
        </div>
        <div className="num-kpi">
          <span>Avg ticket</span>
          <strong>{avgTicket(total) != null ? `$${avgTicket(total)!.toFixed(2)}` : '–'}</strong>
          <small>{total.transactions != null ? `${total.transactions.toLocaleString('en-US')} transactions` : 'No transactions entered'}</small>
        </div>
        <div className="num-kpi">
          <span>Repair spend</span>
          <strong>{dollars(total.repair)}</strong>
          <small>{repairs.length} open repair{repairs.length === 1 ? '' : 's'}</small>
        </div>
      </div>

      <div className="card">
        <h2>Weekly sales</h2>
        <p className="muted small">Bars turn orange when the week missed its sales goal.</p>
        <div className="num-trend">
          {weeks.map((w) => {
            const g = w.goal?.weekly_sales_goal
            const missed = g != null && w.row && w.t.sales < g
            return (
              <div key={w.week} className="num-trend-row">
                <span className="muted">{weekLabel(w.week)}</span>
                <span className="bar">
                  <span className={missed ? 'over' : ''} style={{ width: `${(w.t.sales / maxSales) * 100}%` }} />
                </span>
                <span>{w.row ? dollars(w.t.sales) : 'not entered'}</span>
              </div>
            )
          })}
        </div>
      </div>

      <div className="card num-table-wrap">
        <h2>Week by week</h2>
        <table className="num-table">
          <thead>
            <tr>
              <th>Week</th>
              <th>Net sales</th>
              <th>Goal</th>
              <th>Trans.</th>
              <th>Avg ticket</th>
              <th>Labor hrs</th>
              <th>Labor $</th>
              <th>Labor %</th>
              <th>Repairs</th>
            </tr>
          </thead>
          <tbody>
            {weeks.map(({ week, row, t, goal: g }) => {
              const lp = laborPct(t)
              const at = avgTicket(t)
              const over = lp != null && g?.labor_pct_target != null && lp > g.labor_pct_target
              return (
                <tr key={week} className={row ? '' : 'num-missing'}>
                  <td>{weekLabel(week)}</td>
                  <td>{row ? dollars(t.sales) : 'not entered'}</td>
                  <td>{dollars(g?.weekly_sales_goal)}</td>
                  <td>{row?.transactions?.toLocaleString('en-US') ?? '–'}</td>
                  <td>{at == null ? '–' : `$${at.toFixed(2)}`}</td>
                  <td>{row?.labor_hours ?? '–'}</td>
                  <td>{dollars(row?.labor_cost)}</td>
                  <td className={over ? 'num-flag' : ''}>{pct(lp)}</td>
                  <td>{t.repair ? dollars(t.repair) : '–'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="card">
        <div className="card-head">
          <h2>Open repairs</h2>
          <Link to="/repairs" className="small">
            All repairs
          </Link>
        </div>
        {repairs.length === 0 && <p className="muted">Nothing open at this store.</p>}
        <ul className="history">
          {repairs.map((r) => (
            <li key={r.id}>
              <Link to={`/repairs/${r.id}`}>{itemLabel(r.item, r.other_item)}</Link>
              <span className="muted">
                {STATUS[r.status] ?? r.status} · reported {new Date(r.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
