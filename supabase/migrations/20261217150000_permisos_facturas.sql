-- Las funciones de facturación nuevas nacieron con EXECUTE para PUBLIC (y por tanto para anon).
-- Ya estaban protegidas por _require_admin / auth.uid(), pero se deja el permiso solo a quien lo necesita.
revoke execute on function public.admin_invoices(text, text, int, int), public.admin_invoice_attempts(uuid),
  public.admin_invoice_resolve(uuid, boolean, text), public.my_invoices(), public.admin_invoice_counts() from public, anon;
grant execute on function public.admin_invoices(text, text, int, int), public.admin_invoice_attempts(uuid),
  public.admin_invoice_resolve(uuid, boolean, text), public.my_invoices(), public.admin_invoice_counts() to authenticated;
