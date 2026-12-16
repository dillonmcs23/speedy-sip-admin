// Team page actions: add a person, or set someone's PIN.
// People sign in with their email and the PIN an owner gives them, so no
// invite email is needed. Only signed-in owners who passed 2FA can call it.
// Modeled on TCC Admin's team-admin, without texting (add later if wanted).

import { createClient } from 'npm:@supabase/supabase-js@2.118.0'

const ROLES = ['owner', 'dm', 'gm', 'shift_lead', 'team_member', 'tech']
const PIN = /^\d{6}$/
const APP_ORIGINS = (Deno.env.get('APP_ORIGINS') ?? 'https://speedy-sip-admin.netlify.app,http://localhost:5173').split(',')

function corsFor(req: Request) {
  const origin = req.headers.get('Origin') ?? ''
  return {
    'Access-Control-Allow-Origin': APP_ORIGINS.includes(origin) ? origin : APP_ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
}

Deno.serve(async (req) => {
  const cors = corsFor(req)
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405)

  // is_owner() requires the owner role, an active profile and 2FA.
  const asUser = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  })
  const { data: isOwner } = await asUser.rpc('is_owner')
  if (!isOwner) return reply({ error: 'Owners only' }, 403)

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const input = await req.json()
  const pin = String(input.pin ?? '')
  if (!PIN.test(pin)) return reply({ error: 'The PIN must be 6 numbers.' }, 400)

  if (input.action === 'set_pin') {
    const { error } = await db.auth.admin.updateUserById(String(input.id), { password: pin })
    if (error) return reply({ error: error.message }, 400)
    return reply({ ok: true })
  }

  if (input.action !== 'add') return reply({ error: 'Unknown action' }, 400)

  const email = String(input.email ?? '').trim().toLowerCase()
  const fullName = String(input.full_name ?? '').trim()
  const role = String(input.role ?? 'team_member')
  const storeId = input.store_id ? String(input.store_id) : null
  const districtId = input.district_id ? String(input.district_id) : null
  if (!email.includes('@')) return reply({ error: 'Type a real email.' }, 400)
  if (!ROLES.includes(role)) return reply({ error: 'Pick a role.' }, 400)
  if (['gm', 'shift_lead', 'team_member'].includes(role) && !storeId) return reply({ error: 'Pick their store.' }, 400)
  if (role === 'dm' && !districtId) return reply({ error: 'Pick their district.' }, 400)

  const { data: existing } = await db.from('profiles').select('id').eq('email', email).maybeSingle()
  if (existing) return reply({ error: 'That email already has an account.' }, 409)

  const { data, error } = await db.auth.admin.createUser({
    email,
    password: pin,
    email_confirm: true,
    user_metadata: { full_name: fullName || null },
  })
  if (error || !data.user) return reply({ error: error?.message ?? 'Could not add them.' }, 400)

  const { error: updateError } = await db
    .from('profiles')
    .update({ role, store_id: storeId, district_id: districtId, full_name: fullName || null })
    .eq('id', data.user.id)
  if (updateError) return reply({ error: updateError.message }, 500)
  return reply({ ok: true, id: data.user.id })
})
