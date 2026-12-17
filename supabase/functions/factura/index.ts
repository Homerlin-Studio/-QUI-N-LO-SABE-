// Descarga del PDF de una factura desde el servidor. Solo para su dueño o un administrador.
// Usa el enlace del área de cliente de Facturantia (ver_afc_api.php, sin credenciales), siguiendo redirecciones
// y conservando las cookies de sesión (PHPSESSID) que ponga por el camino. Nunca se envía el enlace al navegador.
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

  let url = inv.pdf_ref, cookies: Record<string, string> = {}, res: Response | null = null;
  for (let i = 0; i < 6; i++) {
    res = await fetch(url, { redirect: 'manual', headers: { Cookie: Object.entries(cookies).map(([k, v]) => k + '=' + v).join('; '), 'User-Agent': 'tvshow-facturas' } });
    for (const c of res.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const k = kv.split('=')[0]; cookies[k.trim()] = kv.slice(k.length + 1); }
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) { url = new URL(loc, url).toString(); continue; }
    break;
  }
  if (!res || !res.ok || !/pdf/i.test(res.headers.get('content-type') || '')) {
    console.error('pdf', inv.id, res?.status, res?.headers.get('content-type'));
    return json({ error: 'pdf_no_disponible' }, 502);
  }
  return new Response(res.body, { headers: {
    'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="factura-${String(inv.number || inv.id).replace(/[^\w-]+/g, '_')}.pdf"`,
    'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  } });
});
