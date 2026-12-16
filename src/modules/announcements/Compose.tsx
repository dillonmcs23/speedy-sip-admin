import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { useOrg } from '../../lib/org'
import { ROLE_LABELS, type AppRole } from '../../lib/roles'
import PageHead from '../../components/PageHead'
import { ANNOUNCEMENT_COLUMNS, canPost, postScope, PRIORITY, TARGET_ROLES, toLocalInput, type Announcement, type Priority } from './data'

type Reach = 'everyone' | 'districts' | 'stores'

export default function Compose() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const org = useOrg()
  const [loaded, setLoaded] = useState(!id)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [priority, setPriority] = useState<Priority>('normal')
  const [pinned, setPinned] = useState(false)
  const [requiresAck, setRequiresAck] = useState(false)
  const [reach, setReach] = useState<Reach | null>(null)
  const [districts, setDistricts] = useState<string[]>([])
  const [stores, setStores] = useState<string[]>([])
  const [roles, setRoles] = useState<AppRole[]>([])
  const [publishAt, setPublishAt] = useState('')
  const [expiresAt, setExpiresAt] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!id) return
    supabase
      .from('announcements')
      .select(ANNOUNCEMENT_COLUMNS)
      .eq('id', id)
      .maybeSingle()
      .then(({ data }) => {
        const a = data as Announcement | null
        if (a) {
          setTitle(a.title)
          setBody(a.body)
          setPriority(a.priority)
          setPinned(a.pinned)
          setRequiresAck(a.requires_ack)
          setDistricts(a.target_districts)
          setStores(a.target_stores)
          setRoles(a.target_roles)
          setReach(a.target_districts.length ? 'districts' : a.target_stores.length ? 'stores' : 'everyone')
          setPublishAt(toLocalInput(a.publish_at))
          setExpiresAt(toLocalInput(a.expires_at))
        }
        setLoaded(true)
      })
  }, [id])

  if (!profile || !org.loaded || !loaded) return <p className="muted">Loading…</p>
  if (!canPost(profile.role)) return <div className="card empty">Only owners, DMs and GMs can post announcements.</div>

  const scope = postScope(profile, org.districts, org.stores)
  const reachOptions: Reach[] = [
    ...(scope.everyone ? (['everyone'] as Reach[]) : []),
    ...(scope.districts.length ? (['districts'] as Reach[]) : []),
    ...(scope.stores.length > 1 || !scope.districts.length ? (['stores'] as Reach[]) : []),
  ]
  const picked: Reach = reach && reachOptions.includes(reach) ? reach : reachOptions[0]
  // With only one choice (a DM's area, a GM's store) it is picked for them.
  const pickedDistricts = scope.districts.length === 1 ? [scope.districts[0].id] : districts
  const pickedStores = scope.stores.length === 1 ? [scope.stores[0].id] : stores

  function toggle<T>(list: T[], value: T, set: (next: T[]) => void) {
    set(list.includes(value) ? list.filter((v) => v !== value) : [...list, value])
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    const target_districts = picked === 'districts' ? pickedDistricts : []
    const target_stores = picked === 'stores' ? pickedStores : []
    if (picked !== 'everyone' && target_districts.length + target_stores.length === 0) {
      setError(picked === 'districts' ? 'Pick at least one area.' : 'Pick at least one store.')
      return
    }
    const start = publishAt ? new Date(publishAt) : null
    const end = expiresAt ? new Date(expiresAt) : null
    if (end && end <= (start ?? new Date())) {
      setError('The end time has to be after it starts.')
      return
    }
    const row = {
      title: title.trim(),
      body: body.trim(),
      priority,
      pinned,
      requires_ack: requiresAck,
      target_districts,
      target_stores,
      target_roles: roles,
      expires_at: end ? end.toISOString() : null,
      ...(start || !id ? { publish_at: (start ?? new Date()).toISOString() } : {}),
    }
    setSaving(true)
    const res = id
      ? await supabase.from('announcements').update(row).eq('id', id).select('id').single()
      : await supabase.from('announcements').insert(row).select('id').single()
    setSaving(false)
    if (res.error) setError(res.error.message)
    else navigate(`/announcements/${res.data.id}`)
  }

  const reachLabel: Record<Reach, string> = {
    everyone: 'Everyone, all stores',
    districts: scope.districts.length === 1 ? `Whole ${scope.districts[0].name} area` : 'Areas',
    stores: scope.stores.length === 1 ? scope.stores[0].name : 'Pick stores',
  }

  return (
    <section className="narrow">
      <p>
        <Link to={id ? `/announcements/${id}` : '/announcements'} className="link">
          ← Back
        </Link>
      </p>
      <PageHead title={id ? 'Edit announcement' : 'New announcement'} />
      <form className="card form" onSubmit={submit}>
        <label>
          Title
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} required placeholder="New fall menu starts Monday" />
        </label>
        <label>
          Message
          <textarea rows={6} value={body} onChange={(e) => setBody(e.target.value)} placeholder="What everyone needs to know" />
        </label>

        <fieldset>
          <legend>Who should see it</legend>
          {reachOptions.map((r) => (
            <label key={r} className="choice">
              <input type="radio" name="reach" checked={picked === r} onChange={() => setReach(r)} />
              {reachLabel[r]}
            </label>
          ))}
          {picked === 'districts' && scope.districts.length > 1 && (
            <div className="ann-choices">
              {scope.districts.map((d) => (
                <label key={d.id} className="choice">
                  <input type="checkbox" checked={districts.includes(d.id)} onChange={() => toggle(districts, d.id, setDistricts)} />
                  {d.name}
                </label>
              ))}
            </div>
          )}
          {picked === 'stores' && scope.stores.length > 1 && (
            <div className="ann-choices">
              {scope.stores.map((s) => (
                <label key={s.id} className="choice">
                  <input type="checkbox" checked={stores.includes(s.id)} onChange={() => toggle(stores, s.id, setStores)} />
                  {s.name}
                </label>
              ))}
            </div>
          )}
        </fieldset>

        <fieldset>
          <legend>Which roles</legend>
          <label className="choice">
            <input type="checkbox" checked={roles.length === 0} onChange={() => setRoles([])} />
            All roles
          </label>
          <div className="ann-choices">
            {TARGET_ROLES.map((r) => (
              <label key={r} className="choice">
                <input type="checkbox" checked={roles.includes(r)} onChange={() => toggle(roles, r, setRoles)} />
                {ROLE_LABELS[r]}s only
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend>How important</legend>
          <div className="ann-choices">
            {(Object.keys(PRIORITY) as Priority[]).map((p) => (
              <label key={p} className="choice">
                <input type="radio" name="priority" checked={priority === p} onChange={() => setPriority(p)} />
                {PRIORITY[p]}
              </label>
            ))}
          </div>
          <label className="choice">
            <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
            Pin to the top
          </label>
          <label className="choice">
            <input type="checkbox" checked={requiresAck} onChange={(e) => setRequiresAck(e.target.checked)} />
            Ask everyone to tap "I've read this"
          </label>
        </fieldset>

        <div className="ann-two">
          <label>
            Start showing <span className="muted small">(blank = now)</span>
            <input type="datetime-local" value={publishAt} onChange={(e) => setPublishAt(e.target.value)} />
          </label>
          <label>
            Stop showing <span className="muted small">(optional)</span>
            <input type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
          </label>
        </div>

        {error && <p className="error">{error}</p>}
        <button type="submit" disabled={saving || !title.trim()}>
          {saving ? 'Saving…' : id ? 'Save changes' : 'Post announcement'}
        </button>
      </form>
    </section>
  )
}

