import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { useOrg } from '../../lib/org'
import PageHead from '../../components/PageHead'
import Icon from '../../components/Icon'
import { audienceLabel, canPost, PRIORITY, when, type FeedItem, type ManagedItem } from './data'

export default function Feed() {
  const { profile } = useAuth()
  const org = useOrg()
  const [tab, setTab] = useState<'mine' | 'posted'>('mine')
  const [feed, setFeed] = useState<FeedItem[] | null>(null)
  const [posted, setPosted] = useState<ManagedItem[] | null>(null)

  useEffect(() => {
    supabase.rpc('announcement_feed').then(({ data }) => setFeed((data ?? []) as FeedItem[]))
  }, [])

  useEffect(() => {
    if (tab === 'posted' && posted === null)
      supabase.rpc('announcement_manage').then(({ data }) => setPosted((data ?? []) as ManagedItem[]))
  }, [tab, posted])

  if (!profile) return null
  const poster = canPost(profile.role)
  const unread = feed?.filter((f) => !f.read_at || (f.requires_ack && !f.acknowledged_at)).length ?? 0
  const districtName = (id: string) => org.districts.find((d) => d.id === id)?.name ?? id

  return (
    <section>
      <PageHead
        title="Announcements"
        sub={feed === null ? undefined : unread ? `${unread} new for you` : "You're all caught up."}
      >
        {poster && (
          <Link to="/announcements/new" className="button">
            <Icon name="plus" size={18} /> New announcement
          </Link>
        )}
      </PageHead>

      {poster && (
        <div className="toolbar">
          <div className="tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'mine'} onClick={() => setTab('mine')}>
              For you
            </button>
            <button type="button" role="tab" aria-selected={tab === 'posted'} onClick={() => setTab('posted')}>
              Posted
            </button>
          </div>
        </div>
      )}

      {tab === 'mine' ? (
        feed === null ? (
          <p className="muted">Loading…</p>
        ) : feed.length === 0 ? (
          <div className="card empty">No announcements right now.</div>
        ) : (
          <ul className="list card">
            {feed.map((a) => {
              const isNew = !a.read_at || (a.requires_ack && !a.acknowledged_at)
              return (
                <li key={a.id}>
                  <Link to={`/announcements/${a.id}`} className="row ann-row">
                    <span className={isNew ? 'ann-unread' : 'ann-read'} aria-label={isNew ? 'New' : undefined} />
                    <span className="row-main">
                      <strong>
                        {a.pinned && <Icon name="pin" size={14} />} {a.title}
                      </strong>
                      <span className="muted small">
                        {org.personName(a.author_id) || 'Speedy Sip'} · {when(a.publish_at)}
                        {a.requires_ack && !a.acknowledged_at && ' · please confirm you read it'}
                      </span>
                    </span>
                    {a.priority !== 'normal' && <span className={`pill pr-${a.priority}`}>{PRIORITY[a.priority]}</span>}
                  </Link>
                </li>
              )
            })}
          </ul>
        )
      ) : posted === null ? (
        <p className="muted">Loading…</p>
      ) : posted.length === 0 ? (
        <div className="card empty">Nothing posted yet.</div>
      ) : (
        <ul className="list card">
          {posted.map((a) => {
            const now = Date.now()
            const status =
              new Date(a.publish_at).getTime() > now
                ? 'Scheduled'
                : a.expires_at && new Date(a.expires_at).getTime() <= now
                  ? 'Ended'
                  : 'Live'
            const count = a.requires_ack ? a.acknowledged : a.read
            return (
              <li key={a.id}>
                <Link to={`/announcements/${a.id}`} className="row">
                  <span className="row-main">
                    <strong>{a.title}</strong>
                    <span className="muted small">
                      {audienceLabel(a, districtName, org.storeName)} · {org.personName(a.author_id)} · {when(a.publish_at)}
                    </span>
                  </span>
                  <span className="muted small">
                    {count} of {a.audience} {a.requires_ack ? 'confirmed' : 'read'}
                  </span>
                  <span className={`pill${status === 'Live' ? ' ok' : ''}`}>{status}</span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
