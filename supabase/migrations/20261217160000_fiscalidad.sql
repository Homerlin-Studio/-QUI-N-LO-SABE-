-- Facturación (etapa 2): prefijo TV, tratamientos fiscales, VIES, OSS y rectificativas.

-- Prefijo elegido por el usuario: TV (V, S y H están reservados para sus otras apps).
update public.settings set value = value || '{"prefix": "TV"}'::jsonb
where key = 'invoicing' and coalesce(value->>'prefix', 'Q') = 'Q'
  and not exists (select 1 from public.invoices);

-- Tipos generales de IVA de la UE para el OSS (servicios electrónicos a particulares). Editables en el panel.
insert into public.settings (key, value) values ('oss_rates', '{
  "AUT": 20, "BEL": 21, "BGR": 20, "HRV": 25, "CYP": 19, "CZE": 21, "DNK": 25, "EST": 24, "FIN": 25.5, "FRA": 20,
  "DEU": 19, "GRC": 24, "HUN": 27, "IRL": 23, "ITA": 22, "LVA": 21, "LTU": 21, "LUX": 17, "MLT": 18, "NLD": 21,
  "POL": 23, "PRT": 23, "ROU": 21, "SVK": 23, "SVN": 22, "SWE": 25}')
on conflict (key) do nothing;

-- Textos legales de cada tratamiento (justificación de «fiscalidad_especial»). Editables en el panel.
insert into public.settings (key, value) values ('tax_texts', '{
  "ue_b2b": "Inversión del sujeto pasivo: operación intracomunitaria de servicios a un empresario de otro Estado miembro identificado a efectos del IVA.",
  "ue_oss": "Operación no sujeta al IVA español por reglas de localización. IVA del Estado miembro de consumo declarado en el régimen de ventanilla única (OSS).",
  "fuera_ue": "Operación no sujeta al IVA español por reglas de localización (destinatario establecido fuera de la Unión Europea)."}')
on conflict (key) do nothing;

alter table public.profiles add column if not exists bill_vat_eu text;        -- NIF-IVA intracomunitario (empresas UE)

alter table public.invoices
  drop constraint if exists invoices_tax_treatment_check,
  add constraint invoices_tax_treatment_check check (tax_treatment in ('nacional', 'ue_b2b', 'ue_oss', 'fuera_ue')),
  add column if not exists vies_valid boolean,
  add column if not exists vies_checked_at timestamptz,
  add column if not exists dest_country text,
  add column if not exists dest_vat_rate numeric,
  add column if not exists dest_base_cents integer,      -- datos para la declaración OSS
  add column if not exists dest_tax_cents integer,
  add column if not exists rect_tipo text check (rect_tipo in ('I', 'S')),
  add column if not exists rect_motivo text,
  add column if not exists request_key text unique;      -- evita rectificativas duplicadas por doble clic

-- Una rectificativa no puede dejar la factura original por debajo de cero.
create or replace function public._check_rect_total() returns trigger
language plpgsql security definer set search_path = public as $$
declare orig invoices; used int;
begin
  if new.kind <> 'rectificativa' then return new; end if;
  select * into orig from invoices where id = new.original_id for update;
  if orig.kind <> 'ordinaria' or orig.status <> 'emitida' then raise exception 'original_no_emitida'; end if;
  if new.total_cents >= 0 then raise exception 'rectificativa_debe_ser_negativa'; end if;
  select coalesce(sum(total_cents), 0) into used from invoices
    where original_id = new.original_id and kind = 'rectificativa' and status <> 'anulada' and id <> new.id;
  if orig.total_cents + used + new.total_cents < 0 then raise exception 'supera_importe_original'; end if;
  return new;
end $$;
drop trigger if exists invoices_rect_check on public.invoices;
create trigger invoices_rect_check before insert on public.invoices for each row execute function public._check_rect_total();

-- La factura ordinaria guarda el tratamiento fiscal decidido en el servidor (lo calcula la función de emisión).
create or replace function public.invoice_set_treatment(p_id uuid, p jsonb) returns void
language sql security definer set search_path = public as $$
  update invoices set
    tax_treatment = p->>'tax_treatment',
    base_cents = (p->>'base_cents')::int, tax_cents = (p->>'tax_cents')::int, tax_rate = (p->>'tax_rate')::numeric,
    vies_valid = (p->>'vies_valid')::boolean, vies_checked_at = case when p ? 'vies_valid' then now() end,
    dest_country = p->>'dest_country', dest_vat_rate = (p->>'dest_vat_rate')::numeric,
    dest_base_cents = (p->>'dest_base_cents')::int, dest_tax_cents = (p->>'dest_tax_cents')::int,
    last_error = null
  where id = p_id and status in ('pendiente', 'error');
$$;

-- Rectificativa (desde el panel): se crea en «pendiente» y la emite la función admin. Idempotente por request_key.
create or replace function public.admin_create_rectificativa(p_original uuid, p_amount_cents int, p_motivo text, p_reason text, p_key text) returns uuid
language plpgsql security definer set search_path = public as $$
declare o invoices; cfg jsonb; n int; rid uuid; base int; tax int;
begin
  perform public._require_admin();
  select id into rid from invoices where request_key = p_key;
  if found then return rid; end if;
  select * into o from invoices where id = p_original;
  if not found then raise exception 'no_existe'; end if;
  if p_amount_cents <= 0 then raise exception 'importe_no_valido'; end if;
  select value into cfg from settings where key = 'invoicing';
  if coalesce(cfg->>'serie_rect', '') = '' then raise exception 'falta_serie_rectificativa'; end if;
  select count(*) + 1 into n from invoices where original_id = o.id;
  -- Mismo reparto base/IVA que la original, en negativo.
  tax := -round(p_amount_cents::numeric * o.tax_cents / nullif(o.total_cents, 0));
  base := -p_amount_cents - tax;
  insert into invoices (kind, order_id, original_id, payment_ref, external_id, currency, base_cents, tax_cents, total_cents, tax_rate,
    tax_treatment, billing, ejercicio, serie, rect_tipo, rect_motivo, reason, request_key, dest_country, dest_vat_rate,
    dest_base_cents, dest_tax_cents)
  values ('rectificativa', o.order_id, o.id, o.payment_ref || ':R' || n, o.external_id || '-R' || n, o.currency, base, coalesce(tax, 0), -p_amount_cents, o.tax_rate,
    o.tax_treatment, o.billing, to_char(now() at time zone 'Europe/Madrid', 'YYYY'), cfg->>'serie_rect', 'I', p_motivo, left(p_reason, 500), p_key, o.dest_country, o.dest_vat_rate,
    case when o.dest_base_cents is not null then -round(p_amount_cents::numeric * o.dest_base_cents / o.total_cents) end,
    case when o.dest_tax_cents is not null then -p_amount_cents + round(p_amount_cents::numeric * o.dest_base_cents / o.total_cents) end)
  returning id into rid;
  return rid;
end $$;

-- Cliente: también ve sus rectificativas (my_invoices ya las incluye). El PDF se pide por id a la función «factura».
create or replace function public.my_invoices() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.kind, 'status', i.status, 'number', i.number, 'total_cents', i.total_cents,
    'issued_at', i.issued_at, 'order_number', o.number) order by i.created_at desc), '[]'::jsonb)
  from invoices i join orders o on o.id = i.order_id where o.user_id = auth.uid();
$$;

create or replace function public.admin_save_settings(p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  if p_key not in ('price', 'shop', 'alerts', 'invoicing', 'oss_rates', 'tax_texts') then raise exception 'clave_no_valida'; end if;
  if p_key = 'price' and (coalesce((p_value->>'regular')::numeric, 0) <= 0 or ((p_value->>'offerActive')::boolean and coalesce((p_value->>'offer')::numeric, 0) <= 0)) then
    raise exception 'precio_no_valido';
  end if;
  if p_key = 'invoicing' and coalesce(p_value->>'prefix', '') !~ '^[A-Z]{1,3}$' then raise exception 'prefijo_no_valido'; end if;
  if p_key = 'invoicing' and (p_value->>'prefix') in ('V', 'S', 'H') then raise exception 'prefijo_reservado'; end if;
  insert into settings (key, value, updated_at) values (p_key, p_value, now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

create or replace function public.save_billing(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'sin_sesion' using errcode = '28000'; end if;
  update profiles set
    bill_type = case when p->>'bill_type' in ('F', 'J') then p->>'bill_type' else bill_type end,
    bill_name = left(nullif(trim(p->>'bill_name'), ''), 50),
    bill_doc_type = case when p->>'bill_doc_type' in ('nif', 'nie', '02', '03', '04', '05', '06', '07', 'otro_id') then p->>'bill_doc_type' else bill_doc_type end,
    bill_doc = nullif(left(upper(regexp_replace(coalesce(p->>'bill_doc', ''), '[\s.-]', '', 'g')), 20), ''),
    bill_vat_eu = nullif(left(upper(regexp_replace(coalesce(p->>'bill_vat_eu', ''), '[\s.-]', '', 'g')), 20), ''),
    bill_address = left(nullif(trim(p->>'bill_address'), ''), 50),
    bill_zip = left(nullif(trim(p->>'bill_zip'), ''), 10),
    bill_city = left(nullif(trim(p->>'bill_city'), ''), 50),
    bill_province = left(nullif(trim(p->>'bill_province'), ''), 50),
    bill_country = coalesce(nullif(upper(left(p->>'bill_country', 3)), ''), 'ESP'),
    phone = left(nullif(trim(p->>'phone'), ''), 20),
    marketing_ok = coalesce((p->>'marketing_ok')::boolean, marketing_ok),
    terms_accepted_at = case when (p->>'terms')::boolean then now() else terms_accepted_at end
  where id = u;
end $$;

revoke all on function public.invoice_set_treatment(uuid, jsonb), public._check_rect_total() from public, anon, authenticated;
revoke all on function public.admin_create_rectificativa(uuid, int, text, text, text), public.my_invoices(), public.save_billing(jsonb), public.admin_save_settings(text, jsonb) from public, anon;
grant execute on function public.admin_create_rectificativa(uuid, int, text, text, text), public.my_invoices(), public.save_billing(jsonb), public.admin_save_settings(text, jsonb) to authenticated;
grant execute on all functions in schema public to service_role;
