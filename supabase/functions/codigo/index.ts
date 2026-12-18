// Envío del código de acceso por email con Resend, sin plantillas ni SMTP de Supabase.
// auth.admin.generateLink (magiclink) crea el código sin enviar nada; aquí se manda con nuestro diseño.
// El navegador lo comprueba después con supabase.auth.verifyOtp({ email, token, type: 'email' }).
// Límites contra abusos: 1 código por minuto y 5 por hora por email; 20 por hora por IP.
import { layout, sendMail } from '../_shared/mail.ts';
import { admin, json, preflight } from '../_shared/util.ts';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre;
  if (req.method !== 'POST') return json({ error: 'metodo' }, 405);
  const body = await req.json().catch(() => ({}));
  const email = String(body.email || '').trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 200) return json({ error: 'email_no_valido' }, 400);
  const create = body.crear !== false;
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'desconocida';
  const db = admin();

  const { data: lim, error: le } = await db.rpc('otp_allow', { p_email: email, p_ip: ip });
  if (le) { console.error('otp_allow', le.message); return json({ error: 'servidor' }, 500); }
  if (lim !== 'ok') return json({ error: lim }, 429); // espera_un_minuto | demasiados_codigos

  const { data: prof } = await db.from('profiles').select('id, blocked').ilike('email', email).maybeSingle();
  if (!prof && !create) return json({ ok: true }); // no se revela si la cuenta existe
  if (prof?.blocked) return json({ ok: true });
  if (!prof) {
    const { error } = await db.auth.admin.createUser({ email, email_confirm: true });
    if (error && !/already|registered|exists/i.test(error.message)) { console.error('createUser', error.message); return json({ error: 'servidor' }, 500); }
  }
  const { data, error } = await db.auth.admin.generateLink({ type: 'magiclink', email });
  const code = (data as any)?.properties?.email_otp;
  if (error || !code) { console.error('generateLink', error?.message); return json({ error: 'servidor' }, 500); }

  const html = layout('Tu código para entrar', `<p>Escribe este código en la pantalla donde lo has pedido:</p>
<p style="font-size:38px;font-weight:900;letter-spacing:8px;color:#ffd23f;margin:22px 0">${code}</p>
<p>Caduca en una hora. Si no lo has pedido tú, ignora este correo: nadie puede entrar sin él.</p>`);
  const ok = await sendMail(db, 'codigo', email, `${code} es tu código de ¿Quién lo sabe?`, html);
  if (!ok) return json({ error: 'correo_no_enviado' }, 502);
  return json({ ok: true });
});
