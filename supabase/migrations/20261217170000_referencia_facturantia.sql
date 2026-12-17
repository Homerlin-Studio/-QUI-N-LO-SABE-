-- Ajustes según el cliente de Facturantia ya verificado con la AEAT en las otras apps del usuario (VIRT y Sketch8):
--  1) external_id = prefijo + número de una secuencia propia (TV1, TV2…), igual en el XML, en la respuesta y en el enlace del PDF.
--  2) Estado en Hacienda (Verifactu) de cada factura, y reemisión de las rechazadas (no se rectifican: se emiten de nuevo).
--  3) Textos legales de la referencia, con el país y el tipo de IVA de destino en el caso OSS.

create sequence if not exists public.invoice_ext_seq;

create or replace function public._invoice_ext_id() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.external_id := coalesce(nullif((select value->>'prefix' from settings where key = 'invoicing'), ''), 'TV') || nextval('public.invoice_ext_seq');
  return new;
end $$;
drop trigger if exists invoices_ext_id on public.invoices;
create trigger invoices_ext_id before insert on public.invoices for each row execute function public._invoice_ext_id();

alter table public.invoices
  add column if not exists aeat_status text,          -- aceptada | aceptada_con_errores | rechazada | desconocido
  add column if not exists superseded_by uuid references public.invoices(id);

-- La factura vigente de un pedido es la ordinaria que no ha sido sustituida por una reemisión.
create or replace function public.invoice_prepare(p_order uuid) returns public.invoices
language plpgsql security definer set search_path = public as $$
declare o orders; cfg jsonb; inv invoices; rate numeric; base int;
begin
  select * into o from orders where id = p_order;
  if not found or o.status <> 'paid' then raise exception 'pedido_no_pagado'; end if;
  select value into cfg from settings where key = 'invoicing';
  rate := coalesce((select (value->>'vatRate')::numeric from settings where key = 'price'), 21);
  base := round(o.amount_cents / (1 + rate / 100));
  if not exists (select 1 from invoices where order_id = o.id and kind = 'ordinaria') then
    insert into invoices (order_id, payment_ref, external_id, currency, base_cents, tax_cents, total_cents, tax_rate, billing, ejercicio, serie)
    values (o.id, o.provider || ':' || coalesce(o.provider_ref, o.id::text), '-',
            o.currency, base, o.amount_cents - base, o.amount_cents, rate,
            o.billing || jsonb_build_object('email', o.email),
            to_char(now() at time zone 'Europe/Madrid', 'YYYY'), nullif(cfg->>'serie', ''))
    on conflict do nothing;
  end if;
  select * into inv from invoices where order_id = o.id and kind = 'ordinaria' and superseded_by is null order by created_at desc limit 1;
  return inv;
end $$;

-- Reemisión de una factura rechazada (o aceptada con errores) por Hacienda: nueva ordinaria con los datos fiscales
-- actuales del cliente; la original queda enlazada y deja de mostrarse al cliente. Idempotente por p_key.
create or replace function public.admin_reissue_invoice(p_id uuid, p_key text) returns uuid
language plpgsql security definer set search_path = public as $$
declare o invoices; ord orders; snap jsonb; n int; rid uuid; cfg jsonb;
begin
  perform public._require_admin();
  select id into rid from invoices where request_key = p_key;
  if found then return rid; end if;
  select * into o from invoices where id = p_id for update;
  if not found then raise exception 'no_existe'; end if;
  if o.kind <> 'ordinaria' or o.status <> 'emitida' or o.superseded_by is not null then raise exception 'no_reemitible'; end if;
  if coalesce(o.aeat_status, '') not in ('rechazada', 'aceptada_con_errores') then raise exception 'no_rechazada'; end if;
  select * into ord from orders where id = o.order_id;
  select jsonb_object_agg(e.key, e.value) into snap from profiles p, jsonb_each(to_jsonb(p)) e
    where p.id = ord.user_id and (e.key like 'bill\_%' or e.key = 'phone');
  select value into cfg from settings where key = 'invoicing';
  select count(*) + 1 into n from invoices where order_id = o.order_id and kind = 'ordinaria';
  insert into invoices (order_id, payment_ref, external_id, currency, base_cents, tax_cents, total_cents, tax_rate, billing, ejercicio, serie, request_key, reason)
  values (o.order_id, o.payment_ref || ':reemision' || n, '-', o.currency, o.base_cents, o.tax_cents, o.total_cents, o.tax_rate,
          o.billing || jsonb_strip_nulls(coalesce(snap, '{}')) || jsonb_build_object('email', ord.email), to_char(now() at time zone 'Europe/Madrid', 'YYYY'),
          nullif(cfg->>'serie', ''), p_key, 'Reemisión de ' || coalesce(o.number, o.external_id))
  returning id into rid;
  update invoices set superseded_by = rid where id = o.id;
  return rid;
end $$;

-- El cliente solo ve la factura vigente (y sus rectificativas).
create or replace function public.my_invoices() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.kind, 'status', i.status, 'number', i.number, 'total_cents', i.total_cents,
    'issued_at', i.issued_at, 'order_number', o.number) order by i.created_at desc), '[]'::jsonb)
  from invoices i join orders o on o.id = i.order_id where o.user_id = auth.uid() and i.superseded_by is null;
$$;

create or replace function public.admin_invoice_counts() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return jsonb_build_object(
    'error', (select count(*) from invoices where status = 'error'),
    'incierta', (select count(*) from invoices where status = 'incierta'),
    'rechazada', (select count(*) from invoices where aeat_status in ('rechazada', 'aceptada_con_errores') and superseded_by is null),
    'sin_factura', (select count(*) from orders o where o.status = 'paid' and not exists (select 1 from invoices i where i.order_id = o.id and i.kind = 'ordinaria')));
end $$;

-- Textos legales de la referencia verificada. {pais} y {tipo} se rellenan al emitir.
update public.settings set value = '{
  "ue_b2b": "Operación exenta de IVA español. Inversión del sujeto pasivo (art. 84.Uno.2º LIVA y art. 196 Directiva 2006/112/CE). Reverse charge.",
  "ue_oss": "Operación no sujeta a IVA español por reglas de localización (art. 70.Uno.4º LIVA). Servicio prestado por vía electrónica a consumidor final de {pais}. IVA de {pais} al {tipo}% incluido en el precio y declarado en el régimen de ventanilla única (OSS, arts. 163 septiesdecies y ss. LIVA).",
  "fuera_ue": "Operación no sujeta a IVA español por reglas de localización (arts. 69 y 70 LIVA). Servicio prestado a destinatario fuera de la Unión Europea."}'
where key = 'tax_texts';

-- Por defecto el prefijo es TV (si aún no hay facturas).
update public.settings set value = value || '{"prefix":"TV"}'
where key = 'invoicing' and coalesce(value->>'prefix', '') in ('', 'Q') and not exists (select 1 from public.invoices);

revoke all on function public._invoice_ext_id(), public.invoice_prepare(uuid) from public, anon, authenticated;
revoke all on function public.admin_reissue_invoice(uuid, text), public.my_invoices(), public.admin_invoice_counts() from public, anon;
grant execute on function public.admin_reissue_invoice(uuid, text), public.my_invoices(), public.admin_invoice_counts() to authenticated;
grant execute on all functions in schema public to service_role;
