// Ajustes comerciales de tvshow.es. Es el ÚNICO sitio donde se fija el precio:
// la landing lo lee de aquí. Cuando exista el panel de administración, estos valores
// vendrán del servidor (mismo formato) y este archivo quedará como valor por defecto.
window.TVSHOW_CONFIG = {
  price: {
    regular: 39.95,        // precio normal (se muestra tachado mientras haya oferta)
    offer: 19.95,          // precio de la oferta
    offerActive: true,     // false = sin oferta: se cobra y se muestra solo el precio normal
    offerLabel: 'Oferta de lanzamiento',
    currency: 'EUR',
    vatIncluded: true      // los precios ya llevan el IVA
  },
  // Enlace del botón de compra. null = la tienda aún no está abierta (se muestra un aviso).
  buyUrl: null,
  contactEmail: 'info@homerlin.com'
};
