// Cuando un pago se confirma: pedido pagado, licencia activa, factura en Facturantia y correo al cliente.
// Es idempotente: si Stripe o PayPal avisan dos veces, no se duplica nada.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { issueInvoice } from './invoicing.ts';
import { button, layout, sendMail } from './mail.ts';
import { esc, SITE } from './util.ts';

export async function fulfill(db: SupabaseClient, orderId: string, providerRef: string | null, paidCents: number | null) {
  const { data: order, error } = await db.from('orders').select('*').eq('id', orderId).maybeSingle();
  if (error || !order) throw new Error('pedido no encontrado: ' + orderId);
  if (providerRef && order.provider_ref && order.provider_ref !== providerRef) throw new Error('referencia de pago distinta para el pedido ' + orderId);
  if (paidCents != null && paidCents < order.amount_cents) throw new Error(`importe pagado ${paidCents} menor que ${order.amount_cents}`);

  // Paso a «pagado» atómico: con avisos simultáneos, solo uno lo consigue (y solo ese manda el correo).
  let firstTime = false;
  if (order.status !== 'paid') {
    const upd: Record<string, unknown> = { status: 'paid', paid_at: new Date().toISOString() };
    if (providerRef && !order.provider_ref) upd.provider_ref = providerRef;
    const { data: won } = await db.from('orders').update(upd).eq('id', orderId).neq('status', 'paid').select('id');
    firstTime = !!won?.length;
    order.status = 'paid';
  }
  if (order.user_id) {
    await db.from('licenses').upsert(
      { user_id: order.user_id, source: order.provider, order_id: order.id, active: true, revoked_at: null, revoked_reason: null },
      { onConflict: 'user_id' });
    if (firstTime) await db.from('access_log').insert({ user_id: order.user_id, kind: 'compra', detail: `${order.provider} #${order.number}` });
  }
  // La factura va aparte: si falla, el cliente ya tiene su licencia y la factura queda para reintentar.
  try { await issueInvoice(db, order.id); } catch (e) { console.error('factura', order.id, e); }
  if (firstTime) await receipt(db, orderId);
  return order;
}

async function receipt(db: SupabaseClient, orderId: string) {
  const { data: o } = await db.from('orders').select('*').eq('id', orderId).single();
  const eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: o.currency }).format(o.amount_cents / 100);
  const body = `<p>¡Gracias por tu compra! Tu licencia de por vida ya está activa.</p>
<p><b>Cómo jugar:</b> abre <b>${esc(SITE().replace(/^https?:\/\//, ''))}/tv</b> en el navegador de la tele, escanea el código QR con este móvil y pulsa «Autorizar». Los concursantes se unen con su móvil, sin cuenta.</p>
${button(SITE() + '/cuenta.html', 'Ir a mi cuenta')}
<p>Pedido nº ${o.number} · ${eur} (IVA incluido)${o.invoice_number ? ` · Factura ${esc(o.invoice_number)}` : ''}</p>
<p>${o.invoice_number ? 'Puedes descargar la factura' : 'La factura estará disponible'} en tu cuenta${o.invoice_number ? '' : ' en cuanto se emita'}.</p>`;
  await sendMail(db, 'compra', o.email, '¡Ya tienes tu concurso! · Licencia activada', layout('Licencia activada', body));
}
