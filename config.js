// Ajustes de tvshow.es.
// El precio de aquí es solo el valor por defecto: cuando Supabase está conectado, la web lo lee del
// panel de administración (Ajustes) y este bloque solo se usa si el servidor no responde.
window.TVSHOW_CONFIG = {
  price: {
    regular: 39.95,        // precio normal (se muestra tachado mientras haya oferta)
    offer: 19.95,          // precio de la oferta
    offerActive: true,     // false = sin oferta: se cobra y se muestra solo el precio normal
    offerLabel: 'Oferta de lanzamiento',
    currency: 'EUR',
    vatIncluded: true      // los precios ya llevan el IVA
  },
  // Conexión con Supabase. Son datos PÚBLICOS (URL del proyecto y clave «publishable» o «anon»):
  // pueden ir en la web sin problema. La clave secreta (service_role / secret) NUNCA va aquí.
  // Mientras estén vacíos, la tienda y el control de licencias están apagados y el juego funciona como hasta ahora.
  supabaseUrl: 'https://axonmfixbleeriudnycl.supabase.co',
  supabaseKey: 'sb_publishable_Yi1Z57v_gpjddv-L0QAiTA_43KXNyhG',
  contactEmail: 'info@homerlin.com'
};
