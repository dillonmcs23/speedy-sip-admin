import { AREA_INFO } from '../lib/areas'
import PageHead from '../components/PageHead'

export default function ComingSoon({ area }: { area: string }) {
  const info = AREA_INFO[area]
  return (
    <section>
      <PageHead title={info?.label ?? area} sub={info?.description} />
      <div className="card empty">This part of the app is being built.</div>
    </section>
  )
}
