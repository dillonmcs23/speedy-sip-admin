import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { supabase } from '../lib/supabase'
import { areasFor } from '../lib/roles'
import { AREA_INFO } from '../lib/areas'
import { iconFor, labelFor, pathFor } from '../lib/paths'
import Icon from '../components/Icon'
import PageHead from '../components/PageHead'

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
      <PageHead title={`Hi ${first}`} sub="Here's what needs you today." />
      {open && (
        <Link to="/repairs" className={`card stat ${open.down ? 'alert' : ''}`}>
          <strong>{open.total}</strong> open {open.total === 1 ? 'repair' : 'repairs'}
          {open.down > 0 && <span> · {open.down} with equipment down</span>}
        </Link>
      )}
      <Link to="/repairs/new" className="button big">
        <Icon name="repairs" /> Report something broken
      </Link>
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
