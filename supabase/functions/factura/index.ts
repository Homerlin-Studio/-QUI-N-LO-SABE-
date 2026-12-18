// Descarga del PDF de una factura desde el servidor. Solo para su dueño o un administrador.
// Sigue el flujo del área de clientes de Facturantia (PHPSESSID) en el servidor: el enlace nunca llega al navegador.
import { downloadPdf } from '../_shared/facturantia.ts';
import { admin, caller, json, preflight } from '../_shared/util.ts';

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre;
  const user = await caller(req);
  if (!user) return json({ error: 'sin_sesion' }, 401);
  const { id } = await req.json().catch(() => ({}));
  const db = admin();
  const { data: inv } = await db.from('invoices').select('id, number, pdf_ref, status, orders(user_id)').eq('id', id).maybeSingle();
  const { data: me } = await db.from('profiles').select('is_admin').eq('id', user.id).single();
  if (!inv || ((inv.orders as any)?.user_id !== user.id && !me?.is_admin)) return json({ error: 'no_encontrada' }, 404);
  if (inv.status !== 'emitida' || !inv.pdf_ref) return json({ error: 'sin_pdf' }, 409);
  try {
    const { bytes } = await downloadPdf(inv.pdf_ref);
    return new Response(bytes, { headers: {
      'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="factura-${String(inv.number || inv.id).replace(/[^\w-]+/g, '_')}.pdf"`,
      'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    } });
  } catch (e) {
    console.error('pdf', inv.id, String((e as Error).message || e));
    return json({ error: 'pdf_no_disponible' }, 502);
  }
});
