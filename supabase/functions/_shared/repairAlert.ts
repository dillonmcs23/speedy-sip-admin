// Emails a new repair to the people in notify_settings.
// While notify_settings.live is off, or the report is marked as a test,
// it goes only to test_to (Dillon) with [TEST] in the subject.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0'
import { esc, sendMail } from './mail.ts'

const APP_URL = Deno.env.get('APP_URL') ?? 'https://speedy-sip-admin.netlify.app'
const URGENCY: Record<string, string> = { down: "It's down, we can't use it", week: 'Needs fixing this week', whenever: 'When you can' }

export async function sendRepairAlert(db: SupabaseClient, repairId: string, itemLabel: string): Promise<boolean> {
  const { data: r } = await db
    .from('repairs')
    .select('id, store_id, item, other_item, problem, urgency, photo_paths, reporter_name, reported_by, is_test, notified_at, created_at, stores(name)')
    .eq('id', repairId)
    .single()
  if (!r || r.notified_at) return false
  const { data: s } = await db.from('notify_settings').select('live, test_to, alert_to').single()
  if (!s) return false
  const test = r.is_test || !s.live
  const to: string[] = test ? s.test_to : s.alert_to
  let reporter = r.reporter_name as string | null
  if (!reporter && r.reported_by) {
    const { data: p } = await db.from('profiles').select('full_name, email').eq('id', r.reported_by).single()
    reporter = p?.full_name || p?.email || null
  }
  const store = (r.stores as { name?: string } | null)?.name ?? r.store_id
  const what = r.item === 'other' ? r.other_item || 'Other' : itemLabel
  const urgent = r.urgency === 'down'
  const link = `${APP_URL}/repairs/${r.id}`
  const subject = `${test ? '[TEST] ' : ''}${urgent ? 'DOWN: ' : ''}${what} at ${store}`
  const photos = (r.photo_paths as string[]).length
  const rows: [string, string][] = [
    ['Store', store],
    ['What', what],
    ['How bad', URGENCY[r.urgency] ?? r.urgency],
    ['Problem', r.problem],
    ['Reported by', reporter ?? 'Unknown'],
    ['Photos', photos ? `${photos} (open the repair to see them)` : 'None'],
  ]
  const text = `${test ? 'TEST REPORT, only sent to you.\n\n' : ''}New repair\n\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\nOpen it: ${link}\n\nSpeedy Sip, LLC · Proprietary and confidential`
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;color:#3b1218">
${test ? '<p style="background:#fff4d6;border:1px solid #e7c76a;padding:8px 12px;border-radius:8px"><b>TEST REPORT.</b> Only sent to you.</p>' : ''}
<h2 style="color:#CC1A33;margin:0 0 12px">${urgent ? 'DOWN: ' : ''}New repair at ${esc(store)}</h2>
<table style="border-collapse:collapse;width:100%">${rows
    .map(([k, v]) => `<tr><td style="padding:6px 10px 6px 0;color:#7A232E;font-weight:bold;vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="padding:6px 0;white-space:pre-wrap">${esc(v)}</td></tr>`)
    .join('')}</table>
<p style="margin:20px 0"><a href="${esc(link)}" style="background:#CC1A33;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:bold">Open the repair</a></p>
<p style="color:#888;font-size:12px">Speedy Sip, LLC · Proprietary and confidential</p></div>`
  const ok = await sendMail({ to, subject, text, html })
  if (ok) await db.from('repairs').update({ notified_at: new Date().toISOString() }).eq('id', r.id)
  return ok
}
