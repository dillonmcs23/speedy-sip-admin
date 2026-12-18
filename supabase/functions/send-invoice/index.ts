// Repair invoices. The caller must be signed in.
// POST { action: 'create', repair_id?, tech_id?, note?, labels? }
//      Bundles unbilled work (one repair, or all) into an invoice that waits
//      for approval, and emails the approvers (notify_settings.approve_to).
// POST { action: 'approve', invoice_id, labels? }   owners: approve, email AP (+ the tech)
// POST { action: 'return', invoice_id, reason }     owners: send back to the tech
// POST { action: 'resend', invoice_id, labels? }    email AP again (approved or paid only)
// While notify_settings.live is off, every email goes only to test_to.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0'
import { esc, sendMail } from '../_shared/mail.ts'

const APP_ORIGINS = (Deno.env.get('APP_ORIGINS') ?? 'https://speedy-sip-admin.netlify.app,http://localhost:5173').split(',')
const APP_URL = Deno.env.get('APP_URL') ?? 'https://speedy-sip-admin.netlify.app'
const usd = (n: number) => `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const uuid = (v: unknown) => (typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v) ? v : null)
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/Denver', month: 'short', day: 'numeric', year: 'numeric' })

type Settings = { live: boolean; test_to: string[]; invoice_to: string[]; approve_to: string[] }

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
  const action = String(body.action ?? 'create')
  const { data: s } = await db.from('notify_settings').select('live, test_to, invoice_to, approve_to').single<Settings>()
  if (!s) return reply({ error: 'Email settings are missing' }, 500)

  if (action === 'create') {
    const { data, error } = await asUser.rpc('create_repair_invoice', {
      p_tech: uuid(body.tech_id),
      p_note: typeof body.note === 'string' ? body.note.slice(0, 300) : null,
      p_repair: uuid(body.repair_id),
    })
    if (error) return reply({ error: error.message }, 400)
    if (!data) return reply({ error: 'Nothing to bill yet. Log hours, miles or receipts on a repair first.' }, 400)
    const inv = await build(db, data as string, labels)
    const emailed = await sendMail({
      to: s.live ? s.approve_to : s.test_to,
      subject: `${s.live ? '' : '[TEST] '}Approve repair invoice #${inv.number}${inv.job}: ${usd(inv.total)} from ${inv.who}`,
      text: `${s.live ? '' : 'TEST: only sent to you.\n\n'}${inv.who} sent invoice #${inv.number}. It needs your approval before it goes to AP.\n\nApprove or send it back: ${APP_URL}/pay\n\n${inv.text}`,
      html: banner(!s.live) + `<p style="font-size:16px"><b>${esc(inv.who)}</b> sent invoice #${inv.number}. It needs your approval before it goes to Speedy Sip AP.</p>
<p style="margin:16px 0 24px"><a href="${APP_URL}/pay" style="background:#CC1A33;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:bold">Approve or send back</a></p>` + inv.html,
    })
    return reply({ ok: true, id: inv.id, number: inv.number, total: inv.total, emailed })
  }

  const invoiceId = uuid(body.invoice_id)
  if (!invoiceId) return reply({ error: 'Bad invoice id' }, 400)
  // RLS: the tech or an owner.
  const { data: seen } = await asUser.from('invoices').select('id, status').eq('id', invoiceId).maybeSingle()
  if (!seen) return reply({ error: 'Invoice not found' }, 404)

  if (action === 'approve' || action === 'return') {
    const { error } = await asUser.rpc('review_invoice', {
      p_invoice: invoiceId,
      p_approve: action === 'approve',
      p_reason: typeof body.reason === 'string' ? body.reason.slice(0, 300) : null,
    })
    if (error) return reply({ error: error.message }, 400)
  }
  if (action === 'return') {
    const { data: inv } = await db.from('invoices').select('number, total, returned_reason, tech_id').eq('id', invoiceId).single()
    const { data: tech } = await db.from('profiles').select('email, full_name').eq('id', inv!.tech_id).single()
    const emailed = await sendMail({
      to: s.live ? [tech?.email ?? ''] : s.test_to,
      subject: `${s.live ? '' : '[TEST] '}Invoice #${inv!.number} was sent back`,
      text: `Invoice #${inv!.number} (${usd(inv!.total)}) was sent back.${inv!.returned_reason ? `\nWhy: ${inv!.returned_reason}` : ''}\n\nFix the hours or receipts on the repair, then mark it fixed again or send it from ${APP_URL}/pay`,
      html: banner(!s.live) + `<p>Invoice #${inv!.number} (${usd(inv!.total)}) was sent back.</p>${inv!.returned_reason ? `<p><b>Why:</b> ${esc(inv!.returned_reason)}</p>` : ''}<p>Fix the hours or receipts on the repair, then send it again from <a href="${APP_URL}/pay">Invoices</a>.</p>`,
    })
    return reply({ ok: true, emailed })
  }
  if (action === 'approve' || action === 'resend') {
    const inv = await build(db, invoiceId, labels)
    if (!['approved', 'paid'].includes(inv.status)) return reply({ error: 'Only approved invoices go to AP' }, 400)
    const emailed = await sendMail({
      to: s.live ? [...s.invoice_to, ...(inv.techEmail ? [inv.techEmail] : [])] : s.test_to,
      subject: `${s.live ? '' : '[TEST] '}Repair invoice #${inv.number}${inv.job}: ${usd(inv.total)} owed to ${inv.who}`,
      text: `${s.live ? '' : 'TEST: only sent to you.\n\n'}${inv.text}`,
      html: banner(!s.live) + inv.html,
    })
    if (emailed) await db.from('invoices').update({ emailed_at: new Date().toISOString() }).eq('id', invoiceId)
    return reply({ ok: true, number: inv.number, total: inv.total, emailed })
  }
  return reply({ error: 'Unknown action' }, 400)
})

const banner = (test: boolean) =>
  `<div style="font-family:Arial,sans-serif;max-width:680px;color:#3b1218">${test ? '<p style="background:#fff4d6;border:1px solid #e7c76a;padding:8px 12px;border-radius:8px"><b>TEST.</b> Only sent to you.</p>' : ''}`

// The invoice as email text and HTML.
async function build(db: SupabaseClient, invoiceId: string, labels: Record<string, string>) {
  const { data: inv } = await db.from('invoices').select('*').eq('id', invoiceId).single()
  const { data: tech } = await db.from('profiles').select('full_name, email').eq('id', inv.tech_id).single()
  let approver = ''
  if (inv.approved_by) {
    const { data: a } = await db.from('profiles').select('full_name, email').eq('id', inv.approved_by).single()
    approver = a?.full_name || a?.email || ''
  }
  const { data: lines } = await db
    .from('repair_work')
    .select('work_date, hours, receipts, company_receipts, miles, paid_rate, note, receipt_paths, repairs(store_id, item, other_item, stores(name))')
    .eq('invoice_id', invoiceId)
    .order('work_date')
  type Line = { work_date: string; hours: number; receipts: number; company_receipts: number; miles: number; paid_rate: number | null; note: string | null; receipt_paths: string[]; repairs: { store_id: string; item: string; other_item: string | null; stores: { name: string } | null } | null }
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
    const mileage = Math.round(Number(l.miles) * Number(inv.mileage_rate) * 100) / 100
    const amount = Math.round(Number(l.hours) * rate * 100) / 100 + Number(l.receipts) + mileage
    rows.push({ date: l.work_date, store: r?.stores?.name ?? r?.store_id ?? '', what, note: l.note ?? '', hours: Number(l.hours), rate, receipts: Number(l.receipts), company: Number(l.company_receipts), miles: Number(l.miles), mileage, amount, links })
  }
  const who = tech?.full_name || tech?.email || 'Repair tech'
  const job = inv.repair_id && rows[0] ? ` for ${rows[0].store}, ${rows[0].what}` : ''
  const td = 'padding:6px 8px;border-bottom:1px solid #eee;vertical-align:top'
  const text = [
    `Invoice #${inv.number} from ${who}, ${day(inv.sent_at)}${approver ? `, approved by ${approver}` : ''}`,
    '',
    ...rows.map(
      (r) =>
        `${r.date}  ${r.store}  ${r.what}${r.note ? ` (${r.note})` : ''}\n   ${r.hours} hr x ${usd(r.rate)}${r.miles ? `, ${r.miles} mi` : ''}, pay back ${usd(r.receipts)}${r.company ? `, company card ${usd(r.company)} (not owed)` : ''} = ${usd(r.amount)}${r.links.length ? `\n   Receipts: ${r.links.join(' ')}` : ''}`,
    ),
    '',
    `Labor: ${inv.hours} hr = ${usd(inv.labor)}`,
    Number(inv.miles) ? `Mileage: ${inv.miles} mi x ${usd(inv.mileage_rate)} = ${usd(inv.mileage)}` : '',
    `Pay back (own-card receipts): ${usd(inv.receipts)}`,
    Number(inv.company_receipts) ? `Company card receipts (already paid, not owed): ${usd(inv.company_receipts)}` : '',
    `TOTAL DUE: ${usd(inv.total)}`,
    inv.note ? `\nNote: ${inv.note}` : '',
    '\nSpeedy Sip, LLC · Proprietary and confidential',
  ]
    .filter((x) => x !== '')
    .join('\n')
  const html = `<h2 style="color:#CC1A33;margin:0">Repair invoice #${inv.number}</h2>
<p style="margin:4px 0 16px">From <b>${esc(who)}</b> · ${esc(day(inv.sent_at))}${approver ? ` · approved by ${esc(approver)}` : ''}</p>
<table style="border-collapse:collapse;width:100%;font-size:14px">
<tr style="background:#7A232E;color:#fff"><th style="${td};text-align:left">Date</th><th style="${td};text-align:left">Store / repair</th><th style="${td};text-align:right">Hours</th><th style="${td};text-align:right">Miles</th><th style="${td};text-align:right">Pay back</th><th style="${td};text-align:right">Amount</th></tr>
${rows
  .map(
    (r) => `<tr><td style="${td};white-space:nowrap">${esc(r.date)}</td><td style="${td}"><b>${esc(r.store)}</b><br>${esc(r.what)}${r.note ? `<br><span style="color:#777">${esc(r.note)}</span>` : ''}${r.links.map((u, i) => `<br><a href="${esc(u)}">Receipt ${i + 1}</a>`).join('')}</td><td style="${td};text-align:right">${r.hours}<br><span style="color:#777">× ${usd(r.rate)}</span></td><td style="${td};text-align:right">${r.miles || ''}</td><td style="${td};text-align:right">${usd(r.receipts)}${r.company ? `<br><span style="color:#777">company card ${usd(r.company)}</span>` : ''}</td><td style="${td};text-align:right">${usd(r.amount)}</td></tr>`,
  )
  .join('')}
</table>
<table style="margin:16px 0 0 auto;font-size:15px">
<tr><td style="padding:3px 12px">Labor (${inv.hours} hr)</td><td style="text-align:right">${usd(inv.labor)}</td></tr>
${Number(inv.miles) ? `<tr><td style="padding:3px 12px">Mileage (${inv.miles} mi × ${usd(inv.mileage_rate)})</td><td style="text-align:right">${usd(inv.mileage)}</td></tr>` : ''}
<tr><td style="padding:3px 12px">Pay back: receipts on own card</td><td style="text-align:right">${usd(inv.receipts)}</td></tr>
${Number(inv.company_receipts) ? `<tr><td style="padding:3px 12px;color:#777">Company card receipts (already paid, not owed)</td><td style="text-align:right;color:#777">${usd(inv.company_receipts)}</td></tr>` : ''}
<tr><td style="padding:6px 12px;font-size:18px"><b>Total due</b></td><td style="text-align:right;font-size:18px;color:#CC1A33"><b>${usd(inv.total)}</b></td></tr>
</table>
${inv.note ? `<p><b>Note:</b> ${esc(inv.note)}</p>` : ''}
<p style="color:#888;font-size:12px;margin-top:24px">Receipt links work for 60 days. Speedy Sip, LLC · Proprietary and confidential</p></div>`
  return { id: inv.id as string, number: inv.number as number, total: Number(inv.total), status: inv.status as string, who, job, techEmail: tech?.email as string | undefined, text, html }
}
