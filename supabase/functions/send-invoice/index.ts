// Sends a repair tech's invoice to Speedy Sip AP.
// POST { note?, repair_id?, tech_id?, labels? } -> bundles unbilled work (all, or one repair) into a new invoice and emails it
// POST { invoice_id, labels? }                   -> emails an existing invoice again
// Only personal-card receipts are added to the total; company-card receipts are listed for the record.
// The caller must be signed in: the tech for their own work, or an owner.
// While notify_settings.live is off, the email goes only to test_to.
import { createClient } from 'npm:@supabase/supabase-js@2.118.0'
import { esc, sendMail } from '../_shared/mail.ts'

const APP_ORIGINS = (Deno.env.get('APP_ORIGINS') ?? 'https://speedy-sip-admin.netlify.app,http://localhost:5173').split(',')
const APP_URL = Deno.env.get('APP_URL') ?? 'https://speedy-sip-admin.netlify.app'
const usd = (n: number) => `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin') ?? ''
  const cors = {
    'Access-Control-Allow-Origin': APP_ORIGINS.includes(origin) ? origin : APP_ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  })
  const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const body = await req.json().catch(() => ({}))
  const labels: Record<string, string> = body && typeof body.labels === 'object' && body.labels ? body.labels : {}

  let invoiceId: string | null = null
  if (typeof body.invoice_id === 'string') {
    // RLS: only the tech or an owner can see it.
    const { data } = await asUser.from('invoices').select('id').eq('id', body.invoice_id).maybeSingle()
    if (!data) return reply({ error: 'Invoice not found' }, 404)
    invoiceId = data.id
  } else {
    const uuid = (v: unknown) => (typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v) ? v : null)
    const { data, error } = await asUser.rpc('create_invoice', {
      p_tech: uuid(body.tech_id),
      p_note: typeof body.note === 'string' ? body.note.slice(0, 300) : null,
      p_repair: uuid(body.repair_id),
    })
    if (error) return reply({ error: error.message }, 400)
    if (!data) return reply({ error: 'Nothing to bill yet. Log hours or receipts on a repair first.' }, 400)
    invoiceId = data as string
  }

  const { data: inv } = await db.from('invoices').select('*').eq('id', invoiceId).single()
  const { data: tech } = await db.from('profiles').select('full_name, email').eq('id', inv.tech_id).single()
  const { data: lines } = await db
    .from('repair_work')
    .select('work_date, hours, receipts, company_receipts, paid_rate, note, receipt_paths, repair_id, repairs(store_id, item, other_item, stores(name))')
    .eq('invoice_id', invoiceId)
    .order('work_date')
  const { data: s } = await db.from('notify_settings').select('live, test_to, invoice_to').single()
  const test = !s?.live
  const to: string[] = test ? s?.test_to ?? [] : [...(s?.invoice_to ?? []), ...(tech?.email ? [tech.email] : [])]

  const who = tech?.full_name || tech?.email || 'Repair tech'
  type Line = { work_date: string; hours: number; receipts: number; company_receipts: number; paid_rate: number | null; note: string | null; receipt_paths: string[]; repair_id: string; repairs: { store_id: string; item: string; other_item: string | null; stores: { name: string } | null } | null }
  const rows = []
  for (const l of (lines ?? []) as unknown as Line[]) {
    const r = l.repairs
    const what = r ? (r.item === 'other' ? r.other_item || 'Other' : String(labels[r.item] ?? r.item).slice(0, 80)) : ''
    const links: string[] = []
    for (const p of l.receipt_paths ?? []) {
      const { data } = await db.storage.from('receipts').createSignedUrl(p, 60 * 60 * 24 * 60)
      if (data?.signedUrl) links.push(data.signedUrl)
    }
    const rate = Number(l.paid_rate ?? inv.rate)
    const amount = Math.round(Number(l.hours) * rate * 100) / 100 + Number(l.receipts)
    rows.push({ date: l.work_date, store: r?.stores?.name ?? r?.store_id ?? '', what, note: l.note ?? '', hours: Number(l.hours), rate, receipts: Number(l.receipts), company: Number(l.company_receipts), amount, links })
  }

  const job = inv.repair_id && rows[0] ? ` for ${rows[0].store}, ${rows[0].what}` : ''
  const subject = `${test ? '[TEST] ' : ''}Repair invoice #${inv.number}${job}: ${usd(inv.total)} owed to ${who}`
  const text = [
    test ? 'TEST: only sent to you.\n' : '',
    `Invoice #${inv.number} from ${who}`,
    `Sent ${new Date(inv.sent_at).toLocaleDateString('en-US', { timeZone: 'America/Denver' })}`,
    '',
    ...rows.map((r) => `${r.date}  ${r.store}  ${r.what}${r.note ? ` (${r.note})` : ''}  ${r.hours} hr x ${usd(r.rate)}  personal receipts ${usd(r.receipts)}${r.company ? `  (company card ${usd(r.company)}, not owed)` : ''}  = ${usd(r.amount)}${r.links.length ? `\n   Receipts: ${r.links.join(' ')}` : ''}`),
    '',
    `Labor: ${inv.hours} hr = ${usd(inv.labor)}`,
    `Pay back (personal card receipts): ${usd(inv.receipts)}`,
    Number(inv.company_receipts) ? `Company card receipts (already paid, not owed): ${usd(inv.company_receipts)}` : '',
    `TOTAL DUE: ${usd(inv.total)}`,
    inv.note ? `\nNote: ${inv.note}` : '',
    `\nSee it in the app: ${APP_URL}/pay`,
    '\nSpeedy Sip, LLC · Proprietary and confidential',
  ].join('\n')
  const td = 'padding:6px 8px;border-bottom:1px solid #eee;vertical-align:top'
  const html = `<div style="font-family:Arial,sans-serif;max-width:680px;color:#3b1218">
${test ? '<p style="background:#fff4d6;border:1px solid #e7c76a;padding:8px 12px;border-radius:8px"><b>TEST.</b> Only sent to you.</p>' : ''}
<h2 style="color:#CC1A33;margin:0">Repair invoice #${inv.number}</h2>
<p style="margin:4px 0 16px">From <b>${esc(who)}</b> · ${esc(new Date(inv.sent_at).toLocaleDateString('en-US', { timeZone: 'America/Denver' }))}</p>
<table style="border-collapse:collapse;width:100%;font-size:14px">
<tr style="background:#7A232E;color:#fff"><th style="${td};text-align:left">Date</th><th style="${td};text-align:left">Store / repair</th><th style="${td};text-align:right">Hours</th><th style="${td};text-align:right">Pay back</th><th style="${td};text-align:right">Amount</th></tr>
${rows
  .map(
    (r) => `<tr><td style="${td};white-space:nowrap">${esc(r.date)}</td><td style="${td}"><b>${esc(r.store)}</b><br>${esc(r.what)}${r.note ? `<br><span style="color:#777">${esc(r.note)}</span>` : ''}${r.links.map((u, i) => `<br><a href="${esc(u)}">Receipt ${i + 1}</a>`).join('')}</td><td style="${td};text-align:right">${r.hours}<br><span style="color:#777">× ${usd(r.rate)}</span></td><td style="${td};text-align:right">${usd(r.receipts)}${r.company ? `<br><span style="color:#777">company card ${usd(r.company)}</span>` : ''}</td><td style="${td};text-align:right">${usd(r.amount)}</td></tr>`,
  )
  .join('')}
</table>
<table style="margin:16px 0 0 auto;font-size:15px">
<tr><td style="padding:3px 12px">Labor (${inv.hours} hr)</td><td style="text-align:right">${usd(inv.labor)}</td></tr>
<tr><td style="padding:3px 12px">Pay back: receipts on ${esc(who.split(' ')[0])}'s own card</td><td style="text-align:right">${usd(inv.receipts)}</td></tr>
${Number(inv.company_receipts) ? `<tr><td style="padding:3px 12px;color:#777">Company card receipts (already paid, not owed)</td><td style="text-align:right;color:#777">${usd(inv.company_receipts)}</td></tr>` : ''}
<tr><td style="padding:6px 12px;font-size:18px"><b>Total due</b></td><td style="text-align:right;font-size:18px;color:#CC1A33"><b>${usd(inv.total)}</b></td></tr>
</table>
${inv.note ? `<p><b>Note:</b> ${esc(inv.note)}</p>` : ''}
<p style="color:#888;font-size:12px;margin-top:24px">Receipt links work for 60 days. Speedy Sip, LLC · Proprietary and confidential</p></div>`

  const sent = await sendMail({ to, subject, text, html })
  if (sent) await db.from('invoices').update({ emailed_at: new Date().toISOString() }).eq('id', invoiceId)
  return reply({ ok: true, id: invoiceId, number: inv.number, total: inv.total, emailed: sent })
})
