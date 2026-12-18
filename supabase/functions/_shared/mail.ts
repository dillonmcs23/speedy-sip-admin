// Sends email from edge functions. Two ways, picked by which secrets are set
// in Supabase (never in the repo):
//   GMAIL_USER + GMAIL_APP_PASSWORD  -> Gmail over SMTP (port 465)
//   RESEND_API_KEY + MAIL_FROM       -> Resend API
// Returns false (and logs why) when nothing is set up yet, so a missing
// email setup never breaks a repair report.
import nodemailer from 'npm:nodemailer@6.9.16'

export type Mail = { to: string[]; subject: string; text: string; html: string }

export async function sendMail(m: Mail): Promise<boolean> {
  const to = [...new Set(m.to.map((t) => t.trim().toLowerCase()).filter((t) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(t)))]
  if (!to.length) return false
  const gmailUser = Deno.env.get('GMAIL_USER')
  const gmailPass = Deno.env.get('GMAIL_APP_PASSWORD')
  const resendKey = Deno.env.get('RESEND_API_KEY')
  try {
    if (gmailUser && gmailPass) {
      const t = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: gmailUser, pass: gmailPass.replace(/\s+/g, '') } })
      await t.sendMail({ from: `Speedy Sip Repairs <${gmailUser}>`, to, subject: m.subject, text: m.text, html: m.html })
      return true
    }
    if (resendKey) {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: Deno.env.get('MAIL_FROM') ?? 'Speedy Sip Repairs <onboarding@resend.dev>', to, subject: m.subject, text: m.text, html: m.html }),
      })
      if (!r.ok) throw new Error(`Resend ${r.status}: ${await r.text()}`)
      return true
    }
    console.warn('mail: no sender set up (GMAIL_USER/GMAIL_APP_PASSWORD or RESEND_API_KEY)')
    return false
  } catch (e) {
    console.error('mail failed', e)
    return false
  }
}

export const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
