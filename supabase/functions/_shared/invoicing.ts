// Emisión de facturas: un paso separado del cobro, idempotente y recuperable.
// - Una sola factura ordinaria por cobro (índice único en la base de datos).
// - invoice_claim reserva la factura de forma atómica: dos peticiones simultáneas no emiten dos veces.
// - Si Facturantia no responde (timeout, 5xx), la factura queda «incierta» y no se reemite sola:
//   hay que comprobarla en Facturantia y resolverla en el panel.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { configured, emitInvoice, pdfLink, Uncertain, type Billing } from './facturantia.ts';
import { env, getSetting } from './util.ts';

export type InvoicingCfg = { enabled?: boolean; admin_only?: boolean; prefix?: string; serie?: string; serie_rect?: string; auid?: string; roi?: boolean; oss?: boolean };

export async function issueInvoice(db: SupabaseClient, orderId: string, opts: { manual?: boolean } = {}) {
  const cfg = await getSetting<InvoicingCfg>(db, 'invoicing');
  if (!cfg.enabled) return { skipped: 'desactivada' };
  if (!configured() || !cfg.serie) return { skipped: 'sin_configurar' };
  const { data: order } = await db.from('orders').select('id, user_id, provider, paid_at, status').eq('id', orderId).single();
  if (!order || order.status !== 'paid') return { skipped: 'no_pagado' };
  if (cfg.admin_only && !opts.manual) {
    const { data: p } = await db.from('profiles').select('is_admin').eq('id', order.user_id).maybeSingle();
    if (!p?.is_admin) return { skipped: 'solo_admin' };
  }
  // Tratamientos que aún no están implementados: no se emiten (quedan pendientes en el panel).
  const { data: prep, error: e1 } = await db.rpc('invoice_prepare', { p_order: orderId });
  if (e1) throw e1;
  const country = String(prep.billing?.bill_country || 'ESP');
  if (country !== 'ESP') {
    await db.from('invoices').update({ last_error: 'Venta fuera de España: tratamiento fiscal pendiente de configurar' }).eq('id', prep.id).eq('status', 'pendiente');
    return { skipped: 'tratamiento_pendiente' };
  }
  const { data: inv, error: e2 } = await db.rpc('invoice_claim', { p_id: prep.id });
  if (e2) throw e2;
  if (!inv?.id) return { status: prep.status, skipped: 'ocupada_o_hecha' };

  const shop = await getSetting<{ productName?: string }>(db, 'shop');
  const b = inv.billing as Billing;
  try {
    const r = await emitInvoice({
      externalId: inv.external_id, serie: inv.serie || cfg.serie!, ejercicio: inv.ejercicio,
      baseCents: inv.base_cents, taxCents: inv.tax_cents, totalCents: inv.total_cents, vatRate: Number(inv.tax_rate),
      concept: shop.productName || '¿Quién lo sabe? · Licencia de por vida', billing: b,
      method: order.provider === 'paypal' ? env('FACTURANTIA_METODO_PAYPAL', 'tarjeta') : env('FACTURANTIA_METODO_STRIPE', 'tarjeta'),
      date: new Date(order.paid_at || Date.now()),
    });
    const pdf = cfg.auid ? pdfLink(cfg.auid, inv.external_id, b.bill_doc, inv.ejercicio) : null;
    await db.rpc('invoice_finish', { p_id: inv.id, p_outcome: 'emitida', p_http: r.status, p_msg: 'ok', p_number: r.number, p_qr: r.qr, p_pdf: pdf });
    return { status: 'emitida', number: r.number };
  } catch (e) {
    const outcome = e instanceof Uncertain ? 'incierta' : 'error';
    await db.rpc('invoice_finish', { p_id: inv.id, p_outcome: outcome, p_http: null, p_msg: String((e as Error).message || e) });
    return { status: outcome, error: String((e as Error).message || e) };
  }
}
