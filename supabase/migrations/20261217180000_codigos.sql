-- Códigos de acceso enviados por nuestra función «codigo» (Resend), con límites contra abusos.
create table if not exists public.otp_requests (
  id bigint generated always as identity primary key,
  email text not null,
  ip text not null,
  at timestamptz not null default now()
);
create index if not exists otp_requests_email_idx on public.otp_requests (email, at);
create index if not exists otp_requests_ip_idx on public.otp_requests (ip, at);
alter table public.otp_requests enable row level security;

-- Devuelve 'ok' y apunta la petición, o el motivo por el que no se permite. Solo la usa el servidor.
create or replace function public.otp_allow(p_email text, p_ip text) returns text
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('otp:' || lower(p_email)));
  if exists (select 1 from otp_requests where email = lower(p_email) and at > now() - interval '60 seconds') then return 'espera_un_minuto'; end if;
  if (select count(*) from otp_requests where email = lower(p_email) and at > now() - interval '1 hour') >= 5 then return 'demasiados_codigos'; end if;
  if (select count(*) from otp_requests where ip = p_ip and at > now() - interval '1 hour') >= 20 then return 'demasiados_codigos'; end if;
  insert into otp_requests (email, ip) values (lower(p_email), p_ip);
  delete from otp_requests where at < now() - interval '2 days';
  return 'ok';
end $$;

revoke all on function public.otp_allow(text, text) from public, anon, authenticated;
grant execute on function public.otp_allow(text, text) to service_role;

-- Facturas «inciertas» resueltas solas consultando Facturantia (API/consultas.php, solo lectura). Solo el servidor.
create or replace function public.invoice_auto_resolve(p_id uuid, p_number text, p_qr text, p_pdf text, p_aeat text) returns void
language plpgsql security definer set search_path = public as $$
declare inv invoices;
begin
  update invoices set status = 'emitida', number = p_number, qr_url = coalesce(p_qr, qr_url), pdf_ref = coalesce(p_pdf, pdf_ref),
    aeat_status = p_aeat, issued_at = coalesce(issued_at, now()), last_error = null, locked_until = null
  where id = p_id and status = 'incierta' returning * into inv;
  if inv.id is null then return; end if;
  insert into invoice_attempts (invoice_id, outcome, message) values (p_id, 'emitida', 'comprobada en Facturantia: existe con el número ' || p_number);
  if inv.kind = 'ordinaria' then
    update orders set invoice_number = inv.number, invoice_url = inv.pdf_ref, invoice_qr = inv.qr_url, invoice_error = null, invoice_at = now() where id = inv.order_id;
  end if;
end $$;

create or replace function public.invoice_mark_missing(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update invoices set status = 'error', last_error = 'comprobada en Facturantia: no existe; se reintentará', locked_until = null
  where id = p_id and status = 'incierta';
  if found then insert into invoice_attempts (invoice_id, outcome, message) values (p_id, 'error', 'comprobada en Facturantia: no existe'); end if;
end $$;

revoke all on function public.invoice_auto_resolve(uuid, text, text, text, text), public.invoice_mark_missing(uuid) from public, anon, authenticated;
grant execute on function public.invoice_auto_resolve(uuid, text, text, text, text), public.invoice_mark_missing(uuid) to service_role;
