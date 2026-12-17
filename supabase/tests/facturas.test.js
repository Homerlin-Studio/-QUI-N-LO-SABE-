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
  await fetch(M + '/reset'); // el simulador recuerda facturas de ejecuciones anteriores
  sql(`insert into auth.users (id,email,aud,role) values ('aaaaaaaa-0000-0000-0000-000000000001','ana@example.com','authenticated','authenticated'),('aaaaaaaa-0000-0000-0000-000000000002','luis@example.com','authenticated','authenticated') on conflict do nothing`);
  const U = 'aaaaaaaa-0000-0000-0000-000000000001', U2 = 'aaaaaaaa-0000-0000-0000-000000000002';
  sql(`update settings set value='{"enabled":true,"admin_only":false,"prefix":"TV","serie":"T2026/","serie_rect":"R2026/","auid":"111","roi":true,"oss":true}' where key='invoicing'`);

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
  t('…con el identificador TV<n> y la serie configurada', (await calls()).filter((c) => c.xml).every((c) => /^TV\d+$/.test(c.ext) && c.serie === 'T2026/'));

  // 3. Webhook repetido y simultáneo: una sola factura, un solo envío a Facturantia, un solo correo
  await mode('ok'); o = newOrder(U);
  await Promise.all([hook(o.sess), hook(o.sess), hook(o.sess)]);
  await hook(o.sess);
  const cs = (await calls()).filter((c) => c.ext === sql(`select external_id from invoices where order_id='${o.id}'`));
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
  t('…y ni el webhook repetido ni la reconciliación la reemiten', (await calls()).filter((c) => c.xml).length === 0);
  t('…la reconciliación la consulta en Facturantia, pero con el intento tan reciente la deja incierta', (await calls()).some((c) => c.consulta) && sql(`select status from invoices where order_id='${o.id}'`) === 'incierta');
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

  // 11. Ventas fuera de España: tratamiento fiscal según país, tipo de cliente, VIES, ROI y OSS
  const BILLX = (country, extra = {}) => JSON.stringify({ ...JSON.parse(BILL), bill_country: country, bill_doc_type: 'otro', bill_doc: 'X1234567', bill_province: 'Région', bill_zip: '75001', ...extra });
  const last = async () => (await calls()).filter((c) => c.xml).pop() || {};
  const inv = (id, f) => sql(`select ${f} from invoices where order_id='${id}'`);
  // 11a. Particular en Francia con OSS
  await mode('ok'); o = newOrder(U, BILLX('FRA')); await hook(o.sess);
  let x = (await last()).xml || '';
  t('Particular en Francia: OSS, sin IVA español', inv(o.id, "status||'|'||tax_treatment||'|'||base_cents||'+'||tax_cents") === 'emitida|ue_oss|1995+0');
  t('…con el IVA francés guardado aparte (20 %: 1663 + 332)', inv(o.id, "dest_country||'|'||dest_vat_rate||'|'||dest_base_cents||'+'||dest_tax_cents") === 'FRA|20|1663+332');
  t('…XML: clave 17, N2, sin impuestos repercutidos, justificación y residencia U', /<clave_regimen>17<\/clave_regimen>\s*<tipo>N2<\/tipo>\s*<justificacion>.+<\/justificacion>/.test(x) && !x.includes('<impuestos_repercutidos>') && x.includes('<tipo_residencia>U</tipo_residencia>') && x.includes('<tipo_documento>04</tipo_documento>') && x.includes('<total_a_pagar>19.95</total_a_pagar>') && x.includes('IVA de FRA al 20% incluido en el precio'));
  t('…persona física con nombre y apellidos separados, literal legal al final', x.includes('<nombre>Ana</nombre>') && x.includes('<apellidos>López</apellidos>') && /<\/forma_pago>\s*<literales_legales>/.test(x));
  // 11b. Empresa alemana con NIF-IVA válido en VIES y ROI
  o = newOrder(U, BILLX('DEU', { bill_type: 'J', bill_name: 'Test GmbH', bill_vat_eu: 'DE123456789' })); await hook(o.sess);
  x = (await last()).xml || '';
  const vq = (await calls()).filter((c) => c.vies).pop();
  t('Empresa alemana con NIF-IVA válido: consulta VIES con DE + número', vq && vq.vies.countryCode === 'DE' && vq.vies.vatNumber === '123456789');
  t('…inversión del sujeto pasivo, IVA 0 %', inv(o.id, "status||'|'||tax_treatment||'|'||base_cents||'+'||tax_cents||'|'||vies_valid") === 'emitida|ue_b2b|1995+0|true');
  t('…XML: clave 01, S2, impuesto al 0 % y NIF-IVA (tipo 02)', /<clave_regimen>01<\/clave_regimen>\s*<tipo>S2<\/tipo>/.test(x) && /<porcentaje>0<\/porcentaje>\s*<base_imponible>19.95<\/base_imponible>\s*<importe>0.00<\/importe>/.test(x) && x.includes('<tipo_documento>02</tipo_documento>') && x.includes('<numero_documento>DE123456789</numero_documento>') && x.includes('<nombre_comercial>Test GmbH</nombre_comercial>') && !x.includes('<apellidos>'));
  // 11c. Empresa con NIF-IVA no válido en VIES: se trata como particular (OSS)
  o = newOrder(U, BILLX('ITA', { bill_type: 'J', bill_name: 'Test Srl', bill_vat_eu: 'IT99999999999' })); await hook(o.sess);
  t('Empresa italiana con NIF-IVA no válido: OSS al 22 %', inv(o.id, "tax_treatment||'|'||vies_valid||'|'||dest_vat_rate") === 'ue_oss|false|22');
  // 11d. VIES caído: no se emite (no se adivina), queda para reintentar
  o = newOrder(U, BILLX('NLD', { bill_type: 'J', bill_name: 'Test BV', bill_vat_eu: 'CAIDO' })); await hook(o.sess);
  t('VIES no disponible: no se emite y queda anotado', inv(o.id, "status||'|'||coalesce(last_error,'')").match(/^(pendiente|error)\|.*VIES/) !== null, inv(o.id, "status||'|'||coalesce(last_error,'')"));
  t('…pero la licencia se entrega igual', sql(`select status from orders where id='${o.id}'`) === 'paid');
  // 11e. Fuera de la UE
  o = newOrder(U, BILLX('USA')); await hook(o.sess);
  x = (await last()).xml || '';
  t('Cliente en Estados Unidos: no sujeta, base = total', inv(o.id, "status||'|'||tax_treatment||'|'||base_cents||'+'||tax_cents") === 'emitida|fuera_ue|1995+0');
  t('…XML: clave 01, N2, sin impuestos, residencia E', /<clave_regimen>01<\/clave_regimen>\s*<tipo>N2<\/tipo>/.test(x) && !x.includes('<impuestos_repercutidos>') && x.includes('<tipo_residencia>E</tipo_residencia>') && x.includes('<codigo_pais>USA</codigo_pais>'));
  // 11f. Canarias = España al 21 %
  o = newOrder(U, BILL.replace('"28013"', '"35001"').replace('"Madrid","bill_province":"Madrid"', '"Las Palmas","bill_province":"Las Palmas"')); await hook(o.sess);
  t('Canarias se factura como España al 21 %', inv(o.id, "tax_treatment||'|'||tax_cents") === 'nacional|346');
  // 11g. Sin OSS, particular UE lleva IVA español
  sql(`update settings set value=value||'{"oss":false}' where key='invoicing'`);
  o = newOrder(U, BILLX('PRT')); await hook(o.sess);
  t('Sin alta en OSS, particular de Portugal lleva IVA español', inv(o.id, "tax_treatment||'|'||tax_cents||'|'||dest_country") === 'nacional|346|PRT');
  sql(`update settings set value=value||'{"oss":true}' where key='invoicing'`);

  // 12. Emisión interrumpida (bloqueo caducado) → incierta
  o = newOrder(U); sql(`update settings set value=value||'{"enabled":false}' where key='invoicing'`); await hook(o.sess);
  sql(`update settings set value=value||'{"enabled":true}' where key='invoicing'`);
  sql(`select invoice_prepare('${o.id}')`);
  sql(`update invoices set status='emitiendo', locked_until=now()-interval '1 minute' where order_id='${o.id}'`);
  await mode('ok'); await fetch(F + '/cron-check', { method: 'POST', headers: { 'x-cron-secret': 'cron123' } });
  t('Emisión interrumpida: se comprueba en Facturantia, no existe, y se emite una sola vez', sql(`select status from invoices where order_id='${o.id}'`) === 'emitida' && (await calls()).filter((c) => c.xml && c.ext === sql(`select external_id from invoices where order_id='${o.id}'`)).length === 1 && sql(`select count(*) from invoice_attempts where invoice_id=(select id from invoices where order_id='${o.id}') and message like 'comprobada%'`) === '1');

  // 12b. Rectificativas y PDF desde el panel (administrador con sesión real)
  const SR = process.env.SERVICE_ROLE_KEY, ANON = process.env.ANON_KEY, A = 'http://127.0.0.1:54321';
  const mkUser = async (email, pw) => { await fetch(A + '/auth/v1/admin/users', { method: 'POST', headers: { apikey: SR, Authorization: 'Bearer ' + SR, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: pw, email_confirm: true }) });
    const r = await (await fetch(A + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: pw }) })).json(); return r.access_token; };
  const tokA = await mkUser('info@homerlin.com', 'Prueba-Admin-123'), tokB = await mkUser('otro@example.com', 'Prueba-Otro-123');
  const call = (tok, path, body) => fetch(F + path, { method: 'POST', headers: { apikey: ANON, Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const rpcA = async (name, args) => { const r = await fetch(A + '/rest/v1/rpc/' + name, { method: 'POST', headers: { apikey: ANON, Authorization: 'Bearer ' + tokA, 'Content-Type': 'application/json' }, body: JSON.stringify(args) }); const tx = await r.text(); const d = tx ? JSON.parse(tx) : null; if (!r.ok) throw new Error(d && d.message); return d; };
  o = newOrder(U); await hook(o.sess);
  const orig = inv(o.id, 'id'), origNum = inv(o.id, 'number');
  const key = crypto.randomUUID();
  const rid = await rpcA('admin_create_rectificativa', { p_original: orig, p_amount_cents: 1000, p_motivo: '16', p_reason: 'Devolución parcial', p_key: key });
  const rid2 = await rpcA('admin_create_rectificativa', { p_original: orig, p_amount_cents: 1000, p_motivo: '16', p_reason: 'Devolución parcial', p_key: key });
  t('Rectificativa: repetir la misma petición no crea otra', rid === rid2 && sql(`select count(*) from invoices where original_id='${orig}'`) === '1');
  let er = await (await call(tokA, '/admin', { action: 'emit_rect', id: rid })).json();
  x = (await last()).xml || '';
  t('…se emite enlazada a la original', er.ok === true && sql(`select status||'|'||external_id||'|'||total_cents||'|'||base_cents||'+'||tax_cents from invoices where id='${rid}'`) === `emitida|TV${+inv(o.id, "max(substr(external_id,3)::int)")}|-1000|-827+-173`);
  t('…XML: R1, serie rectificativa, importes negativos y datos de la original', x.includes('<tipo_factura>R1</tipo_factura>') && x.includes('<serie_factura>R2026/</serie_factura>') && x.includes('<factura_rectificativa>1</factura_rectificativa>') && x.includes(`<factura_rectificativa_numero>${origNum}</factura_rectificativa_numero>`) && x.includes('<factura_rectificativa_motivo_codigo>16</factura_rectificativa_motivo_codigo>') && x.includes('<total_a_pagar>-10.00</total_a_pagar>'));
  await mode('ok'); er = await (await call(tokA, '/admin', { action: 'emit_rect', id: rid })).json();
  t('…volver a emitirla no llama otra vez a Facturantia', (await calls()).length === 0 && er.ok !== true, JSON.stringify(er));
  let over = ''; try { await rpcA('admin_create_rectificativa', { p_original: orig, p_amount_cents: 1000, p_motivo: '16', p_reason: 'x', p_key: crypto.randomUUID() }); } catch (e) { over = e.message; }
  t('…no se puede devolver más que la original (10,00 + 10,00 > 19,95)', over === 'supera_importe_original', over);
  let notAdm = false; try { const r = await fetch(A + '/rest/v1/rpc/admin_create_rectificativa', { method: 'POST', headers: { apikey: ANON, Authorization: 'Bearer ' + tokB, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_original: orig, p_amount_cents: 1, p_motivo: '16', p_reason: 'x', p_key: 'k' }) }); notAdm = !r.ok; } catch (e) { notAdm = true; }
  t('…un cliente no puede crear rectificativas', notAdm);
  // PDF por el servidor: sigue la redirección con la cookie de sesión; nunca devuelve el enlace
  await mode('ok');
  let pr = await call(tokA, '/factura', { id: orig });
  const body = await pr.text();
  t('PDF: se guarda el enlace de descarga directa de Facturantia y el servidor lo descarga', /\/API\/descargas\.php\?enlace=E/.test(sql(`select pdf_ref from invoices where id='${orig}'`)) && pr.status === 200 && pr.headers.get('content-type') === 'application/pdf' && body === '%PDF-1.4 directo');
  // Respaldo: enlace predictivo del área de clientes (auid) con PHPSESSID
  sql(`update invoices set pdf_ref='http://172.18.0.1:9911/ver_afc_api.php?auid=111&aen=E&aej=2026&aeid=' || external_id || '&acn=12345678Z' where id='${orig}'`);
  await mode('ok'); pr = await call(tokA, '/factura', { id: orig }); const body2 = await pr.text();
  const pl = (await calls()).find((c) => c.pdfLink) || {};
  t('PDF por el área de clientes (redirección, PHPSESSID, get_factura_cliente_pdf) también funciona', pr.status === 200 && body2.startsWith('%PDF-1.4 simulado'));
  t('…con el enlace predictivo: aeid = external_id, acn = documento, auid y ejercicio', pl.pdfLink && pl.pdfLink.aeid === sql(`select external_id from invoices where id='${orig}'`) && pl.pdfLink.acn === '12345678Z' && pl.pdfLink.auid === '111' && /^\d{4}$/.test(pl.pdfLink.aej), JSON.stringify(pl));
  pr = await call(tokB, '/factura', { id: orig });
  t('…otro usuario no puede descargarlo', pr.status === 404);
  sql(`update invoices set pdf_ref='https://otro-sitio.example/ver_afc_api.php?x=1' where id='${orig}'`);
  pr = await call(tokA, '/factura', { id: orig });
  t('…un enlace fuera de Facturantia se rechaza sin filtrar nada', pr.status === 502 && !(await pr.text()).includes('otro-sitio'));

  // 12b2. Timeout pero la factura SÍ se creó: la reconciliación la encuentra y guarda su número
  await mode('lost'); o = newOrder(U); await hook(o.sess);
  t('Timeout con factura creada: queda incierta', inv(o.id, 'status') === 'incierta');
  await mode('ok'); await fetch(F + '/cron-check', { method: 'POST', headers: { 'x-cron-secret': 'cron123' } });
  t('…la revisión la consulta y la marca emitida con su número, PDF y estado AEAT, sin reemitir', inv(o.id, "status||'|'||aeat_status") === 'emitida|aceptada' && /^T2026\//.test(inv(o.id, 'number')) && /descargas/.test(inv(o.id, 'pdf_ref')) && (await calls()).filter((c) => c.xml).length === 0 && sql(`select invoice_number from orders where id='${o.id}'`) === inv(o.id, 'number'));
  // Timeout sin factura: tras 10 minutos, Facturantia confirma que no existe → se reintenta y se emite
  await mode('timeout'); o = newOrder(U); await hook(o.sess);
  sql(`update invoice_attempts set at = now() - interval '15 minutes' where invoice_id = (select id from invoices where order_id='${o.id}')`);
  await mode('ok'); await fetch(F + '/cron-check', { method: 'POST', headers: { 'x-cron-secret': 'cron123' } });
  t('Timeout sin factura: confirmado que no existe, se reintenta y queda emitida', inv(o.id, 'status') === 'emitida' && (await calls()).filter((c) => c.xml && c.ext === inv(o.id, 'external_id')).length === 1, inv(o.id, 'external_id') + ' ' + JSON.stringify((await calls()).map((c) => (c.xml ? 'xml:' : '') + (c.ext || c.consulta || Object.keys(c)[0]))) + ' ' + sql(`select string_agg(outcome||':'||coalesce(message,''), ' / ' order by at) from invoice_attempts where invoice_id=(select id from invoices where order_id='${o.id}')`));
  // Reintento manual de una que ya existía: «Duplicate entry» con facturas_existentes → se adopta el número
  await mode('lost'); o = newOrder(U); await hook(o.sess);
  const lid = inv(o.id, 'id');
  await rpcA('admin_invoice_resolve', { p_id: lid, p_exists: false });
  await mode('ok'); er = await (await call(tokA, '/admin', { action: 'retry_invoice', id: o.id })).json();
  t('«Duplicate entry» con número: se adopta la factura existente en vez de duplicarla', er.ok === true && inv(o.id, 'status') === 'emitida' && /^T2026\//.test(inv(o.id, 'number')), JSON.stringify(er));

  // 12c. «Duplicate entry» sin número: incierta (revisión manual), nunca otra emisión
  await mode('dup'); o = newOrder(U); await hook(o.sess);
  t('«Duplicate entry» de Facturantia deja la factura «incierta»', inv(o.id, 'status') === 'incierta');
  // 12d. Rechazada por Hacienda → se reemite con los datos actuales y la original queda sustituida
  await mode('rechazada'); o = newOrder(U); await hook(o.sess);
  const rej = inv(o.id, 'id');
  t('Factura rechazada por Hacienda queda marcada', inv(o.id, "status||'|'||aeat_status") === 'emitida|rechazada');
  await mode('ok');
  const nid = await rpcA('admin_reissue_invoice', { p_id: rej, p_key: 'reemision-' + rej });
  const again = await rpcA('admin_reissue_invoice', { p_id: rej, p_key: 'reemision-' + rej });
  er = await (await call(tokA, '/admin', { action: 'retry_invoice', id: o.id })).json();
  t('…«Reemitir» crea una sola factura nueva y la emite', nid === again && er.ok === true && sql(`select status||'|'||aeat_status from invoices where id='${nid}'`) === 'emitida|aceptada' && (await calls()).filter((c) => c.xml).length === 1, JSON.stringify(er));
  t('…la original queda sustituida y el pedido apunta a la nueva', sql(`select superseded_by from invoices where id='${rej}'`) === nid && sql(`select invoice_number from orders where id='${o.id}'`) === sql(`select number from invoices where id='${nid}'`));
  let twice = ''; try { await rpcA('admin_reissue_invoice', { p_id: rej, p_key: 'otra' }); } catch (e) { twice = e.message; }
  t('…y no se puede reemitir dos veces', twice === 'no_reemitible', twice);
  const mineA = JSON.parse(sql(`set role authenticated; select set_config('request.jwt.claims','{"sub":"${U}","role":"authenticated"}',false); select my_invoices()`).split('\n').pop());
  t('…el cliente solo ve la vigente', !mineA.some((i) => i.id === rej) && mineA.some((i) => i.id === nid));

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
