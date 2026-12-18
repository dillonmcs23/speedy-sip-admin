// Emails a repair someone just reported inside the app (QR reports are
// emailed by report-repair). The caller must be signed in and able to see
// the repair, and it must be under 15 minutes old and not emailed yet.
// POST { id, item_label }
import { createClient } from 'npm:@supabase/supabase-js@2.118.0'
import { sendRepairAlert } from '../_shared/repairAlert.ts'

const APP_ORIGINS = (Deno.env.get('APP_ORIGINS') ?? 'https://speedy-sip-admin.netlify.app,http://localhost:5173').split(',')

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
  const { id, item_label } = await req.json().catch(() => ({}))
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) return reply({ error: 'Bad id' }, 400)

  // RLS decides whether this person can see it.
  const { data: seen } = await asUser.from('repairs').select('id, created_at, notified_at').eq('id', id).maybeSingle()
  if (!seen) return reply({ error: 'Not found' }, 404)
  if (seen.notified_at) return reply({ ok: true, already: true })
  if (Date.now() - new Date(seen.created_at).getTime() > 15 * 60 * 1000) return reply({ error: 'Too old' }, 400)

  const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const sent = await sendRepairAlert(db, id, String(item_label ?? '').slice(0, 80))
  return reply({ ok: true, sent })
})
