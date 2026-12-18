-- Facturación (etapa 1): facturas como entidad propia, intentos, configuración y emisión idempotente.
-- Regla: el cobro y la licencia nunca dependen de la factura. La factura es un paso aparte y recuperable.

insert into public.settings (key, value) values
  ('invoicing', '{"enabled": false, "admin_only": true, "prefix": "Q", "serie": "", "serie_rect": "", "auid": "", "roi": false, "oss": false}')
on conflict (key) do nothing;

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'ordinaria' check (kind in ('ordinaria', 'rectificativa')),
  order_id uuid not null references public.orders (id) on delete restrict,
  original_id uuid references public.invoices (id) on delete restrict,
  -- Referencia estable del cobro (proveedor:id). Una sola factura ordinaria por cobro.
  payment_ref text not null,
  -- Identificador en Facturantia: único en toda la cuenta (prefijo propio de esta app).
  external_id text not null unique,
  -- pendiente → emitiendo → emitida | error | incierta (timeout: no se reemite sin comprobar)
  status text not null default 'pendiente' check (status in ('pendiente', 'emitiendo', 'emitida', 'error', 'incierta', 'anulada')),
  ejercicio text,
  serie text,
  number text,
  qr_url text,
  pdf_ref text,
  currency text not null default 'EUR',
  base_cents integer not null,
  tax_cents integer not null,
  total_cents integer not null,
  tax_rate numeric not null default 21,
  tax_treatment text not null default 'nacional',
  billing jsonb not null,
  reason text,
  attempts integer not null default 0,
  last_error text,
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  issued_at timestamptz,
  check (base_cents + tax_cents = total_cents),
  check (kind = 'ordinaria' or original_id is not null)
);
create unique index invoices_one_per_payment on public.invoices (payment_ref) where kind = 'ordinaria';
create index invoices_order_idx on public.invoices (order_id);
create index invoices_status_idx on public.invoices (status);
alter table public.invoices enable row level security;

create table public.invoice_attempts (
  id bigint generated always as identity primary key,
  invoice_id uuid not null references public.invoices (id) on delete cascade,
  at timestamptz not null default now(),
  outcome text not null,          -- emitida | error | incierta
  http_status integer,
  message text
);
create index invoice_attempts_idx on public.invoice_attempts (invoice_id, at desc);
alter table public.invoice_attempts enable row level security;

-- Crea (si no existe) la factura ordinaria de un pedido pagado, con importes en céntimos que cuadran con el cobro.
-- Precio final con IVA incluido: base = round(total / (1 + tipo)), IVA = total - base.
create or replace function public.invoice_prepare(p_order uuid) returns public.invoices
language plpgsql security definer set search_path = public as $$
declare o orders; cfg jsonb; inv invoices; rate numeric; base int;
begin
  select * into o from orders where id = p_order;
  if not found or o.status <> 'paid' then raise exception 'pedido_no_pagado'; end if;
  select value into cfg from settings where key = 'invoicing';
  rate := coalesce((select (value->>'vatRate')::numeric from settings where key = 'price'), 21);
  base := round(o.amount_cents / (1 + rate / 100));
  insert into invoices (order_id, payment_ref, external_id, currency, base_cents, tax_cents, total_cents, tax_rate, billing, ejercicio, serie)
  values (o.id, o.provider || ':' || coalesce(o.provider_ref, o.id::text),
          coalesce(nullif(cfg->>'prefix', ''), 'Q') || '-' || o.number,
          o.currency, base, o.amount_cents - base, o.amount_cents, rate,
          o.billing || jsonb_build_object('email', o.email),
          to_char(coalesce(o.paid_at, now()) at time zone 'Europe/Madrid', 'YYYY'), nullif(cfg->>'serie', ''))
  on conflict do nothing;
  select * into inv from invoices where order_id = o.id and kind = 'ordinaria';
  return inv;
end $$;

-- Reserva atómica para emitir: solo una petición a la vez, y nunca tras un resultado incierto.
create or replace function public.invoice_claim(p_id uuid) returns public.invoices
language plpgsql security definer set search_path = public as $$
declare inv invoices;
begin
  update invoices set status = 'emitiendo', attempts = attempts + 1, locked_until = now() + interval '2 minutes'
  where id = p_id and status in ('pendiente', 'error')
  returning * into inv;
  return inv; -- null si otra petición ya la tiene, o si ya está emitida o incierta
end $$;

create or replace function public.invoice_finish(p_id uuid, p_outcome text, p_http int, p_msg text, p_number text default null, p_qr text default null, p_pdf text default null)
returns void language plpgsql security definer set search_path = public as $$
declare inv invoices;
begin
  update invoices set
    status = p_outcome,
    number = coalesce(p_number, number), qr_url = coalesce(p_qr, qr_url), pdf_ref = coalesce(p_pdf, pdf_ref),
    last_error = case when p_outcome = 'emitida' then null else left(p_msg, 500) end,
    issued_at = case when p_outcome = 'emitida' then now() else issued_at end,
    locked_until = null
  where id = p_id and status = 'emitiendo' returning * into inv;
  insert into invoice_attempts (invoice_id, outcome, http_status, message) values (p_id, p_outcome, p_http, left(p_msg, 500));
  if inv.kind = 'ordinaria' then
    update orders set invoice_number = inv.number, invoice_url = inv.pdf_ref, invoice_qr = inv.qr_url,
      invoice_error = inv.last_error, invoice_at = case when p_outcome = 'emitida' then now() else invoice_at end
    where id = inv.order_id;
  end if;
end $$;

-- Administración: listado y resolución manual de facturas inciertas (tras comprobarlas en Facturantia).
create or replace function public.admin_invoices(p_search text default '', p_status text default 'todas', p_limit int default 50, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := '%' || lower(coalesce(p_search, '')) || '%';
begin
  perform public._require_admin();
  return (
    with f as (
      select i.*, o.number as order_number, o.email, o.provider
      from invoices i join orders o on o.id = i.order_id
      where (lower(o.email) like q or lower(i.external_id) like q or lower(coalesce(i.number, '')) like q or lower(coalesce(i.billing->>'bill_name', '')) like q)
        and (p_status = 'todas' or i.status = p_status)
    )
    select jsonb_build_object('total', (select count(*) from f),
      'rows', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (select * from f order by created_at desc limit least(p_limit, 500) offset p_offset) x), '[]'::jsonb))
  );
end $$;

create or replace function public.admin_invoice_attempts(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return coalesce((select jsonb_agg(to_jsonb(a) order by a.at desc) from invoice_attempts a where invoice_id = p_id), '[]'::jsonb);
end $$;

-- Tras comprobar en Facturantia una factura «incierta»: o existe (se apunta su número) o no existe (vuelve a error y se puede reintentar).
create or replace function public.admin_invoice_resolve(p_id uuid, p_exists boolean, p_number text default null) returns void
language plpgsql security definer set search_path = public as $$
declare inv invoices;
begin
  perform public._require_admin();
  select * into inv from invoices where id = p_id for update;
  if inv.status <> 'incierta' then raise exception 'solo_inciertas'; end if;
  if p_exists then
    if coalesce(trim(p_number), '') = '' then raise exception 'falta_numero'; end if;
    update invoices set status = 'emitiendo' where id = p_id;
    perform public.invoice_finish(p_id, 'emitida', null, 'confirmada a mano por ' || (select email from profiles where id = auth.uid()), trim(p_number));
  else
    update invoices set status = 'error', last_error = 'no existe en Facturantia (comprobado a mano)' where id = p_id;
    insert into invoice_attempts (invoice_id, outcome, message) values (p_id, 'error', 'comprobada a mano: no existe');
  end if;
end $$;

-- El cliente ve solo sus facturas (por su sesión).
create or replace function public.my_invoices() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('kind', i.kind, 'status', i.status, 'number', i.number, 'total_cents', i.total_cents,
    'issued_at', i.issued_at, 'order_number', o.number, 'pdf', i.pdf_ref) order by i.created_at desc), '[]'::jsonb)
  from invoices i join orders o on o.id = i.order_id where o.user_id = auth.uid();
$$;

-- Ajustes: la facturación también se configura desde el panel.
create or replace function public.admin_save_settings(p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  if p_key not in ('price', 'shop', 'alerts', 'invoicing') then raise exception 'clave_no_valida'; end if;
  if p_key = 'price' and (coalesce((p_value->>'regular')::numeric, 0) <= 0 or ((p_value->>'offerActive')::boolean and coalesce((p_value->>'offer')::numeric, 0) <= 0)) then
    raise exception 'precio_no_valido';
  end if;
  if p_key = 'invoicing' and coalesce(p_value->>'prefix', '') !~ '^[A-Z]{1,3}$' then raise exception 'prefijo_no_valido'; end if;
  if p_key = 'invoicing' and (p_value->>'prefix') in ('V', 'S', 'H') then raise exception 'prefijo_reservado'; end if;
  insert into settings (key, value, updated_at) values (p_key, p_value, now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

-- Estadística: facturas con problemas.
create or replace function public.admin_invoice_counts() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return jsonb_build_object(
    'error', (select count(*) from invoices where status = 'error'),
    'incierta', (select count(*) from invoices where status = 'incierta'),
    'sin_factura', (select count(*) from orders o where o.status = 'paid' and not exists (select 1 from invoices i where i.order_id = o.id and i.kind = 'ordinaria')));
end $$;

revoke all on function public.invoice_prepare(uuid), public.invoice_claim(uuid), public.invoice_finish(uuid, text, int, text, text, text, text) from public, anon, authenticated;
grant execute on function public.invoice_prepare(uuid), public.invoice_claim(uuid), public.invoice_finish(uuid, text, int, text, text, text, text) to service_role;
grant execute on function public.admin_invoices(text, text, int, int), public.admin_invoice_attempts(uuid), public.admin_invoice_resolve(uuid, boolean, text),
  public.my_invoices(), public.admin_invoice_counts() to authenticated;
grant execute on all functions in schema public to service_role;
