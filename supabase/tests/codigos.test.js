// Pruebas del envío de códigos de acceso (función «codigo» + Resend simulado). Solo contra Supabase LOCAL.
// Uso: igual que facturas.test.js; necesita ANON_KEY en el entorno.
const F = 'http://127.0.0.1:54321/functions/v1', A = 'http://127.0.0.1:54321', M = 'http://127.0.0.1:9911';
const { execSync } = require('child_process');
const sql = (q) => execSync(`psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -At -c "${q.replace(/"/g, '\\"')}"`).toString().trim();
const ANON = process.env.ANON_KEY;
let ok = 0, bad = 0;
const t = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? '✓ ' : '✗ ') + n + (x ? '  [' + x + ']' : '')); };
const ask = (email, crear = true, ip = '1.2.3.4') => fetch(F + '/codigo', { method: 'POST', headers: { apikey: ANON, Authorization: 'Bearer ' + ANON, 'Content-Type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify({ email, crear }) });
const mails = async () => (await (await fetch(M + '/calls')).json()).filter((c) => c.mail).map((c) => c.mail);
const verify = (email, token) => fetch(A + '/auth/v1/verify', { method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'email', email, token }) });
(async () => {
  sql(`delete from otp_requests`);
  await fetch(M + '/mode?m=ok');
  const em = 'nuevo' + Date.now() + '@example.com';
  let r = await ask(em);
  let ms = await mails();
  t('Cuenta nueva: se envía un correo con el código', r.status === 200 && ms.length === 1 && ms[0].to === em, r.status);
  const code = (ms[0]?.subject.match(/^(\d{6,10}) /) || [])[1];
  t('…el código va en el asunto y en el cuerpo', !!code && ms[0].html.includes(code));
  t('…y la cuenta queda creada con su perfil', sql(`select count(*) from profiles where email='${em}'`) === '1');
  let v = await verify(em, '000000');
  t('Un código equivocado no entra', v.status >= 400);
  v = await verify(em, code); const s = await v.json();
  t('El código correcto abre sesión (verifyOtp type email)', v.status === 200 && !!s.access_token, v.status);
  r = await ask(em);
  t('Pedir otro antes de un minuto se frena', r.status === 429 && (await r.json()).error === 'espera_un_minuto');
  sql(`update otp_requests set at = now() - interval '2 minutes'`);
  r = await ask(em); ms = await mails();
  const code2 = (ms.pop()?.subject.match(/^(\d{6,10}) /) || [])[1];
  v = await verify(em, code2);
  t('Cuenta existente: nuevo código y entra (sin crear otra)', r.status === 200 && v.status === 200 && sql(`select count(*) from auth.users where email='${em}'`) === '1');
  await fetch(M + '/mode?m=ok');
  r = await ask('nadie' + Date.now() + '@example.com', false);
  t('Administración (crear=false) con email desconocido: responde igual pero no envía ni crea', r.status === 200 && (await mails()).length === 0);
  sql(`insert into otp_requests (email, ip, at) select 'x'||g||'@e.com', '9.9.9.9', now() from generate_series(1,20) g`);
  r = await ask('otro' + Date.now() + '@example.com', true, '9.9.9.9');
  t('Más de 20 códigos por hora desde la misma IP se frenan', r.status === 429);
  r = await ask('no-es-email');
  t('Email mal escrito se rechaza', r.status === 400);
  let anonCall = false; try { const x = await fetch(A + '/rest/v1/rpc/otp_allow', { method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_email: 'a@b.c', p_ip: 'x' }) }); anonCall = x.ok; } catch (e) {}
  t('El navegador no puede llamar a otp_allow', !anonCall);
  console.log(`\n${ok} correctas, ${bad} fallidas`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
