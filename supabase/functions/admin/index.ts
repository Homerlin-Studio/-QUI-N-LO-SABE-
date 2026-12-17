// Acciones del panel que necesitan la clave de servicio: borrar usuarios, reintentar facturas, crear usuarios.
import { admin, caller, json, preflight } from '../_shared/util.ts';
import { invoice } from '../_shared/fulfill.ts';
import { layout, sendMail } from '../_shared/mail.ts';

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre;
  try {
    const user = await caller(req);
    if (!user) return json({ error: 'sin_sesion' }, 401);
    const db = admin();
    const { data: me } = await db.from('profiles').select('is_admin, blocked, email').eq('id', user.id).single();
    if (!me?.is_admin || me.blocked) return json({ error: 'solo_admin' }, 403);
    const body = await req.json().catch(() => ({}));

    switch (body.action) {
      case 'delete_user': {
        if (body.id === user.id) return json({ error: 'no_puedes_borrarte' }, 400);
        const { data: p } = await db.from('profiles').select('email').eq('id', body.id).single();
        if (!p || p.email.toLowerCase() !== String(body.confirm || '').trim().toLowerCase()) return json({ error: 'confirmacion' }, 400);
        // Los pedidos se conservan (obligación fiscal); quedan sin usuario pero con email y datos de facturación.
        const { error } = await db.auth.admin.deleteUser(body.id);
        if (error) throw error;
        console.log('usuario borrado', p.email, 'por', me.email);
        return json({ ok: true });
      }
      case 'create_user': {
        const email = String(body.email || '').trim().toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'email' }, 400);
        const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true });
        if (error) return json({ error: 'existe', detail: error.message }, 409);
        if (body.license) await db.from('licenses').upsert({ user_id: data.user.id, source: 'admin', active: true }, { onConflict: 'user_id' });
        return json({ ok: true, id: data.user.id });
      }
      case 'retry_invoice': {
        const { data: o } = await db.from('orders').select('*').eq('id', body.id).single();
        if (!o || o.status !== 'paid') return json({ error: 'pedido' }, 400);
        if (o.invoice_number) return json({ ok: true, number: o.invoice_number });
        if (body.billing) { o.billing = { ...o.billing, ...body.billing }; await db.from('orders').update({ billing: o.billing }).eq('id', o.id); }
        await invoice(db, o);
        const { data: after } = await db.from('orders').select('invoice_number, invoice_error').eq('id', o.id).single();
        return json({ ok: !!after?.invoice_number, ...after });
      }
      case 'test_email': {
        const ok = await sendMail(db, 'prueba', me.email, 'Prueba de correo de tvshow.es', layout('Prueba de correo', '<p>Si lees esto, el envío de correos funciona.</p>'));
        return json({ ok });
      }
      default:
        return json({ error: 'accion' }, 400);
    }
  } catch (e) {
    console.error(e);
    return json({ error: 'interno', detail: String((e as Error).message || e).slice(0, 200) }, 500);
  }
});
