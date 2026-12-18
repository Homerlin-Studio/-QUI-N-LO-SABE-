// Aviso de Stripe cuando se completa un pago. Se comprueba la firma con STRIPE_WEBHOOK_SECRET.
// En Stripe: Desarrolladores → Webhooks → añadir destino con esta URL y los eventos
// checkout.session.completed y checkout.session.async_payment_succeeded.
import { admin, env, json, secret as getSecret, STRIPE_API } from '../_shared/util.ts';
import { fulfill } from '../_shared/fulfill.ts';

async function verify(payload: string, header: string, secret: string) {
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=') as [string, string]).filter((p) => p[0] !== 'v1'));
  const sigs = header.split(',').filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));
  const t = parts.t;
  if (!secret || !t || !sigs.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 600) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${payload}`)));
  const hex = Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');
  return sigs.some((s) => s.length === hex.length && [...s].reduce((acc, c, i) => acc | (c.charCodeAt(0) ^ hex.charCodeAt(i)), 0) === 0);
}

Deno.serve(async (req) => {
  const payload = await req.text();
  if (!(await verify(payload, req.headers.get('stripe-signature') || '', await getSecret('STRIPE_WEBHOOK_SECRET')))) return json({ error: 'firma' }, 400);
  const ev = JSON.parse(payload);
  const s = ev.data?.object;
  try {
    const db = admin();
    // Pagos de otras aplicaciones de la misma cuenta de Stripe: se ignoran (ni licencia ni factura).
    if (ev.type.startsWith('checkout.session.') && s?.metadata?.app !== 'tvshow-quien') return json({ received: true, ignored: 'otra_app' });
    const orderId = s?.metadata?.order_id;
    if (ev.type === 'checkout.session.completed' || ev.type === 'checkout.session.async_payment_succeeded') {
      if (s.payment_status === 'paid' && orderId) await fulfill(db, orderId, s.id, s.amount_total);
    } else if (ev.type === 'checkout.session.expired' || ev.type === 'checkout.session.async_payment_failed') {
      if (orderId) await db.from('orders').update({ status: ev.type.endsWith('expired') ? 'cancelled' : 'failed' }).eq('id', orderId).eq('status', 'pending');
    } else if (ev.type === 'charge.refunded') {
      const pi = s.payment_intent;
      const r = await fetch(STRIPE_API() + '/v1/checkout/sessions?payment_intent=' + encodeURIComponent(pi), { headers: { Authorization: 'Bearer ' + env('STRIPE_SECRET_KEY') } });
      const sess = (await r.json()).data?.[0];
      if (sess?.metadata?.app !== 'tvshow-quien') return json({ received: true, ignored: 'otra_app' });
      const oid = sess?.metadata?.order_id;
      if (oid && s.refunded) {
        const { data: o } = await db.from('orders').update({ status: 'refunded' }).eq('id', oid).select('user_id').single();
        if (o?.user_id) await db.from('licenses').update({ active: false, revoked_at: new Date().toISOString(), revoked_reason: 'reembolso' }).eq('user_id', o.user_id).eq('order_id', oid);
      }
    }
    return json({ received: true });
  } catch (e) {
    console.error(e);
    return json({ error: 'interno' }, 500); // Stripe reintentará
  }
});
