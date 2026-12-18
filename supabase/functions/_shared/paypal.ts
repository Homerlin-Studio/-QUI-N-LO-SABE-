// PayPal Orders v2 (redirección): se crea el pedido, el cliente lo aprueba en PayPal y al volver se captura.
import { env } from './util.ts';

const base = () => (env('PAYPAL_MODE', 'live') === 'sandbox' ? 'https://api-m.sandbox.paypal.com' : 'https://api-m.paypal.com');

async function token() {
  const r = await fetch(base() + '/v1/oauth2/token', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + btoa(env('PAYPAL_CLIENT_ID') + ':' + env('PAYPAL_SECRET')), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
  });
  const d = await r.json();
  if (!r.ok) throw new Error('paypal token: ' + JSON.stringify(d));
  return d.access_token as string;
}

export async function paypalCreate(o: { orderId: string; number: number; cents: number; currency: string; product: string; back: string }) {
  const r = await fetch(base() + '/v2/checkout/orders', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + (await token()), 'Content-Type': 'application/json', 'PayPal-Request-Id': o.orderId },
    body: JSON.stringify({
      intent: 'CAPTURE',
      purchase_units: [{
        reference_id: o.orderId, custom_id: o.orderId, invoice_id: 'TVS-' + o.number,
        description: o.product.slice(0, 127),
        amount: { currency_code: o.currency, value: (o.cents / 100).toFixed(2) },
      }],
      payment_source: { paypal: { experience_context: {
        brand_name: 'tvshow.es', locale: 'es-ES', landing_page: 'LOGIN', shipping_preference: 'NO_SHIPPING', user_action: 'PAY_NOW',
        return_url: `${o.back}?paypal=ok&pedido=${o.orderId}`, cancel_url: `${o.back}?pago=cancelado`,
      } } },
    }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error('paypal create: ' + JSON.stringify(d));
  const link = (d.links || []).find((l: { rel: string }) => l.rel === 'payer-action' || l.rel === 'approve');
  return { id: d.id as string, approveUrl: link?.href as string };
}

// Captura el pago. Devuelve el importe cobrado en céntimos y el id de la captura, o lanza un error.
export async function paypalCapture(paypalOrderId: string) {
  const t = await token();
  let r = await fetch(`${base()}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`, {
    method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json', 'PayPal-Request-Id': 'cap-' + paypalOrderId },
  });
  let d = await r.json();
  if (!r.ok && d?.details?.[0]?.issue === 'ORDER_ALREADY_CAPTURED') {
    r = await fetch(`${base()}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}`, { headers: { Authorization: 'Bearer ' + t } });
    d = await r.json();
  }
  if (!r.ok) throw new Error('paypal capture: ' + JSON.stringify(d));
  const unit = d.purchase_units?.[0];
  const cap = unit?.payments?.captures?.[0];
  if (d.status !== 'COMPLETED' || !cap || cap.status !== 'COMPLETED') throw new Error('paypal no completado: ' + (cap?.status || d.status));
  return { orderId: (unit.custom_id || unit.reference_id) as string, cents: Math.round(parseFloat(cap.amount.value) * 100), captureId: cap.id as string };
}

// Estado de un pedido de PayPal (para la reconciliación).
export async function paypalGet(paypalOrderId: string) {
  const r = await fetch(`${base()}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}`, { headers: { Authorization: 'Bearer ' + (await token()) } });
  if (!r.ok) throw new Error('paypal get ' + r.status);
  return await r.json();
}
