import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { useOrg } from '../lib/org'
import { GRANTABLE_AREAS, ROLE_LABELS, ROLE_AREAS, type AppRole } from '../lib/roles'
import { labelFor } from '../lib/paths'
import PageHead from '../components/PageHead'
import type { Profile } from '../auth/AuthProvider'

type Org = ReturnType<typeof useOrg>
type Row = Profile & { last_seen_at: string | null }
const ROLES = Object.keys(ROLE_LABELS) as AppRole[]

// Owners add people with an email and a 6-digit PIN, and set role, store and access.
export default function Team() {
  const org = useOrg()
  const [rows, setRows] = useState<Row[]>([])
  const [adding, setAdding] = useState(false)
  const [open, setOpen] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('profiles')
      .select('id, email, full_name, role, active, areas, job_title, phone, district_id, store_id, is_paid, hourly_rate, last_seen_at')
      .order('role')
      .order('full_name')
    setRows((data ?? []) as Row[])
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const scope = (r: Row) =>
    r.role === 'owner' ? 'All stores' : r.role === 'dm' || r.role === 'tech' ? org.districts.find((d) => d.id === r.district_id)?.name ?? '' : org.storeName(r.store_id)

  return (
    <section>
      <PageHead title="Team" sub="People, roles and which stores they see.">
        <button type="button" onClick={() => setAdding(!adding)}>
          {adding ? 'Close' : 'Add a person'}
        </button>
      </PageHead>
      {adding && (
        <AddPerson
          org={org}
          onDone={() => {
            setAdding(false)
            load()
          }}
        />
      )}
      <ul className="list card">
        {rows.map((r) => (
          <li key={r.id}>
            <button type="button" className="row plain" onClick={() => setOpen(open === r.id ? null : r.id)}>
              <span className="row-main">
                <strong>
                  {r.full_name || r.email}
                  {!r.active && ' (off)'}
                </strong>
                <span className="muted">
                  {ROLE_LABELS[r.role]} · {scope(r)}
                  {r.is_paid && ' · paid for repairs'}
                  {r.last_seen_at ? '' : ' · never signed in'}
                </span>
              </span>
            </button>
            {open === r.id && <EditPerson org={org} person={r} onSaved={load} />}
          </li>
        ))}
      </ul>
    </section>
  )
}

function AddPerson({ org, onDone }: { org: Org; onDone: () => void }) {
  const [f, setF] = useState({ full_name: '', email: '', role: 'team_member' as AppRole, store_id: '', district_id: '', pin: '' })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { data, error } = await supabase.functions.invoke('team-admin', { body: { action: 'add', ...f } })
    setBusy(false)
    if (error || data?.error) {
      const body = error && 'context' in error ? await (error.context as Response).json().catch(() => null) : null
      return setError(data?.error ?? body?.error ?? error?.message ?? 'Could not add them.')
    }
    onDone()
  }

  return (
    <form className="card form" onSubmit={submit}>
      <h2>Add a person</h2>
      <label>
        Name
        <input required value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} />
      </label>
      <label>
        Email
        <input type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
      </label>
      <ScopeFields org={org} value={f} onChange={(v) => setF({ ...f, role: v.role ?? f.role, store_id: v.store_id ?? (v.store_id === null ? '' : f.store_id), district_id: v.district_id ?? (v.district_id === null ? '' : f.district_id) })} />
      <label>
        6-digit PIN to sign in with (give it to them)
        <input inputMode="numeric" pattern="[0-9]{6}" required value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value })} />
      </label>
      {error && <p className="error">{error}</p>}
      <button type="submit" disabled={busy}>
        {busy ? 'Adding…' : 'Add'}
      </button>
    </form>
  )
}

function ScopeFields({ org, value, onChange }: {
  org: Org
  value: { role: AppRole; store_id: string | null; district_id: string | null }; onChange: (v: Partial<Row>) => void }) {
  return (
    <>
      <label>
        Role
        <select value={value.role} onChange={(e) => onChange({ role: e.target.value as AppRole })}>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>
      </label>
      {(value.role === 'dm' || value.role === 'tech') && (
        <label>
          District{value.role === 'tech' && ' (optional; techs also get districts routed to them on Stores)'}
          <select value={value.district_id ?? ''} onChange={(e) => onChange({ district_id: e.target.value || null })}>
            <option value="">None</option>
            {org.districts.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {['gm', 'shift_lead', 'team_member'].includes(value.role) && (
        <label>
          Store
          <select value={value.store_id ?? ''} onChange={(e) => onChange({ store_id: e.target.value || null })}>
            <option value="">Pick a store</option>
            {org.stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  )
}

function EditPerson({ org, person, onSaved }: { org: Org; person: Row; onSaved: () => void }) {
  const [p, setP] = useState(person)
  const [pin, setPin] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const areas = p.areas ?? ROLE_AREAS[p.role]

  async function save() {
    setMsg(null)
    const { error } = await supabase
      .from('profiles')
      .update({
        full_name: p.full_name,
        role: p.role,
        store_id: p.store_id,
        district_id: p.district_id,
        active: p.active,
        is_paid: p.is_paid,
        hourly_rate: p.hourly_rate,
        areas: p.areas,
        phone: p.phone,
      })
      .eq('id', p.id)
    setMsg(error ? error.message : 'Saved.')
    onSaved()
  }

  async function setNewPin() {
    const { data, error } = await supabase.functions.invoke('team-admin', { body: { action: 'set_pin', id: p.id, pin } })
    setMsg(error || data?.error ? data?.error ?? 'Could not set the PIN.' : 'PIN changed.')
    setPin('')
  }

  return (
    <div className="form edit-person">
      <label>
        Name
        <input value={p.full_name ?? ''} onChange={(e) => setP({ ...p, full_name: e.target.value })} />
      </label>
      <ScopeFields org={org} value={p} onChange={(v) => setP({ ...p, ...v })} />
      {p.role !== 'owner' && (
        <fieldset>
          <legend>Can use</legend>
          {GRANTABLE_AREAS.map((a) => (
            <label key={a} className="choice">
              <input
                type="checkbox"
                checked={areas.includes(a)}
                onChange={(e) => setP({ ...p, areas: e.target.checked ? [...areas, a] : areas.filter((x) => x !== a) })}
              />
              {labelFor(a)}
            </label>
          ))}
          {p.areas && (
            <button type="button" className="link" onClick={() => setP({ ...p, areas: null })}>
              Use the defaults for {ROLE_LABELS[p.role]}
            </button>
          )}
        </fieldset>
      )}
      <label className="choice">
        <input type="checkbox" checked={p.is_paid} onChange={(e) => setP({ ...p, is_paid: e.target.checked })} />
        Paid for repairs (shows on Repair pay)
      </label>
      {p.is_paid && (
        <label>
          Hourly rate $
          <input type="number" min="0" step="0.5" value={p.hourly_rate ?? ''} onChange={(e) => setP({ ...p, hourly_rate: e.target.value ? Number(e.target.value) : null })} />
        </label>
      )}
      <label className="choice">
        <input type="checkbox" checked={p.active} onChange={(e) => setP({ ...p, active: e.target.checked })} />
        Account on
      </label>
      <button type="button" onClick={save}>
        Save
      </button>
      <label>
        New PIN
        <input inputMode="numeric" pattern="[0-9]{6}" value={pin} onChange={(e) => setPin(e.target.value)} />
        <button type="button" className="secondary" disabled={!/^\d{6}$/.test(pin)} onClick={setNewPin}>
          Set PIN
        </button>
      </label>
      {msg && <p className="notice">{msg}</p>}
    </div>
  )
}
