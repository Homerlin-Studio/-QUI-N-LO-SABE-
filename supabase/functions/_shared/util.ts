// Utilidades comunes de las funciones de servidor de tvshow.es.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

export const env = (k: string, def = '') => Deno.env.get(k) ?? def;
export const SITE = () => env('SITE_URL', 'https://www.tvshow.es').replace(/\/$/, '');

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}
export const preflight = (req: Request) => (req.method === 'OPTIONS' ? new Response('ok', { headers: CORS }) : null);

// Cliente con la clave de servicio: salta el RLS. Solo existe en el servidor.
export function admin(): SupabaseClient {
  const key = env('SUPABASE_SERVICE_ROLE_KEY') || env('SB_SECRET_KEY');
  return createClient(env('SUPABASE_URL'), key, { auth: { persistSession: false, autoRefreshToken: false } });
}

// Usuario que llama (por su sesión). null si no hay sesión válida.
export async function caller(req: Request) {
  const tok = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!tok) return null;
  const { data, error } = await admin().auth.getUser(tok);
  if (error || !data?.user) return null;
  return data.user;
}

export async function getSetting<T = Record<string, unknown>>(db: SupabaseClient, key: string): Promise<T> {
  const { data } = await db.from('settings').select('value').eq('key', key).maybeSingle();
  return (data?.value ?? {}) as T;
}

// Secreto: primero la variable de entorno (Edge Function secrets); si está vacía, la bóveda de Supabase (Vault),
// con el mismo nombre en minúsculas (p. ej. STRIPE_WEBHOOK_SECRET → stripe_webhook_secret). Solo en el servidor.
const secretCache = new Map<string, string>();
export async function secret(name: string, db: SupabaseClient = admin()): Promise<string> {
  const e = env(name);
  if (e) return e;
  if (secretCache.has(name)) return secretCache.get(name)!;
  const { data, error } = await db.rpc('server_secret', { p_name: name.toLowerCase() });
  if (error) { console.error('server_secret', name, error.message); return ''; }
  const v = String(data || '');
  if (v) secretCache.set(name, v);
  return v;
}

// Precio que se cobra ahora mismo, en céntimos (sale del panel de administración).
export async function currentPrice(db: SupabaseClient) {
  const p = await getSetting<{ regular: number; offer: number; offerActive: boolean; currency: string; vatRate?: number }>(db, 'price');
  const eur = p.offerActive && p.offer > 0 && p.offer < p.regular ? p.offer : p.regular;
  return { cents: Math.round(eur * 100), currency: (p.currency || 'EUR').toUpperCase(), vatRate: p.vatRate ?? 21 };
}

export const BILLING_FIELDS = ['bill_type', 'bill_name', 'bill_doc_type', 'bill_doc', 'bill_address', 'bill_zip', 'bill_city', 'bill_province', 'bill_country'] as const;
export const SNAPSHOT_FIELDS = [...BILLING_FIELDS, 'bill_vat_eu', 'phone'] as const;
export function billingMissing(p: Record<string, unknown>) {
  const miss: string[] = BILLING_FIELDS.filter((k) => !String(p?.[k] ?? '').trim());
  if (String(p?.bill_country || 'ESP') === 'ESP' && p?.bill_doc && !validSpanishDoc(String(p.bill_doc))) miss.push('bill_doc');
  return miss;
}

// NIF, NIE o CIF español (misma comprobación que en la página, repetida en el servidor).
export function validSpanishDoc(doc: string) {
  doc = doc.toUpperCase().replace(/[\s.-]/g, '');
  const L = 'TRWAGMYFPDXBNJZSQVHLCKE';
  if (/^\d{8}[A-Z]$/.test(doc)) return L[+doc.slice(0, 8) % 23] === doc[8];
  if (/^[XYZ]\d{7}[A-Z]$/.test(doc)) return L[+('XYZ'.indexOf(doc[0]) + doc.slice(1, 8)) % 23] === doc[8];
  return /^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/.test(doc) || /^[KLM]\d{7}[A-Z]$/.test(doc);
}

export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

// Base de la API de Stripe (se puede cambiar solo para pruebas automáticas).
export const STRIPE_API = () => env('STRIPE_API_BASE', 'https://api.stripe.com');
