import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { supabase } from '../lib/supabase'
import { areasFor } from '../lib/roles'
import { AREA_INFO } from '../lib/areas'
import { iconFor, labelFor, pathFor } from '../lib/paths'
import Icon from '../components/Icon'

export default function Home() {
  const { profile } = useAuth()
  const [open, setOpen] = useState<{ total: number; down: number } | null>(null)

  useEffect(() => {
    supabase
      .from('repairs')
      .select('urgency')
      .neq('status', 'fixed')
      .then(({ data }) => {
        if (data) setOpen({ total: data.length, down: data.filter((r) => r.urgency === 'down').length })
      })
  }, [])

  if (!profile) return null
  const first = (profile.full_name || profile.email).split(/[\s@]/)[0]
  const tiles = areasFor(profile).filter((k) => k !== 'home')

  return (
    <section>
      <div className="hero">
        <div className="hero-text">
          <p className="hero-kicker">{greeting()}</p>
          <h1>Hi {first}</h1>
          <p>Here's what needs you today.</p>
        </div>
        <div className="hero-stats">
          <Link to="/repairs" className={`hero-stat ${open?.down ? 'alert' : ''}`}>
            <strong>{open ? open.total : '–'}</strong>
            <span>open {open?.total === 1 ? 'repair' : 'repairs'}</span>
          </Link>
          <Link to="/repairs" className={`hero-stat ${open?.down ? 'alert' : ''}`}>
            <strong>{open ? open.down : '–'}</strong>
            <span>equipment down</span>
          </Link>
        </div>
        <Link to="/repairs/new" className="button hero-cta">
          <Icon name="repairs" /> Report something broken
        </Link>
      </div>
      <h2 className="section-title">Your tools</h2>
      <div className="tiles">
        {tiles.map((k) => (
          <Link key={k} to={`/${pathFor(k)}`} className="tile">
            <Icon name={iconFor(k)} size={24} />
            <strong>{labelFor(k)}</strong>
            <span>{AREA_INFO[k]?.description}</span>
          </Link>
        ))}
      </div>
    </section>
  )
}

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}
