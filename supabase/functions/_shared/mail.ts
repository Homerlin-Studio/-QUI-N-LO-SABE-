// Correo con Resend (plan gratuito: 100 al día, 3.000 al mes). Se apunta cada envío para vigilar el límite.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { env, esc, secret, SITE } from './util.ts';

export async function sendMail(db: SupabaseClient, kind: string, to: string, subject: string, html: string) {
  const key = await secret('RESEND_API_KEY', db);
  let ok = false;
  if (key) {
    const r = await fetch(env('RESEND_API_URL', 'https://api.resend.com/emails'), {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env('MAIL_FROM', '¿Quién lo sabe? <hola@tvshow.es>'), to: [to], subject, html, reply_to: env('MAIL_REPLY_TO', 'info@homerlin.com') }),
    });
    ok = r.ok;
    if (!r.ok) console.error('resend', r.status, await r.text());
  } else console.warn('RESEND_API_KEY sin configurar: no se envía', subject);
  await db.from('email_log').insert({ kind, to_email: to, ok });
  return ok;
}

// Plantilla sencilla con los colores del concurso.
export function layout(title: string, body: string) {
  return `<!doctype html><html><body style="margin:0;background:#070b1e;font-family:Arial,Helvetica,sans-serif;color:#f7f5ff">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#070b1e;padding:32px 12px"><tr><td align="center">
<table width="100%" style="max-width:560px;background:#141b48;border-radius:20px;padding:32px" cellpadding="0" cellspacing="0"><tr><td>
<div style="font-size:30px;font-weight:900;color:#ffd23f;margin-bottom:6px">¿Quién lo sabe?</div>
<h1 style="font-size:22px;margin:0 0 16px;color:#fff">${esc(title)}</h1>
<div style="font-size:16px;line-height:1.55;color:#dfe2ff">${body}</div>
<p style="font-size:13px;color:#8d93c0;margin-top:28px">tvshow.es · Homerlin Studio · <a style="color:#8d93c0" href="${SITE()}">${SITE().replace(/^https?:\/\//, '')}</a></p>
</td></tr></table></td></tr></table></body></html>`;
}

export const button = (href: string, text: string) =>
  `<p style="margin:24px 0"><a href="${esc(href)}" style="background:#ff4d5e;color:#fff;text-decoration:none;font-weight:900;padding:14px 26px;border-radius:999px;display:inline-block">${esc(text)}</a></p>`;
