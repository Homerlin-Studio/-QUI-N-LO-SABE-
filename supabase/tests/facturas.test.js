// Pruebas de facturación contra Supabase local + Facturantia/Stripe simulados. No hace cobros ni facturas reales.
// Uso: supabase start; node supabase/tests/mock-facturantia-stripe.js &; supabase functions serve --no-verify-jwt --env-file supabase/tests/test.env;
//      node supabase/tests/facturas.test.js   (borra y crea datos de prueba: solo contra la base LOCAL)
const { execSync } = require('child_process');
const crypto = require('crypto');
const F = 'http://127.0.0.1:54321/functions/v1', M = 'http://127.0.0.1:9911';
const sql = (q) => execSync(`psql "${process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'}" -At -c "${q.replace(/"/g, '\\"')}"`).toString().trim();
const mode = (m) => fetch(M + '/mode?m=' + m);
const calls = async () => (await fetch(M + '/calls')).json();
let ok = 0, bad = 0;
const t = (name, cond, extra = '') => { cond ? ok++ : bad++; console.log((cond ? '✓ ' : '✗ ') + name + (extra ? '  [' + extra + ']' : '')); };
function sign(p) { const ts = Math.floor(Date.now() / 1000); return 't=' + ts + ',v1=' + crypto.createHmac('sha256', 'whsec_test').update(ts + '.' + p).digest('hex'); }
async function hook(sess) { const p = JSON.stringify({ type: 'checkout.session.completed', data: { object: sess } }); const r = await fetch(F + '/stripe-webhook', { method: 'POST', headers: { 'stripe-signature': sign(p) }, body: p }); return r.json(); }
const BILL = `{"bill_type":"F","bill_name":"Ana López","bill_doc_type":"nif","bill_doc":"12345678Z","bill_address":"C/ Mayor 1","bill_zip":"28013","bill_city":"Madrid","bill_province":"Madrid","bill_country":"ESP"}`;
let n = 0;
function newOrder(user, billing = BILL) {
  n++; const ref = 'cs_test_' + Date.now() + '_' + n;
  const id = sql(`insert into orders (user_id,email,provider,provider_ref,amount_cents,billing) values ('${user}','ana@example.com','stripe','${ref}',1995,'${billing}') returning id`).split('\n')[0];
  return { id, ref, sess: { id: ref, payment_status: 'paid', amount_total: 1995, metadata: { order_id: id, app: 'tvshow-quien' } } };
}
(async () => {
  sql(`insert into auth.users (id,email,aud,role) values ('aaaaaaaa-0000-0000-0000-000000000001','ana@example.com','authenticated','authenticated'),('aaaaaaaa-0000-0000-0000-000000000002','luis@example.com','authenticated','authenticated') on conflict do nothing`);
  const U = 'aaaaaaaa-0000-0000-0000-000000000001', U2 = 'aaaaaaaa-0000-0000-0000-000000000002';
  sql(`update settings set value='{"enabled":true,"admin_only":false,"prefix":"Q","serie":"T2026/","serie_rect":"R2026/","auid":"111","roi":true,"oss":true}' where key='invoicing'`);

  // 1. Fallo de Facturantia: la licencia se entrega igual
  await mode('error'); sql(`delete from licenses`);
  let o = newOrder(U); await hook(o.sess);
  t('Fallo de Facturantia no bloquea la licencia', sql(`select active from licenses where user_id='${U}'`) === 't');
  t('…y la factura queda en error con el motivo', sql(`select status||'|'||last_error from invoices where order_id='${o.id}'`).startsWith('error|NIF no válido'));
  t('…y el pedido queda pagado', sql(`select status from orders where id='${o.id}'`) === 'paid');

  // 2. Reintento posterior (Facturantia ya funciona): se emite una vez
  await mode('ok');
  let r = await (await fetch(F + '/cron-check', { method: 'POST', headers: { 'x-cron-secret': 'cron123' } })).json();
  t('Reconciliación emite la factura que falló', sql(`select status from invoices where order_id='${o.id}'`) === 'emitida', JSON.stringify(r.reconcile));
  t('…con el identificador Q-<pedido> y la serie configurada', (await calls()).every((c) => c.ext.startsWith('Q-') && c.serie === 'T2026/'));

  // 3. Webhook repetido y simultáneo: una sola factura, un solo envío a Facturantia, un solo correo
  await mode('ok'); o = newOrder(U);
  await Promise.all([hook(o.sess), hook(o.sess), hook(o.sess)]);
  await hook(o.sess);
  const cs = (await calls()).filter((c) => c.ext === 'Q-' + sql(`select number from orders where id='${o.id}'`));
  t('Webhooks repetidos y simultáneos: una sola llamada a Facturantia', cs.length === 1, cs.length + ' llamadas');
  t('…una sola factura', sql(`select count(*) from invoices where order_id='${o.id}'`) === '1');
  t('…un solo correo de compra', sql(`select count(*) from email_log where kind='compra'`) === '2');

  // 4. Importes: base + IVA = total cobrado
  t('Importes cuadran al céntimo (1995 = 1649 + 346)', sql(`select base_cents||'+'||tax_cents||'='||total_cents from invoices where order_id='${o.id}'`) === '1649+346=1995');
  t('…y el XML lleva 16.49 y 19.95', cs[0] && cs[0].base === '16.49' && cs[0].total === '19.95');

  // 5. Timeout: queda incierta y NO se reemite ni con reintentos
  await mode('timeout'); o = newOrder(U); await hook(o.sess);
  t('Timeout deja la factura «incierta»', sql(`select status from invoices where order_id='${o.id}'`) === 'incierta');
  await mode('ok');
  await hook(o.sess); await fetch(F + '/cron-check', { method: 'POST', headers: { 'x-cron-secret': 'cron123' } });
  t('…y ni el webhook repetido ni la reconciliación la reemiten', (await calls()).length === 0);
  await mode('500'); o = newOrder(U); await hook(o.sess);
  t('Error 500 también queda «incierta»', sql(`select status from invoices where order_id='${o.id}'`) === 'incierta');

  // 6. Webhook perdido: la reconciliación pregunta a Stripe y entrega
  await mode('ok'); sql(`delete from licenses where user_id='${U2}'`);
  o = newOrder(U2); sql(`update orders set created_at=now()-interval '20 minutes' where id='${o.id}'`);
  await fetch(M + '/stripe-set', { method: 'POST', body: JSON.stringify({ ...o.sess, status: 'complete' }) });
  r = await (await fetch(F + '/cron-check', { method: 'POST', headers: { 'x-cron-secret': 'cron123' } })).json();
  t('Reconciliación recupera un webhook perdido (licencia + factura)', sql(`select active from licenses where user_id='${U2}'`) === 't' && sql(`select status from invoices where order_id='${o.id}'`) === 'emitida', JSON.stringify(r.reconcile));

  // 7. Pago de otra app en la misma cuenta de Stripe: se ignora
  o = newOrder(U2); const other = { ...o.sess, metadata: { order_id: o.id, app: 'otra-app' } };
  const h = await hook(other);
  t('Pago de otra aplicación se ignora', h.ignored === 'otra_app' && sql(`select status from orders where id='${o.id}'`) === 'pending');

  // 8. Referencia de pago que no coincide con el pedido: no se entrega
  o = newOrder(U2); const fake = { ...o.sess, id: 'cs_otro' };
  await hook(fake);
  t('Sesión de Stripe que no es la del pedido no lo marca pagado', sql(`select status from orders where id='${o.id}'`) === 'pending');

  // 9. Cobro antiguo sin factura (emisión estaba desactivada): se recupera
  sql(`update settings set value=value||'{"enabled":false}' where key='invoicing'`);
  o = newOrder(U); await hook(o.sess);
  t('Con la emisión desactivada no se crea factura', sql(`select count(*) from invoices where order_id='${o.id}'`) === '0');
  sql(`update settings set value=value||'{"enabled":true}' where key='invoicing'`);
  await fetch(F + '/cron-check', { method: 'POST', headers: { 'x-cron-secret': 'cron123' } });
  t('…al activarla, la reconciliación la emite', sql(`select status from invoices where order_id='${o.id}'`) === 'emitida');

  // 10. Solo administradores: las compras de clientes esperan
  sql(`update settings set value=value||'{"admin_only":true}' where key='invoicing'`);
  o = newOrder(U); await hook(o.sess);
  t('Modo solo administradores: la compra de un cliente no se factura sola', sql(`select count(*) from invoices where order_id='${o.id}'`) === '0');
  sql(`update settings set value=value||'{"admin_only":false}' where key='invoicing'`);

  // 11. Venta fuera de España: queda pendiente (tratamiento fiscal aún no activado)
  o = newOrder(U, BILL.replace('"ESP"', '"FRA"')); await hook(o.sess);
  t('Venta a Francia queda pendiente, sin emitir', sql(`select status from invoices where order_id='${o.id}'`) === 'pendiente');

  // 12. Emisión interrumpida (bloqueo caducado) → incierta
  sql(`update invoices set status='emitiendo', locked_until=now()-interval '1 minute' where order_id='${o.id}'`);
  await fetch(F + '/cron-check', { method: 'POST', headers: { 'x-cron-secret': 'cron123' } });
  t('Emisión interrumpida pasa a «incierta»', sql(`select status from invoices where order_id='${o.id}'`) === 'incierta');

  // 13. Permisos: un cliente no ve facturas ajenas ni la tabla
  const asUser = (uid, q) => sql(`set role authenticated; select set_config('request.jwt.claims','{"sub":"${uid}","role":"authenticated"}',false); ${q}`).split('\n').pop();
  const mine = JSON.parse(asUser(U2, 'select my_invoices()'));
  t('Un cliente solo ve sus facturas', mine.length > 0 && mine.length === +sql(`select count(*) from invoices i join orders o on o.id=i.order_id where o.user_id='${U2}'`));
  t('…y no puede leer la tabla de facturas', asUser(U2, 'select count(*) from invoices') === '0');
  let denied = false; try { asUser(U2, "select admin_invoices()"); } catch (e) { denied = true; }
  t('…ni el listado de administración', denied);
  // 14. Base de datos impide dos facturas ordinarias por cobro
  let dup = false; try { sql(`insert into invoices (order_id,payment_ref,external_id,base_cents,tax_cents,total_cents,billing) select order_id,payment_ref,external_id||'x',base_cents,tax_cents,total_cents,billing from invoices limit 1`); } catch (e) { dup = true; }
  t('La base de datos rechaza una segunda factura para el mismo cobro', dup);
  console.log(`\n${ok} correctas, ${bad} fallidas`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
