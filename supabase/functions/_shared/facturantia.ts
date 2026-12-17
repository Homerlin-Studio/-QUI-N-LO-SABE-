// Facturas con la API Verifactu de Facturantia (https://www.facturantia.com/api_verifactu.php).
// Se envía un XML con una proforma (EsquemaProformas.xsd) y la acción «emitir»; Facturantia la convierte
// en factura, la registra en Verifactu y devuelve su número y el QR de la AEAT.
import { env } from './util.ts';

const x = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]!));
const n2 = (v: number) => v.toFixed(2);
const EU = ['AUT', 'BEL', 'BGR', 'HRV', 'CYP', 'CZE', 'DNK', 'EST', 'FIN', 'FRA', 'DEU', 'GRC', 'HUN', 'IRL', 'ITA', 'LVA', 'LTU', 'LUX', 'MLT', 'NLD', 'POL', 'PRT', 'ROU', 'SVK', 'SVN', 'SWE'];

export type Billing = {
  bill_type: 'F' | 'J'; bill_name: string; bill_doc_type: string; bill_doc: string;
  bill_address: string; bill_zip: string; bill_city: string; bill_province: string; bill_country: string; email?: string;
};

export function configured() {
  return !!(env('FACTURANTIA_EMAIL') && env('FACTURANTIA_TOKEN') && env('FACTURANTIA_EMPRESA'));
}

export type InvoiceInput = {
  externalId: string; serie: string; ejercicio: string; baseCents: number; taxCents: number; totalCents: number; vatRate: number;
  concept: string; billing: Billing; method: string; date: Date;
};

export function buildXml(o: InvoiceInput) {
  if (o.baseCents + o.taxCents !== o.totalCents) throw new Error('importes que no cuadran');
  const year = o.ejercicio;
  const day = o.date.toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' }); // AAAA-MM-DD en hora de Madrid
  const total = o.totalCents / 100, base = o.baseCents / 100, iva = o.taxCents / 100;
  const b = o.billing;
  const country = (b.bill_country || 'ESP').toUpperCase();
  const residence = country === 'ESP' ? 'R' : EU.includes(country) ? 'U' : 'E';
  const docType = country === 'ESP' ? (b.bill_doc_type === 'nie' ? 'nie' : 'nif') : (b.bill_doc_type && !['nif', 'nie'].includes(b.bill_doc_type) ? b.bill_doc_type : residence === 'U' ? '02' : '04');
  const tax = `<impuestos_repercutidos><impuesto_repercutido><impuesto>IVA</impuesto><porcentaje>${o.vatRate}</porcentaje><importe>${n2(iva)}</importe><base_imponible>${n2(base)}</base_imponible><recargo_equivalencia_importe>0.00</recargo_equivalencia_importe><importe_especial>0.00</importe_especial><importe_total>${n2(iva)}</importe_total></impuesto_repercutido></impuestos_repercutidos>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<proformas><proforma>
<external_id>${x(o.externalId)}</external_id>
<serie_factura>${x(o.serie)}</serie_factura>
<ejercicio>${year}</ejercicio>
<fecha_emision>${day}</fecha_emision>
<fecha_vencimiento>${day}</fecha_vencimiento>
<fecha_operacion>${day}</fecha_operacion>
<descripcion_general>${x(o.concept)}</descripcion_general>
<tipo_factura>F1</tipo_factura>
<permitir_email_y_afc>1</permitir_email_y_afc>
<cliente>
<tipo_persona>${b.bill_type === 'J' ? 'J' : 'F'}</tipo_persona>
<nombre>${x(b.bill_name.slice(0, 50))}</nombre>
<tipo_documento>${docType}</tipo_documento>
<numero_documento>${x(b.bill_doc.slice(0, 20))}</numero_documento>
<tipo_residencia>${residence}</tipo_residencia>
<codigo_pais>${x(country)}</codigo_pais>
<provincia>${x(b.bill_province.slice(0, 50))}</provincia>
<poblacion>${x(b.bill_city.slice(0, 50))}</poblacion>
<domicilio>${x(b.bill_address.slice(0, 50))}</domicilio>
<cp>${x(b.bill_zip)}</cp>
${b.email ? `<email>${x(b.email)}</email>` : ''}
</cliente>
<conceptos><concepto>
<descripcion>${x(o.concept)}</descripcion>
<unidad_medida>01</unidad_medida>
<unidades>1</unidades>
<base_unidad>${n2(base)}</base_unidad>
${tax}
<total_impuestos_repercutidos>${n2(iva)}</total_impuestos_repercutidos>
<importe_bruto>${n2(base)}</importe_bruto>
<base_imponible>${n2(base)}</base_imponible>
<importe_total>${n2(total)}</importe_total>
</concepto></conceptos>
<importe_bruto>${n2(base)}</importe_bruto>
<total_descuentos>0</total_descuentos>
<total_cargos>0</total_cargos>
<total_importe_bruto>${n2(base)}</total_importe_bruto>
${tax}
<total_impuestos_repercutidos>${n2(iva)}</total_impuestos_repercutidos>
<total_impuestos_retenidos>0</total_impuestos_retenidos>
<importe_total>${n2(total)}</importe_total>
<total_subvenciones>0</total_subvenciones>
<total_anticipos>0</total_anticipos>
<total_a_pagar>${n2(total)}</total_a_pagar>
<total_suplidos>0</total_suplidos>
<total_gastos_financieros>0</total_gastos_financieros>
<total_retencion>0</total_retencion>
<total_pagos_especie>0</total_pagos_especie>
<total_a_ejecutar>${n2(total)}</total_a_ejecutar>
<forma_pago><metodo>${o.method}</metodo></forma_pago>
</proforma></proformas>`;
}

// Enlace al PDF en el área de cliente de Facturantia (se puede construir de antemano).
export function pdfLink(auid: string, externalId: string, doc: string, year: string) {
  const q = new URLSearchParams({ auid, aen: env('FACTURANTIA_EMPRESA'), aej: year, aeid: externalId, acn: doc });
  return 'https://www.facturantia.com/ver_afc_api.php?' + q.toString();
}

// Error con resultado incierto (timeout, corte de red, error 5xx): la factura pudo emitirse. No se reintenta a ciegas.
export class Uncertain extends Error {}

export async function emitInvoice(o: InvoiceInput, timeoutMs = Number(env('FACTURANTIA_TIMEOUT_MS', '30000'))) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response, text: string;
  try {
    res = await fetch(env('FACTURANTIA_API_URL', 'https://www.facturantia.com/API/proformas_receptor.php'), {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'Content-Type': 'application/xml',
        'X-Usuario-Email': env('FACTURANTIA_EMAIL'),
        'X-Token': env('FACTURANTIA_TOKEN'),
        'X-Empresa-Nombre': env('FACTURANTIA_EMPRESA'),
        'X-Empresa-Ejercicio': o.ejercicio,
        'X-Accion': 'emitir',
      },
      body: buildXml(o),
    });
    text = await res.text();
  } catch (e) {
    throw new Uncertain('sin respuesta de Facturantia: ' + String((e as Error).message || e));
  } finally { clearTimeout(t); }
  if (res.status >= 500) throw new Uncertain(`Facturantia respondió ${res.status}`);
  let data: Record<string, any> = {};
  try { data = JSON.parse(text); } catch { throw new Uncertain('respuesta no válida de Facturantia: ' + text.slice(0, 200)); }
  if (!res.ok || data.estado_envio_facturantia !== 'CORRECTO') {
    throw new Error(String(data.mensaje_error || data.mensaje_atencion || text || res.status).slice(0, 500));
  }
  const number = data.numeros_facturas?.[o.externalId] ?? null;
  const qr = data.enlaces_qr?.[o.externalId] ?? null;
  if (!number) throw new Uncertain('Facturantia no devolvió número para ' + o.externalId);
  return { number: number as string, qr: qr as string | null, status: res.status };
}
