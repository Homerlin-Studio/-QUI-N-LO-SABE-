-- Secretos desde la bóveda de Supabase (Vault) y revisión automática dentro de la base de datos.
-- Sin drop ni alter destructivos.

-- 1) Lectura de secretos de Vault por nombre, solo para las funciones del servidor (service_role).
--    Las funciones usan primero la variable de entorno; esto es el respaldo.
create or replace function public.server_secret(p_name text) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_name not in ('stripe_webhook_secret', 'cron_secret', 'resend_api_key') then return null; end if;
  return (select decrypted_secret from vault.decrypted_secrets where name = p_name order by created_at desc limit 1);
end $$;
revoke all on function public.server_secret(text) from public, anon, authenticated;
grant execute on function public.server_secret(text) to service_role;

-- 2) Revisión cada hora con pg_cron + pg_net: llama a la función cron-check con el secreto de Vault.
--    La URL del proyecto se lee de Vault ('project_url', p. ej. https://<ref>.supabase.co). Si falta, no hace nada
--    (así una base local o de pruebas nunca llama al proyecto real).
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

create or replace function public._run_cron_check() returns void
language plpgsql security definer set search_path = '' as $$
declare u text; s text;
begin
  select decrypted_secret into u from vault.decrypted_secrets where name = 'project_url' order by created_at desc limit 1;
  select decrypted_secret into s from vault.decrypted_secrets where name = 'cron_secret' order by created_at desc limit 1;
  if coalesce(u, '') = '' or coalesce(s, '') = '' then return; end if;
  perform net.http_post(
    url := rtrim(u, '/') || '/functions/v1/cron-check',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', s),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000);
end $$;
revoke all on function public._run_cron_check() from public, anon, authenticated;

-- cron.schedule con un nombre existente actualiza el trabajo (no lo duplica).
select cron.schedule('tvshow-revision', '7 * * * *', 'select public._run_cron_check()');
