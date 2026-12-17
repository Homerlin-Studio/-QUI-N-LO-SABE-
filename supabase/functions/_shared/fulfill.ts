// Cuando un pago se confirma: pedido pagado, licencia activa, factura en Facturantia y correo al cliente.
// Es idempotente: si Stripe o PayPal avisan dos veces, no se duplica nada.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { configured, emitInvoice, type Billing } from './facturantia.ts';
import { button, layout, sendMail } from './mail.ts';
import { env, esc, getSetting, SITE } from './util.ts';

export async function fulfill(db: SupabaseClient, orderId: string, providerRef: string | null, paidCents: number | null) {
  const { data: order, error } = await db.from('orders').select('*').eq('id', orderId).maybeSingle();
  if (error || !order) throw new Error('pedido no encontrado: ' + orderId);
  if (paidCents != null && paidCents < order.amount_cents) throw new Error(`importe pagado ${paidCents} menor que ${order.amount_cents}`);

  const firstTime = order.status !== 'paid';
  if (firstTime) {
    const upd: Record<string, unknown> = { status: 'paid', paid_at: new Date().toISOString() };
    if (providerRef && !order.provider_ref) upd.provider_ref = providerRef;
    await db.from('orders').update(upd).eq('id', orderId);
    order.status = 'paid';
  }
  if (order.user_id) {
    await db.from('licenses').upsert(
      { user_id: order.user_id, source: order.provider, order_id: order.id, active: true, revoked_at: null, revoked_reason: null },
      { onConflict: 'user_id' });
    if (firstTime) await db.from('access_log').insert({ user_id: order.user_id, kind: 'compra', detail: `${order.provider} #${order.number}` });
  }
  if (!order.invoice_number) await invoice(db, order);
  if (firstTime) await receipt(db, orderId);
  return order;
}

export async function invoice(db: SupabaseClient, order: Record<string, any>) {
  if (!configured()) { await db.from('orders').update({ invoice_error: 'Facturantia sin configurar' }).eq('id', order.id); return; }
  const shop = await getSetting<{ productName?: string }>(db, 'shop');
  const price = await getSetting<{ vatRate?: number }>(db, 'price');
  try {
    const r = await emitInvoice({
      externalId: 'TVS-' + order.number,
      totalCents: order.amount_cents,
      vatRate: price.vatRate ?? 21,
      concept: shop.productName || '¿Quién lo sabe? · Licencia de por vida',
      billing: { ...(order.billing as Billing), email: order.email },
      method: order.provider === 'paypal' ? env('FACTURANTIA_METODO_PAYPAL', 'tarjeta') : env('FACTURANTIA_METODO_STRIPE', 'tarjeta'),
      date: new Date(order.paid_at || Date.now()),
    });
    await db.from('orders').update({ invoice_number: r.number, invoice_url: r.url, invoice_qr: r.qr, invoice_error: null, invoice_at: new Date().toISOString() }).eq('id', order.id);
    order.invoice_number = r.number; order.invoice_url = r.url;
  } catch (e) {
    console.error('facturantia', e);
    await db.from('orders').update({ invoice_error: String((e as Error).message || e).slice(0, 500) }).eq('id', order.id);
  }
}

async function receipt(db: SupabaseClient, orderId: string) {
  const { data: o } = await db.from('orders').select('*').eq('id', orderId).single();
  const eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: o.currency }).format(o.amount_cents / 100);
  const body = `<p>¡Gracias por tu compra! Tu licencia de por vida ya está activa.</p>
<p><b>Cómo jugar:</b> abre <b>${esc(SITE().replace(/^https?:\/\//, ''))}/tv</b> en el navegador de la tele, escanea el código QR con este móvil y pulsa «Autorizar». Los concursantes se unen con su móvil, sin cuenta.</p>
${button(SITE() + '/cuenta.html', 'Ir a mi cuenta')}
<p>Pedido nº ${o.number} · ${eur} (IVA incluido)${o.invoice_number ? ` · Factura ${esc(o.invoice_number)}` : ''}</p>
${o.invoice_url ? `<p><a style="color:#22e0d0" href="${esc(o.invoice_url)}">Descargar la factura</a></p>` : '<p>La factura estará disponible en tu cuenta en cuanto se emita.</p>'}`;
  await sendMail(db, 'compra', o.email, '¡Ya tienes tu concurso! · Licencia activada', layout('Licencia activada', body));
}
