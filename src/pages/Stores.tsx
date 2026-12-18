import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { supabase } from '../lib/supabase'
import { useOrg, type Store } from '../lib/org'
import PageHead from '../components/PageHead'

// Owners: who each district's repairs go to, which stores are open, and the
// QR code to print for each store's back room.
export default function Stores() {
  const org = useOrg()
  const [error, setError] = useState<string | null>(null)
  const techs = org.people.filter((p) => p.role === 'tech' || p.role === 'owner')

  async function save(table: 'districts' | 'stores', id: string, change: Record<string, unknown>) {
    setError(null)
    const { error } = await supabase.from(table).update(change).eq('id', id)
    if (error) setError(error.message)
    org.reload()
  }

  return (
    <section>
      <PageHead title="Stores" sub="Repair routing, store list and QR codes." />
      {error && <p className="error">{error}</p>}
      {org.districts.map((d) => (
        <div key={d.id} className="card">
          <div className="card-head">
            <h2>{d.name}</h2>
            <label className="inline">
              Repairs go to
              <select value={d.tech_id ?? ''} onChange={(e) => save('districts', d.id, { tech_id: e.target.value || null })}>
                <option value="">Nobody yet</option>
                {techs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <ul className="list">
            {org.stores
              .filter((s) => s.district_id === d.id)
              .map((s) => (
                <StoreRow key={s.id} store={s} onToggle={() => save('stores', s.id, { open: !s.open })} onNewCode={async () => {
                  await supabase.rpc('new_report_token', { p_store: s.id })
                  org.reload()
                }} />
              ))}
          </ul>
        </div>
      ))}
    </section>
  )
}

function StoreRow({ store, onToggle, onNewCode }: { store: Store; onToggle: () => void; onNewCode: () => void }) {
  const [qr, setQr] = useState<string | null>(null)
  const [show, setShow] = useState(false)
  // No sign-in needed: the token in the link says which store it is.
  const url = `${window.location.origin}/r/${store.report_token}`

  useEffect(() => setQr(null), [url])
  useEffect(() => {
    if (show && !qr) QRCode.toDataURL(url, { width: 600, margin: 2, color: { dark: '#7a232e' } }).then(setQr)
  }, [show, qr, url])

  return (
    <li className="row">
      <span className="row-main">
        <strong>{store.name}</strong>
        <span className="muted">{store.open ? 'Open' : 'Opening soon'}</span>
      </span>
      <span className="row-actions">
        <button type="button" className="secondary small" onClick={onToggle}>
          {store.open ? 'Mark not open' : 'Mark open'}
        </button>
        <button type="button" className="secondary small" onClick={() => setShow(!show)}>
          QR code
        </button>
      </span>
      {show && qr && (
        <div className="qr-box">
          <img src={qr} alt={`QR code to report a repair at ${store.name}`} />
          <p>
            Scan to report a repair at <strong>{store.name}</strong>
          </p>
          <a className="button small" href={qr} download={`${store.id}-repair-qr.png`}>
            Download to print
          </a>{' '}
          <a className="button small secondary" href={`${url}?test=1`} target="_blank" rel="noreferrer">
            Send a test report
          </a>
          <p className="muted small">
            Anyone with this code can report a repair for this store without signing in. If it gets out, make a new one and the old code stops working.
          </p>
          <button type="button" className="secondary small" onClick={onNewCode}>
            Make a new code
          </button>
        </div>
      )}
    </li>
  )
}
