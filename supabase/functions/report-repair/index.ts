// Public repair reports from a store's QR code. No sign-in: the QR link holds
// the store's secret report token. Spam checks: the token must match a store,
// a hidden "website" field must stay empty, at most 10 reports an hour from
// one IP, short text only, and at most 3 photos of 10 MB.
//
// GET  ?token=...  -> { store: { id, name } }
// POST multipart form: token, item, other_item, problem, urgency, name, website, photos[]

import { createClient } from 'npm:@supabase/supabase-js@2.118.0'

const APP_ORIGINS = (Deno.env.get('APP_ORIGINS') ?? 'https://speedy-sip-admin.netlify.app,http://localhost:5173').split(',')
const URGENCY = ['down', 'week', 'whenever']
const MAX_PHOTOS = 3
const MAX_BYTES = 10 * 1024 * 1024
const PER_HOUR = 10

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin') ?? ''
  const cors = {
    'Access-Control-Allow-Origin': APP_ORIGINS.includes(origin) ? origin : APP_ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    Vary: 'Origin',
  }
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

  async function storeFor(token: string) {
    if (!/^[a-f0-9]{24}$/.test(token)) return null
    const { data } = await db.rpc('qr_store', { p_token: token })
    return (data as { id: string; name: string }[] | null)?.[0] ?? null
  }

  if (req.method === 'GET') {
    const store = await storeFor(new URL(req.url).searchParams.get('token') ?? '')
    if (!store) return reply({ error: 'This QR code is not active. Ask your manager for a new one.' }, 404)
    return reply({ store })
  }
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405)

  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return reply({ error: 'Bad form.' }, 400)
  }
  const text = (k: string, max: number) => String(form.get(k) ?? '').trim().slice(0, max)

  const store = await storeFor(text('token', 64))
  if (!store) return reply({ error: 'This QR code is not active. Ask your manager for a new one.' }, 404)

  // Bots fill every field; people never see this one. Pretend it worked.
  if (text('website', 200)) return reply({ ok: true })

  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown'
  const { data: hits } = await db.rpc('qr_hit', { p_ip: ip, p_store: store.id })
  if (Number(hits) > PER_HOUR) return reply({ error: 'Too many reports from this phone. Try again in an hour.' }, 429)

  const item = text('item', 60)
  const otherItem = text('other_item', 80)
  const problem = text('problem', 600)
  const name = text('name', 60)
  const urgency = URGENCY.includes(text('urgency', 10)) ? text('urgency', 10) : 'week'
  if (!item || !/^[a-z0-9-]+$/.test(item)) return reply({ error: "Pick what's broken." }, 400)
  if (item === 'other' && !otherItem) return reply({ error: 'Say what broke.' }, 400)
  if (problem.length < 3) return reply({ error: "Say what's wrong with it." }, 400)
  if (!name) return reply({ error: 'Add your name.' }, 400)

  const files = form.getAll('photos').filter((f): f is File => f instanceof File && f.size > 0).slice(0, MAX_PHOTOS)
  const photoPaths: string[] = []
  for (const f of files) {
    if (f.size > MAX_BYTES || !f.type.startsWith('image/')) continue
    const ext = f.type === 'image/png' ? 'png' : f.type === 'image/webp' ? 'webp' : 'jpg'
    const path = `${store.id}/${crypto.randomUUID()}.${ext}`
    const { error } = await db.storage.from('repair-photos').upload(path, f, { contentType: f.type })
    if (!error) photoPaths.push(path)
  }

  const { error } = await db.from('repairs').insert({
    store_id: store.id,
    item,
    other_item: item === 'other' ? otherItem : null,
    problem,
    urgency,
    photo_paths: photoPaths,
    reporter_name: name,
    reported_by: null,
    via_qr: true,
  })
  if (error) {
    console.error('report insert failed', error)
    return reply({ error: 'Could not send it. Try again.' }, 500)
  }
  return reply({ ok: true })
})
