import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { useOrg } from '../../lib/org'
import { ROLE_LABELS } from '../../lib/roles'
import PageHead from '../../components/PageHead'
import { ANNOUNCEMENT_COLUMNS, audienceLabel, canPost, PRIORITY, when, type Announcement, type Receipt } from './data'

export default function Detail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const org = useOrg()
  const [post, setPost] = useState<Announcement | null | undefined>(undefined)
  const [mine, setMine] = useState<{ read_at: string; acknowledged_at: string | null } | null>(null)
  const [receipts, setReceipts] = useState<Receipt[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('announcements').select(ANNOUNCEMENT_COLUMNS).eq('id', id!).maybeSingle()
    setPost((data as Announcement) ?? null)
    if (!data) return
    const live = new Date(data.publish_at).getTime() <= Date.now() && (!data.expires_at || new Date(data.expires_at).getTime() > Date.now())
    // Opening a live post marks it read. Fails quietly for posts that aren't aimed at you.
    if (live) await supabase.rpc('mark_announcement_read', { aid: id, ack: false })
    const [r, rc] = await Promise.all([
      supabase.from('announcement_reads').select('read_at, acknowledged_at').eq('announcement_id', id!).maybeSingle(),
      supabase.rpc('announcement_receipts', { aid: id }),
    ])
    setMine(r.data)
    setReceipts((rc.data ?? []) as Receipt[])
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  if (post === undefined || !profile) return <p className="muted">Loading…</p>
  if (post === null) return <div className="card empty">That announcement isn't there, or it isn't meant for you.</div>

  const districtName = (d: string) => org.districts.find((x) => x.id === d)?.name ?? d
  const canEdit = canPost(profile.role) && (post.author_id === profile.id || profile.role === 'owner')
  const showReceipts = receipts !== null && (receipts.length > 0 || post.author_id === profile.id)

  async function acknowledge() {
    setError(null)
    const { error } = await supabase.rpc('mark_announcement_read', { aid: id, ack: true })
    if (error) setError(error.message)
    await load()
  }

  async function remove() {
    if (!window.confirm('Delete this announcement for everyone?')) return
    const { error } = await supabase.from('announcements').delete().eq('id', post!.id)
    if (error) setError(error.message)
    else navigate('/announcements')
  }

  const done = receipts?.filter((r) => (post.requires_ack ? r.acknowledged_at : r.read_at)) ?? []
  const waiting = receipts?.filter((r) => !(post.requires_ack ? r.acknowledged_at : r.read_at)) ?? []
  const pct = receipts?.length ? Math.round((done.length / receipts.length) * 100) : 0

  return (
    <section className="narrow">
      <p>
        <Link to="/announcements" className="link">
          ← All announcements
        </Link>
      </p>
      <PageHead title={post.title} sub={`${org.personName(post.author_id) || 'Speedy Sip'} · ${when(post.publish_at)}`}>
        {canEdit && (
          <>
            <Link to={`/announcements/${post.id}/edit`} className="button secondary small">
              Edit
            </Link>
            <button type="button" className="secondary small" onClick={remove}>
              Delete
            </button>
          </>
        )}
      </PageHead>

      <div className="card">
        <div className="ann-meta">
          {post.priority !== 'normal' && <span className={`pill pr-${post.priority}`}>{PRIORITY[post.priority]}</span>}
          {post.pinned && <span className="pill">Pinned</span>}
          <span className="muted small">To: {audienceLabel(post, districtName, org.storeName)}</span>
        </div>
        {post.body && <p className="ann-body">{post.body}</p>}
        {post.expires_at && <p className="muted small">Shows until {new Date(post.expires_at).toLocaleString()}</p>}
        {post.requires_ack && mine && (
          <div className="ann-ack">
            {mine.acknowledged_at ? (
              <span className="pill ok">You confirmed {when(mine.acknowledged_at)}</span>
            ) : (
              <button type="button" onClick={acknowledge}>
                I've read this
              </button>
            )}
          </div>
        )}
        {error && <p className="error">{error}</p>}
      </div>

      {showReceipts && (
        <div className="card">
          <div className="card-head">
            <h2>{post.requires_ack ? 'Confirmed' : 'Read'}</h2>
            <strong>
              {done.length} of {receipts!.length}
            </strong>
          </div>
          <div className="ann-bar" aria-hidden="true">
            <span style={{ width: `${pct}%` }} />
          </div>
          {waiting.length > 0 && (
            <>
              <h3>Not yet ({waiting.length})</h3>
              <ul className="history">
                {waiting.map((r) => (
                  <li key={r.person_id}>
                    <span>{r.name}</span>
                    <span className="muted">
                      {r.store_id ? org.storeName(r.store_id) : r.district_id ? districtName(r.district_id) : ROLE_LABELS[r.role]}
                      {post.requires_ack && r.read_at && ' · opened it'}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {done.length > 0 && (
            <>
              <h3>Done ({done.length})</h3>
              <ul className="history">
                {done.map((r) => (
                  <li key={r.person_id}>
                    <span>{r.name}</span>
                    <span className="muted">
                      {r.store_id ? org.storeName(r.store_id) : ROLE_LABELS[r.role]} · {when((post.requires_ack ? r.acknowledged_at : r.read_at)!)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  )
}
