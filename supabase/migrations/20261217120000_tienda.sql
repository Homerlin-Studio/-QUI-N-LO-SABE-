-- tvshow.es · ventas, licencias, acceso de la tele y administración.
-- Todo el acceso desde la web pasa por funciones (RPC). Las tablas tienen RLS activado y
-- ninguna política: ni anon ni authenticated pueden leerlas o escribirlas directamente.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- tablas
create table public.settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now(),
  is_admin boolean not null default false,
  must_change_password boolean not null default false,
  blocked boolean not null default false,
  notes text,
  phone text,
  -- Datos de facturación (los pide la compra; Facturantia los necesita todos)
  bill_type text not null default 'F' check (bill_type in ('F', 'J')),   -- F persona física, J empresa
  bill_name text,
  bill_doc_type text not null default 'nif',
  bill_doc text,
  bill_address text,
  bill_zip text,
  bill_city text,
  bill_province text,
  bill_country text not null default 'ESP',
  terms_accepted_at timestamptz,
  marketing_ok boolean not null default false
);
create index profiles_email_idx on public.profiles (lower(email));

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity unique,
  user_id uuid references public.profiles (id) on delete set null,
  email text not null,
  provider text not null check (provider in ('stripe', 'paypal')),
  provider_ref text,
  amount_cents integer not null check (amount_cents > 0),
  currency text not null default 'EUR',
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'cancelled', 'refunded')),
  billing jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  invoice_number text,
  invoice_url text,
  invoice_qr text,
  invoice_error text,
  invoice_at timestamptz
);
create index orders_user_idx on public.orders (user_id);
create unique index orders_provider_ref_idx on public.orders (provider, provider_ref) where provider_ref is not null;

create table public.redeem_codes (
  code text primary key,
  batch text,
  note text,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null,
  redeemed_by uuid references public.profiles (id) on delete set null,
  redeemed_email text,
  redeemed_at timestamptz,
  revoked boolean not null default false
);

create table public.licenses (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  source text not null check (source in ('stripe', 'paypal', 'code', 'admin')),
  order_id uuid references public.orders (id) on delete set null,
  code text references public.redeem_codes (code) on delete set null,
  created_at timestamptz not null default now(),
  active boolean not null default true,
  revoked_at timestamptz,
  revoked_reason text
);

-- La tele pide acceso: muestra un QR con «code»; el móvil del dueño lo autoriza.
create table public.tv_pairings (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  secret text not null,
  device text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes',
  approved_by uuid references public.profiles (id) on delete cascade,
  approved_at timestamptz,
  claimed_at timestamptz
);

-- Pantallas con acceso. Solo una activa por licencia: al entrar una nueva, las demás se cierran.
create table public.tv_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  token_hash text not null unique,
  device text,
  via text not null default 'qr',
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_reason text
);
create index tv_sessions_user_idx on public.tv_sessions (user_id, created_at desc);

create table public.access_log (
  id bigint generated always as identity primary key,
  user_id uuid references public.profiles (id) on delete cascade,
  kind text not null,
  detail text,
  created_at timestamptz not null default now()
);
create index access_log_user_idx on public.access_log (user_id, created_at desc);

create table public.email_log (
  id bigint generated always as identity primary key,
  kind text not null,
  to_email text,
  ok boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.alerts_sent (
  key text primary key,
  sent_at timestamptz not null default now()
);

alter table public.settings enable row level security;
alter table public.profiles enable row level security;
alter table public.orders enable row level security;
alter table public.redeem_codes enable row level security;
alter table public.licenses enable row level security;
alter table public.tv_pairings enable row level security;
alter table public.tv_sessions enable row level security;
alter table public.access_log enable row level security;
alter table public.email_log enable row level security;
alter table public.alerts_sent enable row level security;

-- ---------------------------------------------------------------- ajustes iniciales
insert into public.settings (key, value) values
  ('price', '{"regular": 39.95, "offer": 19.95, "offerActive": true, "offerLabel": "Oferta de lanzamiento", "currency": "EUR", "vatIncluded": true, "vatRate": 21}'),
  ('shop', '{"open": false, "stripe": true, "paypal": true, "productName": "¿Quién lo sabe? · Licencia de por vida"}'),
  ('alerts', '{"email": "info@homerlin.com", "maxDevices30d": 4}'),
  ('admins', '["info@homerlin.com"]');

-- ---------------------------------------------------------------- utilidades
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin and not blocked from profiles where id = auth.uid()), false);
$$;

create or replace function public._require_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'solo_admin' using errcode = '42501'; end if;
end $$;

create or replace function public._has_license(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from licenses l join profiles p on p.id = l.user_id
    where l.user_id = p_user and l.active and not p.blocked
  );
$$;

create or replace function public._hash(p text) returns text
language sql immutable set search_path = public, extensions as $$
  select encode(extensions.digest(p, 'sha256'), 'hex');
$$;

-- Texto aleatorio con un alfabeto sin caracteres que se confunden (0/O, 1/I/L).
create or replace function public._rand(p_len int, p_abc text default 'ABCDEFGHJKMNPQRSTUVWXYZ23456789') returns text
language plpgsql volatile set search_path = public, extensions as $$
declare b bytea := extensions.gen_random_bytes(p_len); s text := ''; i int;
begin
  for i in 0 .. p_len - 1 loop
    s := s || substr(p_abc, 1 + (get_byte(b, i) % length(p_abc)), 1);
  end loop;
  return s;
end $$;

-- Perfil automático al registrarse (y administrador si su email está en settings.admins).
create or replace function public._on_auth_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, email, is_admin, must_change_password)
  select new.id, coalesce(new.email, ''), a.adm,
         -- El administrador inicial se crea con una contraseña temporal: el panel le obliga a cambiarla.
         a.adm and coalesce(new.encrypted_password, '') <> ''
  from (select exists (select 1 from settings s, jsonb_array_elements_text(s.value) x
                       where s.key = 'admins' and lower(x) = lower(new.email)) as adm) a
  on conflict (id) do update set email = excluded.email;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public._on_auth_user();
create trigger on_auth_user_email after update of email on auth.users
  for each row when (old.email is distinct from new.email) execute function public._on_auth_user();

-- ---------------------------------------------------------------- público
create or replace function public.public_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'price', (select value from settings where key = 'price'),
    'shop', (select value - 'productName' from settings where key = 'shop'));
$$;

-- ---------------------------------------------------------------- cuenta del cliente
create or replace function public.my_account() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'sin_sesion' using errcode = '28000'; end if;
  return jsonb_build_object(
    'profile', (select to_jsonb(p) - 'notes' from profiles p where p.id = u),
    'license', (select jsonb_build_object('active', l.active and not p.blocked, 'source', l.source, 'created_at', l.created_at)
                from licenses l join profiles p on p.id = l.user_id where l.user_id = u),
    'screens', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'device', s.device, 'created_at', s.created_at, 'last_seen', s.last_seen, 'active', s.revoked_at is null) order by s.created_at desc)
                from (select * from tv_sessions where user_id = u order by created_at desc limit 5) s), '[]'::jsonb),
    'orders', coalesce((select jsonb_agg(jsonb_build_object('number', o.number, 'provider', o.provider, 'amount_cents', o.amount_cents, 'status', o.status,
                'created_at', o.created_at, 'invoice_number', o.invoice_number, 'invoice_url', o.invoice_url) order by o.created_at desc)
                from orders o where o.user_id = u and o.status in ('paid', 'refunded')), '[]'::jsonb),
    'price', (select value from settings where key = 'price'),
    'shop', (select value - 'productName' from settings where key = 'shop'));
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
    bill_doc = left(upper(regexp_replace(coalesce(p->>'bill_doc', ''), '[\s.-]', '', 'g')), 20),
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

create or replace function public.redeem_code(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); c redeem_codes; norm text;
begin
  if u is null then raise exception 'sin_sesion' using errcode = '28000'; end if;
  if public._has_license(u) then return jsonb_build_object('ok', true, 'already', true); end if;
  norm := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if norm like 'TVS%' then norm := substr(norm, 4); end if;
  if length(norm) <> 12 then return jsonb_build_object('ok', false, 'reason', 'formato'); end if;
  norm := 'TVS-' || substr(norm, 1, 4) || '-' || substr(norm, 5, 4) || '-' || substr(norm, 9, 4);
  select * into c from redeem_codes where code = norm for update;
  if not found or c.revoked then
    insert into access_log (user_id, kind, detail) values (u, 'codigo_fallido', left(p_code, 30));
    return jsonb_build_object('ok', false, 'reason', 'no_existe');
  end if;
  if c.redeemed_by is not null or c.redeemed_at is not null then return jsonb_build_object('ok', false, 'reason', 'usado'); end if;
  update redeem_codes set redeemed_by = u, redeemed_at = now(), redeemed_email = (select email from profiles where id = u) where code = norm;
  insert into licenses (user_id, source, code) values (u, 'code', norm)
    on conflict (user_id) do update set active = true, source = 'code', code = norm, revoked_at = null, revoked_reason = null;
  insert into access_log (user_id, kind, detail) values (u, 'codigo', norm);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.clear_must_change_password() returns void
language sql security definer set search_path = public as $$
  update profiles set must_change_password = false where id = auth.uid();
$$;

-- ---------------------------------------------------------------- acceso de la tele
-- 1) La tele pide un código y lo enseña en un QR.
create or replace function public.tv_pair_start(p_device text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r tv_pairings; tries int := 0;
begin
  delete from tv_pairings where expires_at < now() - interval '1 day';
  loop
    begin
      insert into tv_pairings (code, secret, device)
      values (public._rand(6), public._rand(32, 'abcdefghijkmnpqrstuvwxyz23456789'), left(p_device, 120))
      returning * into r;
      exit;
    exception when unique_violation then
      tries := tries + 1; if tries > 5 then raise; end if;
    end;
  end loop;
  return jsonb_build_object('id', r.id, 'code', r.code, 'secret', r.secret, 'expires_at', r.expires_at);
end $$;

create or replace function public._new_tv_session(p_user uuid, p_device text, p_via text) returns text
language plpgsql security definer set search_path = public as $$
declare tok text := public._rand(40, 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789');
begin
  update tv_sessions set revoked_at = now(), revoked_reason = 'otra_pantalla'
    where user_id = p_user and revoked_at is null;
  insert into tv_sessions (user_id, token_hash, device, via) values (p_user, public._hash(tok), left(p_device, 120), p_via);
  insert into access_log (user_id, kind, detail) values (p_user, 'pantalla_' || p_via, left(p_device, 120));
  return tok;
end $$;

-- 2) El móvil del dueño (con sesión iniciada y licencia) autoriza el código.
create or replace function public.tv_pair_approve(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); r tv_pairings;
begin
  if u is null then raise exception 'sin_sesion' using errcode = '28000'; end if;
  if not public._has_license(u) then return jsonb_build_object('ok', false, 'reason', 'sin_licencia'); end if;
  select * into r from tv_pairings where code = upper(trim(p_code)) for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'no_existe'); end if;
  if r.expires_at < now() then return jsonb_build_object('ok', false, 'reason', 'caducado'); end if;
  if r.approved_by is not null then return jsonb_build_object('ok', r.approved_by = u, 'reason', 'ya_usado'); end if;
  update tv_pairings set approved_by = u, approved_at = now() where id = r.id;
  return jsonb_build_object('ok', true, 'device', r.device);
end $$;

-- 3) La tele pregunta cada pocos segundos; cuando está autorizado recibe su llave (una sola vez).
create or replace function public.tv_pair_poll(p_id uuid, p_secret text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r tv_pairings; tok text;
begin
  select * into r from tv_pairings where id = p_id and secret = p_secret for update;
  if not found then return jsonb_build_object('status', 'invalido'); end if;
  if r.claimed_at is not null then return jsonb_build_object('status', 'invalido'); end if;
  if r.approved_by is null then
    return jsonb_build_object('status', case when r.expires_at < now() then 'caducado' else 'esperando' end);
  end if;
  if not public._has_license(r.approved_by) then return jsonb_build_object('status', 'sin_licencia'); end if;
  tok := public._new_tv_session(r.approved_by, r.device, 'qr');
  update tv_pairings set claimed_at = now() where id = r.id;
  return jsonb_build_object('status', 'ok', 'token', tok);
end $$;

-- Jugar en el mismo aparato donde ya se ha iniciado sesión (ordenador, tablet).
create or replace function public.tv_session_self(p_device text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'sin_sesion' using errcode = '28000'; end if;
  if not public._has_license(u) then return jsonb_build_object('ok', false, 'reason', 'sin_licencia'); end if;
  return jsonb_build_object('ok', true, 'token', public._new_tv_session(u, p_device, 'directo'));
end $$;

-- La tele comprueba su llave al arrancar y cada pocos minutos.
create or replace function public.tv_session_check(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s tv_sessions; em text;
begin
  select * into s from tv_sessions where token_hash = public._hash(coalesce(p_token, ''));
  if not found then return jsonb_build_object('ok', false, 'reason', 'invalido'); end if;
  if s.revoked_at is not null then return jsonb_build_object('ok', false, 'reason', coalesce(s.revoked_reason, 'cerrada')); end if;
  if not public._has_license(s.user_id) then return jsonb_build_object('ok', false, 'reason', 'sin_licencia'); end if;
  update tv_sessions set last_seen = now() where id = s.id and last_seen < now() - interval '1 minute';
  select email into em from profiles where id = s.user_id;
  return jsonb_build_object('ok', true, 'owner', regexp_replace(em, '^(.{2})[^@]*', '\1***'));
end $$;

create or replace function public.tv_session_end(p_token text) returns void
language sql security definer set search_path = public as $$
  update tv_sessions set revoked_at = now(), revoked_reason = 'salida'
  where token_hash = public._hash(coalesce(p_token, '')) and revoked_at is null;
$$;

create or replace function public.my_screen_close(p_id uuid) returns void
language sql security definer set search_path = public as $$
  update tv_sessions set revoked_at = now(), revoked_reason = 'cerrada_por_dueno'
  where id = p_id and user_id = auth.uid() and revoked_at is null;
$$;

-- ---------------------------------------------------------------- administración
create or replace function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return jsonb_build_object(
    'users', (select count(*) from profiles),
    'licenses', (select count(*) from licenses where active),
    'licenses_paid', (select count(*) from licenses where active and source in ('stripe', 'paypal')),
    'licenses_code', (select count(*) from licenses where active and source = 'code'),
    'revenue_cents', (select coalesce(sum(amount_cents), 0) from orders where status = 'paid'),
    'orders_paid', (select count(*) from orders where status = 'paid'),
    'revenue_30d_cents', (select coalesce(sum(amount_cents), 0) from orders where status = 'paid' and paid_at > now() - interval '30 days'),
    'invoice_errors', (select count(*) from orders where status = 'paid' and invoice_number is null),
    'codes_free', (select count(*) from redeem_codes where redeemed_at is null and not revoked),
    'screens_24h', (select count(*) from tv_sessions where last_seen > now() - interval '1 day'),
    'suspicious', (select count(*) from (select user_id from tv_sessions where created_at > now() - interval '30 days'
                    group by user_id having count(*) > coalesce((select (value->>'maxDevices30d')::int from settings where key = 'alerts'), 4)) x),
    'usage', public._usage());
end $$;

-- Uso del plan gratuito de Supabase (lo que se puede medir desde la base de datos).
create or replace function public._usage() returns jsonb
language sql stable security definer set search_path = public, auth as $$
  select jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'db_limit_bytes', 500 * 1024 * 1024,
    'mau', (select count(*) from auth.users where last_sign_in_at > now() - interval '30 days'),
    'mau_limit', 50000,
    'emails_today', (select count(*) from email_log where created_at > date_trunc('day', now()))
                  + (select count(*) from auth.users where last_sign_in_at > date_trunc('day', now())),
    'emails_day_limit', 100,
    'emails_month', (select count(*) from email_log where created_at > date_trunc('month', now()))
                  + (select count(*) from auth.users where last_sign_in_at > date_trunc('month', now())),
    'emails_month_limit', 3000);
$$;

create or replace function public.admin_users(p_search text default '', p_filter text default 'todos', p_limit int default 50, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := '%' || lower(coalesce(p_search, '')) || '%'; maxd int;
begin
  perform public._require_admin();
  select coalesce((value->>'maxDevices30d')::int, 4) into maxd from settings where key = 'alerts';
  return (
    with base as (
      select p.*, l.active as lic_active, l.source as lic_source, l.created_at as lic_at,
        (select count(*) from tv_sessions s where s.user_id = p.id and s.created_at > now() - interval '30 days') as screens_30d,
        (select max(last_seen) from tv_sessions s where s.user_id = p.id) as last_play
      from profiles p left join licenses l on l.user_id = p.id
      where (lower(p.email) like q or lower(coalesce(p.bill_name, '')) like q or lower(coalesce(p.bill_doc, '')) like q or coalesce(p.phone, '') like q)
    ), f as (
      select * from base where case p_filter
        when 'con_licencia' then coalesce(lic_active, false)
        when 'sin_licencia' then not coalesce(lic_active, false)
        when 'regalo' then lic_source = 'code'
        when 'sospechosos' then screens_30d > maxd
        when 'bloqueados' then blocked
        else true end
    )
    select jsonb_build_object('total', (select count(*) from f),
      'rows', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'email', email, 'created_at', created_at, 'bill_name', bill_name,
        'is_admin', is_admin, 'blocked', blocked, 'license', lic_active, 'source', lic_source, 'screens_30d', screens_30d,
        'last_play', last_play, 'suspicious', screens_30d > maxd) order by created_at desc)
        from (select * from f order by created_at desc limit least(p_limit, 200) offset p_offset) x), '[]'::jsonb))
  );
end $$;

create or replace function public.admin_user(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
begin
  perform public._require_admin();
  return jsonb_build_object(
    'profile', (select to_jsonb(p) from profiles p where p.id = p_id),
    'auth', (select jsonb_build_object('last_sign_in_at', last_sign_in_at, 'confirmed_at', email_confirmed_at) from auth.users where id = p_id),
    'license', (select to_jsonb(l) from licenses l where l.user_id = p_id),
    'orders', coalesce((select jsonb_agg(to_jsonb(o) order by o.created_at desc) from orders o where o.user_id = p_id), '[]'::jsonb),
    'screens', coalesce((select jsonb_agg(to_jsonb(s) - 'token_hash' order by s.created_at desc) from (select * from tv_sessions where user_id = p_id order by created_at desc limit 30) s), '[]'::jsonb),
    'log', coalesce((select jsonb_agg(to_jsonb(a) order by a.created_at desc) from (select * from access_log where user_id = p_id order by created_at desc limit 50) a), '[]'::jsonb));
end $$;

create or replace function public.admin_update_user(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  if p_id = auth.uid() and (p ? 'is_admin') and not (p->>'is_admin')::boolean then
    raise exception 'no_puedes_quitarte_admin';
  end if;
  update profiles set
    bill_type = coalesce(p->>'bill_type', bill_type),
    bill_name = case when p ? 'bill_name' then p->>'bill_name' else bill_name end,
    bill_doc_type = coalesce(p->>'bill_doc_type', bill_doc_type),
    bill_doc = case when p ? 'bill_doc' then p->>'bill_doc' else bill_doc end,
    bill_address = case when p ? 'bill_address' then p->>'bill_address' else bill_address end,
    bill_zip = case when p ? 'bill_zip' then p->>'bill_zip' else bill_zip end,
    bill_city = case when p ? 'bill_city' then p->>'bill_city' else bill_city end,
    bill_province = case when p ? 'bill_province' then p->>'bill_province' else bill_province end,
    bill_country = coalesce(p->>'bill_country', bill_country),
    phone = case when p ? 'phone' then p->>'phone' else phone end,
    notes = case when p ? 'notes' then p->>'notes' else notes end,
    blocked = coalesce((p->>'blocked')::boolean, blocked),
    is_admin = coalesce((p->>'is_admin')::boolean, is_admin)
  where id = p_id;
  if coalesce((p->>'blocked')::boolean, false) then
    update tv_sessions set revoked_at = now(), revoked_reason = 'bloqueado' where user_id = p_id and revoked_at is null;
  end if;
  insert into access_log (user_id, kind, detail) values (p_id, 'admin_edito', (select email from profiles where id = auth.uid()));
end $$;

create or replace function public.admin_set_license(p_id uuid, p_active boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  if p_active then
    insert into licenses (user_id, source) values (p_id, 'admin')
      on conflict (user_id) do update set active = true, revoked_at = null, revoked_reason = null;
  else
    update licenses set active = false, revoked_at = now(), revoked_reason = coalesce(p_reason, 'admin') where user_id = p_id;
    update tv_sessions set revoked_at = now(), revoked_reason = 'sin_licencia' where user_id = p_id and revoked_at is null;
  end if;
  insert into access_log (user_id, kind, detail) values (p_id, case when p_active then 'licencia_dada' else 'licencia_quitada' end, p_reason);
end $$;

create or replace function public.admin_close_screens(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  update tv_sessions set revoked_at = now(), revoked_reason = 'admin' where user_id = p_id and revoked_at is null;
end $$;

create or replace function public.admin_create_codes(p_count int, p_batch text default null, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare out text[] := '{}'; c text; i int := 0;
begin
  perform public._require_admin();
  if p_count < 1 or p_count > 500 then raise exception 'entre_1_y_500'; end if;
  while i < p_count loop
    c := 'TVS-' || public._rand(4) || '-' || public._rand(4) || '-' || public._rand(4);
    begin
      insert into redeem_codes (code, batch, note, created_by) values (c, nullif(trim(p_batch), ''), nullif(trim(p_note), ''), auth.uid());
      out := out || c; i := i + 1;
    exception when unique_violation then null;
    end;
  end loop;
  return to_jsonb(out);
end $$;

create or replace function public.admin_codes(p_search text default '', p_filter text default 'todos', p_limit int default 100, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := '%' || lower(coalesce(p_search, '')) || '%';
begin
  perform public._require_admin();
  return (
    with f as (
      select * from redeem_codes
      where (lower(code) like q or lower(coalesce(batch, '')) like q or lower(coalesce(note, '')) like q or lower(coalesce(redeemed_email, '')) like q)
        and case p_filter when 'libres' then redeemed_at is null and not revoked
                          when 'usados' then redeemed_at is not null
                          when 'anulados' then revoked else true end
    )
    select jsonb_build_object('total', (select count(*) from f),
      'batches', coalesce((select jsonb_agg(distinct batch) from redeem_codes where batch is not null), '[]'::jsonb),
      'rows', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc, x.code) from (select * from f order by created_at desc, code limit least(p_limit, 1000) offset p_offset) x), '[]'::jsonb))
  );
end $$;

create or replace function public.admin_revoke_code(p_code text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  update redeem_codes set revoked = true where code = p_code and redeemed_at is null;
end $$;

create or replace function public.admin_orders(p_search text default '', p_status text default 'todos', p_limit int default 100, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := '%' || lower(coalesce(p_search, '')) || '%';
begin
  perform public._require_admin();
  return (
    with f as (
      select * from orders
      where (lower(email) like q or number::text like q or lower(coalesce(invoice_number, '')) like q or lower(coalesce(billing->>'bill_name', '')) like q)
        and case p_status when 'todos' then true when 'sin_factura' then status = 'paid' and invoice_number is null else status = p_status end
    )
    select jsonb_build_object('total', (select count(*) from f),
      'rows', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (select * from f order by created_at desc limit least(p_limit, 500) offset p_offset) x), '[]'::jsonb))
  );
end $$;

create or replace function public.admin_save_settings(p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  if p_key not in ('price', 'shop', 'alerts') then raise exception 'clave_no_valida'; end if;
  if p_key = 'price' and (coalesce((p_value->>'regular')::numeric, 0) <= 0 or ((p_value->>'offerActive')::boolean and coalesce((p_value->>'offer')::numeric, 0) <= 0)) then
    raise exception 'precio_no_valido';
  end if;
  insert into settings (key, value, updated_at) values (p_key, p_value, now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

create or replace function public.admin_settings() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_admin();
  return (select jsonb_object_agg(key, value) from settings);
end $$;

-- ---------------------------------------------------------------- permisos
revoke all on all functions in schema public from public, anon, authenticated;
grant execute on function public.public_settings() to anon, authenticated;
grant execute on function public.tv_pair_start(text) to anon, authenticated;
grant execute on function public.tv_pair_poll(uuid, text) to anon, authenticated;
grant execute on function public.tv_session_check(text) to anon, authenticated;
grant execute on function public.tv_session_end(text) to anon, authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.my_account() to authenticated;
grant execute on function public.save_billing(jsonb) to authenticated;
grant execute on function public.redeem_code(text) to authenticated;
grant execute on function public.clear_must_change_password() to authenticated;
grant execute on function public.tv_pair_approve(text) to authenticated;
grant execute on function public.tv_session_self(text) to authenticated;
grant execute on function public.my_screen_close(uuid) to authenticated;
grant execute on function public.admin_stats() to authenticated;
grant execute on function public.admin_users(text, text, int, int) to authenticated;
grant execute on function public.admin_user(uuid) to authenticated;
grant execute on function public.admin_update_user(uuid, jsonb) to authenticated;
grant execute on function public.admin_set_license(uuid, boolean, text) to authenticated;
grant execute on function public.admin_close_screens(uuid) to authenticated;
grant execute on function public.admin_create_codes(int, text, text) to authenticated;
grant execute on function public.admin_codes(text, text, int, int) to authenticated;
grant execute on function public.admin_revoke_code(text) to authenticated;
grant execute on function public.admin_orders(text, text, int, int) to authenticated;
grant execute on function public.admin_save_settings(text, jsonb) to authenticated;
grant execute on function public.admin_settings() to authenticated;
-- Las funciones de servidor (Edge Functions) usan la clave de servicio y no necesitan permisos aquí.
grant execute on all functions in schema public to service_role;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
