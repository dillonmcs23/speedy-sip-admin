// Monthly repair report: spend and repairs by store for last month, emailed to
// notify_settings.report_to (test_to while live is off).
// Called by pg_cron on the 1st (header x-cron-secret, checked against Vault),
// or by an owner from the app: POST { month?: 'YYYY-MM' }.
import { createClient } from 'npm:@supabase/supabase-js@2.118.0'
import { esc, sendMail } from '../_shared/mail.ts'

const APP_ORIGINS = (Deno.env.get('APP_ORIGINS') ?? 'https://speedy-sip-admin.netlify.app,http://localhost:5173').split(',')
const APP_URL = Deno.env.get('APP_URL') ?? 'https://speedy-sip-admin.netlify.app'
const usd = (n: number) => `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin') ?? ''
  const cors = {
    'Access-Control-Allow-Origin': APP_ORIGINS.includes(origin) ? origin : APP_ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const secret = req.headers.get('x-cron-secret') ?? ''
  let allowed = false
  if (secret) {
    const { data } = await db.rpc('cron_secret_ok', { p_secret: secret })
    allowed = data === true
  } else {
    const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    })
    const { data } = await asUser.rpc('is_owner')
    allowed = data === true
  }
  if (!allowed) return reply({ error: 'Not allowed' }, 403)

  const body = await req.json().catch(() => ({}))
  // Last month in Denver, unless a month was asked for.
  const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Denver' }))
  let y = now.getFullYear()
  let m = now.getMonth() // 0-based: this is last month's 1-based number
  if (m === 0) {
    y -= 1
    m = 12
  }
  if (typeof body.month === 'string' && /^\d{4}-\d{2}$/.test(body.month)) [y, m] = body.month.split('-').map(Number)
  const start = `${y}-${String(m).padStart(2, '0')}-01`
  const endDate = new Date(Date.UTC(y, m, 1))
  const end = endDate.toISOString().slice(0, 10)
  const label = new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })

  const [{ data: s }, { data: stores }, { data: work }, { data: reported }, { data: fixed }, { data: open }, { data: people }] = await Promise.all([
    db.from('notify_settings').select('live, test_to, report_to, mileage_rate').single(),
    db.from('stores').select('id, name, sort').eq('active', true).order('sort'),
    db.from('repair_work').select('hours, receipts, company_receipts, miles, paid_rate, tech_id, repairs!inner(store_id, rate_override, is_test)').gte('work_date', start).lt('work_date', end),
    db.from('repairs').select('store_id').eq('is_test', false).gte('created_at', start).lt('created_at', end),
    db.from('repairs').select('store_id').eq('is_test', false).gte('fixed_at', start).lt('fixed_at', end),
    db.from('repairs').select('store_id, urgency').eq('is_test', false).neq('status', 'fixed'),
    db.from('profiles').select('id, hourly_rate'),
  ])
  if (!s) return reply({ error: 'Settings missing' }, 500)
  const rateOf = new Map((people ?? []).map((p) => [p.id, Number(p.hourly_rate ?? 0)]))
  type W = { hours: number; receipts: number; company_receipts: number; miles: number; paid_rate: number | null; tech_id: string; repairs: { store_id: string; rate_override: number | null; is_test: boolean } }
  const by: Record<string, { labor: number; receipts: number; company: number; mileage: number; reported: number; fixed: number; open: number; down: number }> = {}
  const row = (id: string) => (by[id] ??= { labor: 0, receipts: 0, company: 0, mileage: 0, reported: 0, fixed: 0, open: 0, down: 0 })
  for (const w of (work ?? []) as unknown as W[]) {
    if (w.repairs.is_test) continue
    const r = row(w.repairs.store_id)
    r.labor += Number(w.hours) * Number(w.paid_rate ?? w.repairs.rate_override ?? rateOf.get(w.tech_id) ?? 0)
    r.receipts += Number(w.receipts)
    r.company += Number(w.company_receipts)
    r.mileage += Number(w.miles) * Number(s.mileage_rate)
  }
  for (const x of reported ?? []) row(x.store_id).reported++
  for (const x of fixed ?? []) row(x.store_id).fixed++
  for (const x of open ?? []) {
    row(x.store_id).open++
    if (x.urgency === 'down') row(x.store_id).down++
  }
  const list = (stores ?? []).map((st) => ({ name: st.name as string, ...row(st.id) }))
  const total = (r: (typeof list)[number]) => r.labor + r.receipts + r.company + r.mileage
  const grand = list.reduce((a, r) => a + total(r), 0)
  const td = 'padding:6px 8px;border-bottom:1px solid #eee;text-align:right'
  const test = !s.live
  const html = `<div style="font-family:Arial,sans-serif;max-width:720px;color:#3b1218">
${test ? '<p style="background:#fff4d6;border:1px solid #e7c76a;padding:8px 12px;border-radius:8px"><b>TEST.</b> Only sent to you.</p>' : ''}
<h2 style="color:#CC1A33;margin:0">Repairs: ${esc(label)}</h2>
<p>Total repair spend: <b style="font-size:18px">${usd(grand)}</b> (labor, mileage and all receipts, both cards)</p>
<table style="border-collapse:collapse;width:100%;font-size:14px">
<tr style="background:#7A232E;color:#fff"><th style="${td};text-align:left">Store</th><th style="${td}">Spend</th><th style="${td}">Labor</th><th style="${td}">Receipts</th><th style="${td}">Miles $</th><th style="${td}">Reported</th><th style="${td}">Fixed</th><th style="${td}">Open now</th></tr>
${list
  .map(
    (r) => `<tr><td style="${td};text-align:left"><b>${esc(r.name)}</b></td><td style="${td}"><b>${usd(total(r))}</b></td><td style="${td}">${usd(r.labor)}</td><td style="${td}">${usd(r.receipts + r.company)}</td><td style="${td}">${usd(r.mileage)}</td><td style="${td}">${r.reported}</td><td style="${td}">${r.fixed}</td><td style="${td}">${r.open}${r.down ? ` <span style="color:#CC1A33">(${r.down} down)</span>` : ''}</td></tr>`,
  )
  .join('')}
</table>
<p style="margin:20px 0"><a href="${APP_URL}/repairs" style="background:#CC1A33;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:bold">Open repairs</a></p>
<p style="color:#888;font-size:12px">Speedy Sip, LLC · Proprietary and confidential</p></div>`
  const text = `${test ? 'TEST: only sent to you.\n\n' : ''}Repairs: ${label}\nTotal spend: ${usd(grand)}\n\n${list.map((r) => `${r.name}: ${usd(total(r))} (labor ${usd(r.labor)}, receipts ${usd(r.receipts + r.company)}, miles ${usd(r.mileage)}); reported ${r.reported}, fixed ${r.fixed}, open ${r.open}`).join('\n')}\n\n${APP_URL}/repairs`
  const emailed = await sendMail({ to: test ? s.test_to : s.report_to, subject: `${test ? '[TEST] ' : ''}Swig Idaho repairs, ${label}: ${usd(grand)}`, text, html })
  return reply({ ok: true, month: `${y}-${String(m).padStart(2, '0')}`, total: grand, emailed })
})
