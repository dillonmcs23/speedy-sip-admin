import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { useOrg, type Store } from '../../lib/org'
import PageHead from '../../components/PageHead'
import {
  addWeeks,
  avgTicket,
  canEnter,
  change,
  dollars,
  goalFor,
  laborPct,
  lastFullWeek,
  loadRange,
  pct,
  sumRows,
  weekLabel,
  type Goal,
  type Spend,
  type Totals,
  type WeekRow,
} from './data'

type Line = {
  key: string
  label: string
  kind: 'store' | 'district' | 'total'
  store?: Store
  now: Totals
  prev: Totals
  salesGoal: number | null
  laborTarget: number | null
}

// The weekly scoreboard: every store the person can see, grouped by district,
// with this week against last week and against goal.
export default function Scoreboard() {
  const { profile } = useAuth()
  const org = useOrg()
  const [week, setWeek] = useState(lastFullWeek())
  const [data, setData] = useState<{ weeks: WeekRow[]; goals: Goal[]; spend: Spend[] } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    loadRange(addWeeks(week, -1), week).then((r) => {
      if (!live) return
      setData(r)
      setError(r.error)
    })
    return () => {
      live = false
    }
  }, [week])

  const lines = useMemo<Line[]>(() => {
    if (!data || !profile) return []
    const visible = org.stores.filter((s) => s.active !== false && visibleTo(profile, s))
    const rowFor = (s: string, w: string) => data.weeks.find((r) => r.store_id === s && r.week_start === w)
    const spendFor = (s: string, w: string) => data.spend.filter((r) => r.store_id === s && r.week_start === w).map((r) => r.spend)
    const pack = (stores: Store[]) => {
      const now = sumRows(stores.map((s) => rowFor(s.id, week)), stores.flatMap((s) => spendFor(s.id, week)))
      const prev = sumRows(stores.map((s) => rowFor(s.id, addWeeks(week, -1))), stores.flatMap((s) => spendFor(s.id, addWeeks(week, -1))))
      const goals = stores.map((s) => goalFor(data.goals, s.id, week))
      const salesGoals = goals.map((g) => g?.weekly_sales_goal).filter((v): v is number => v != null)
      return { now, prev, salesGoal: salesGoals.length === stores.length && stores.length ? salesGoals.reduce((a, b) => a + b, 0) : null, goals }
    }

    const out: Line[] = []
    const districts = org.districts.filter((d) => visible.some((s) => s.district_id === d.id))
    for (const d of districts) {
      const stores = visible.filter((s) => s.district_id === d.id)
      for (const s of stores) {
        const p = pack([s])
        out.push({ key: s.id, label: s.name, kind: 'store', store: s, now: p.now, prev: p.prev, salesGoal: p.salesGoal, laborTarget: p.goals[0]?.labor_pct_target ?? null })
      }
      if (stores.length > 1) {
        const p = pack(stores)
        out.push({ key: `d-${d.id}`, label: `${d.name} total`, kind: 'district', now: p.now, prev: p.prev, salesGoal: p.salesGoal, laborTarget: null })
      }
    }
    if (districts.length > 1) {
      const p = pack(visible)
      out.push({ key: 'all', label: 'All stores', kind: 'total', now: p.now, prev: p.prev, salesGoal: p.salesGoal, laborTarget: null })
    }
    return out
  }, [data, org.stores, org.districts, profile, week])

  if (!profile) return null
  const top = lines.find((l) => l.kind === 'total') ?? lines.find((l) => l.kind === 'district') ?? (lines.length === 1 ? lines[0] : undefined)
  const storeLines = lines.filter((l) => l.kind === 'store')
  const missing = storeLines.filter((l) => l.now.stores === 0)
  const enterable = org.stores.some((s) => canEnter(profile, s))
  const isThisWeekOrLater = week >= addWeeks(lastFullWeek(), 1)

  return (
    <section>
      <PageHead title="Store numbers" sub="Weekly sales, labor and repair spend. Weeks run Monday to Sunday.">
        <div className="num-week">
          <button type="button" className="secondary small" onClick={() => setWeek(addWeeks(week, -1))} aria-label="Previous week">
            ‹
          </button>
          <strong>{weekLabel(week)}</strong>
          <button type="button" className="secondary small" disabled={isThisWeekOrLater} onClick={() => setWeek(addWeeks(week, 1))} aria-label="Next week">
            ›
          </button>
        </div>
      </PageHead>

      {error && <p className="error">{error}</p>}

      {top && (
        <div className="num-kpis">
          <Kpi label="Net sales" value={dollars(top.now.sales)} delta={change(top.now.sales, top.prev.sales)} goal={top.salesGoal} sales={top.now.sales} />
          <Kpi label="Labor %" value={pct(laborPct(top.now))} sub={top.now.laborCost != null ? `${dollars(top.now.laborCost)} labor` : 'No labor entered'} />
          <Kpi label="Transactions" value={top.now.transactions?.toLocaleString('en-US') ?? '–'} sub={`Avg ticket ${avgTicket(top.now) != null ? `$${avgTicket(top.now)!.toFixed(2)}` : '–'}`} />
          <Kpi label="Repair spend" value={dollars(top.now.repair)} sub="Tech hours + receipts" />
        </div>
      )}

      {lines.length === 0 && data && <div className="card empty">No stores to show yet. An owner can add stores and districts on the Stores page.</div>}

      {lines.length > 0 && (
        <div className="card num-table-wrap">
          <table className="num-table">
            <thead>
              <tr>
                <th>Store</th>
                <th>Net sales</th>
                <th>vs last wk</th>
                <th>vs goal</th>
                <th>Trans.</th>
                <th>Avg ticket</th>
                <th>Labor $</th>
                <th>Labor %</th>
                <th>Repairs</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <ScoreRow key={l.key} line={l} />
              ))}
            </tbody>
          </table>
          <div className="num-legend">
            <span>
              <span className="num-flag">●</span> over labor target or under sales goal
            </span>
            <span>Goals are set by owners on the Goals tab.</span>
          </div>
        </div>
      )}

      {missing.length > 0 && data && (
        <div className="card">
          <h2>Not entered yet for this week</h2>
          <p className="muted">{missing.map((l) => l.label).join(', ')}</p>
          {enterable && (
            <Link to={`/numbers/enter?week=${week}`} className="button small">
              Enter numbers
            </Link>
          )}
        </div>
      )}
    </section>
  )
}

function visibleTo(profile: { role: string; district_id: string | null; store_id: string | null }, s: Store): boolean {
  // The database already limits rows; this keeps empty stores the person
  // can't see off the board.
  if (profile.role === 'owner') return true
  if (profile.role === 'dm') return profile.district_id === s.district_id
  return profile.store_id === s.id
}

function Kpi({ label, value, delta, goal, sales, sub }: { label: string; value: string; delta?: number | null; goal?: number | null; sales?: number; sub?: string }) {
  return (
    <div className="num-kpi">
      <span>{label}</span>
      <strong>{value}</strong>
      <small>
        {delta != null && <Delta value={delta} />}
        {goal != null && sales != null && (
          <>
            {delta != null && ' · '}
            {Math.round((sales / goal) * 100)}% of goal
          </>
        )}
        {sub}
        {delta == null && goal == null && !sub && 'No prior week'}
      </small>
    </div>
  )
}

function Delta({ value }: { value: number }) {
  const cls = value >= 0 ? 'num-up' : 'num-down'
  return (
    <span className={cls}>
      {value >= 0 ? '▲' : '▼'} {Math.abs(value).toFixed(1)}% vs last week
    </span>
  )
}

function ScoreRow({ line }: { line: Line }) {
  const { now, prev } = line
  const empty = now.stores === 0
  const lp = laborPct(now)
  const vsLast = change(empty ? null : now.sales, prev.stores ? prev.sales : null)
  const vsGoal = line.salesGoal && !empty ? (now.sales / line.salesGoal) * 100 : null
  const laborFlag = lp != null && line.laborTarget != null && lp > line.laborTarget
  const goalFlag = vsGoal != null && vsGoal < 100
  const cls = line.kind === 'district' ? 'num-district' : line.kind === 'total' ? 'num-total' : empty ? 'num-missing' : ''
  const at = avgTicket(now)
  return (
    <tr className={cls}>
      <td>{line.store ? <Link to={`/numbers/store/${line.store.id}`}>{line.label}</Link> : line.label}</td>
      <td>{empty ? 'not entered' : dollars(now.sales)}</td>
      <td>{vsLast == null ? '–' : <span className={vsLast >= 0 ? 'num-up' : 'num-down'}>{(vsLast >= 0 ? '+' : '') + vsLast.toFixed(1)}%</span>}</td>
      <td>{vsGoal == null ? '–' : <span className={goalFlag && line.kind === 'store' ? 'num-flag' : ''}>{Math.round(vsGoal)}%</span>}</td>
      <td>{empty ? '–' : (now.transactions?.toLocaleString('en-US') ?? '–')}</td>
      <td>{at == null ? '–' : `$${at.toFixed(2)}`}</td>
      <td>{empty ? '–' : dollars(now.laborCost)}</td>
      <td>
        <span className={laborFlag ? 'num-flag' : ''}>{pct(lp)}</span>
        {line.laborTarget != null && line.kind === 'store' && <span className="muted small"> / {pct(line.laborTarget, 0)}</span>}
      </td>
      <td>{now.repair ? dollars(now.repair) : '–'}</td>
    </tr>
  )
}
