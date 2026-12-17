// Reconciliación (la lanza la revisión diaria): recupera cobros cuyo aviso no llegó y facturas que faltan.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { fulfill } from './fulfill.ts';
import { issueInvoice } from './invoicing.ts';
import { paypalCapture, paypalGet } from './paypal.ts';
import { env, STRIPE_API } from './util.ts';

export async function reconcile(db: SupabaseClient) {
  const out = { pagos_recuperados: 0, cancelados: 0, facturas: 0, inciertas_por_bloqueo: 0, errores: [] as string[] };

  // 1) Una emisión que se quedó a medias (proceso cortado) pudo llegar a Facturantia: pasa a «incierta».
  const { data: stale } = await db.from('invoices').update({ status: 'incierta', last_error: 'emisión interrumpida: comprobar en Facturantia', locked_until: null })
    .eq('status', 'emitiendo').lt('locked_until', new Date().toISOString()).select('id');
  out.inciertas_por_bloqueo = stale?.length || 0;

  // 2) Pedidos pendientes de los últimos 3 días: se pregunta al proveedor si están cobrados.
  const since = new Date(Date.now() - 3 * 86400e3).toISOString(), before = new Date(Date.now() - 15 * 60e3).toISOString();
  const { data: pend } = await db.from('orders').select('id, provider, provider_ref, created_at').eq('status', 'pending').gt('created_at', since).lt('created_at', before).not('provider_ref', 'is', null).limit(100);
  for (const o of pend || []) {
    try {
      if (o.provider === 'stripe' && env('STRIPE_SECRET_KEY')) {
        const r = await fetch(STRIPE_API() + '/v1/checkout/sessions/' + encodeURIComponent(o.provider_ref), { headers: { Authorization: 'Bearer ' + env('STRIPE_SECRET_KEY') } });
        const s = await r.json();
        if (!r.ok || s.metadata?.app !== 'tvshow-quien' || s.metadata?.order_id !== o.id) continue;
        if (s.payment_status === 'paid') { await fulfill(db, o.id, s.id, s.amount_total); out.pagos_recuperados++; }
        else if (s.status === 'expired') { await db.from('orders').update({ status: 'cancelled' }).eq('id', o.id).eq('status', 'pending'); out.cancelados++; }
      } else if (o.provider === 'paypal' && env('PAYPAL_CLIENT_ID')) {
        const p = await paypalGet(o.provider_ref);
        const unit = p.purchase_units?.[0];
        if ((unit?.custom_id || unit?.reference_id) !== o.id) continue;
        if (p.status === 'APPROVED' || p.status === 'COMPLETED') {
          const cap = await paypalCapture(o.provider_ref);
          await fulfill(db, o.id, o.provider_ref, cap.cents); out.pagos_recuperados++;
        } else if (p.status === 'VOIDED') { await db.from('orders').update({ status: 'cancelled' }).eq('id', o.id).eq('status', 'pending'); out.cancelados++; }
      }
    } catch (e) { out.errores.push(`pedido ${o.id}: ${String((e as Error).message || e).slice(0, 150)}`); }
  }

  // 3) Cobros confirmados sin factura emitida (incluye pedidos antiguos): se reintenta, como mucho 5 veces cada una.
  const { data: paid } = await db.from('orders').select('id, invoices(status, attempts, kind)').eq('status', 'paid').gt('paid_at', new Date(Date.now() - 90 * 86400e3).toISOString()).limit(200);
  for (const o of paid || []) {
    const inv = (o.invoices as any[] || []).find((i) => i.kind === 'ordinaria');
    if (inv && (inv.status === 'emitida' || inv.status === 'incierta' || inv.status === 'anulada' || inv.attempts >= 5)) continue;
    try { const r = await issueInvoice(db, o.id); if (r.status === 'emitida') out.facturas++; }
    catch (e) { out.errores.push(`factura ${o.id}: ${String((e as Error).message || e).slice(0, 150)}`); }
  }
  return out;
}
