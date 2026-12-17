// Tratamiento fiscal de la venta (licencia digital = servicio prestado por vía electrónica), decidido SOLO en el servidor.
//  - nacional: España (incluidas Canarias, Ceuta y Melilla, por decisión del usuario): IVA 21 % incluido en el precio.
//  - ue_b2b:   empresa de otro país de la UE con NIF-IVA válido en VIES y emisor en el ROI: inversión del sujeto pasivo (S2, clave 01, IVA 0 %).
//  - ue_oss:   particular (o empresa sin NIF-IVA válido) de otro país de la UE con emisor en el OSS: no sujeta en España (N2, clave 17),
//              sin impuestos repercutidos; base = importe cobrado; IVA del país de destino guardado aparte para la declaración OSS.
//  - fuera_ue: cliente fuera de la UE: no sujeta por reglas de localización (N2, clave 01), base = importe cobrado.
// El precio es final (lo que se cobra no cambia); solo cambia cómo se reparte en la factura.
export const EU = ['AUT', 'BEL', 'BGR', 'HRV', 'CYP', 'CZE', 'DNK', 'EST', 'FIN', 'FRA', 'DEU', 'GRC', 'HUN', 'IRL', 'ITA', 'LVA', 'LTU', 'LUX', 'MLT', 'NLD', 'POL', 'PRT', 'ROU', 'SVK', 'SVN', 'SWE'];
// Prefijo del NIF-IVA (VIES) por país ISO-3. Grecia usa EL.
export const VAT_PREFIX: Record<string, string> = { AUT: 'AT', BEL: 'BE', BGR: 'BG', HRV: 'HR', CYP: 'CY', CZE: 'CZ', DNK: 'DK', EST: 'EE', FIN: 'FI', FRA: 'FR', DEU: 'DE', GRC: 'EL', HUN: 'HU', IRL: 'IE', ITA: 'IT', LVA: 'LV', LTU: 'LT', LUX: 'LU', MLT: 'MT', NLD: 'NL', POL: 'PL', PRT: 'PT', ROU: 'RO', SVK: 'SK', SVN: 'SI', SWE: 'SE' };

export type Treatment = {
  tax_treatment: 'nacional' | 'ue_b2b' | 'ue_oss' | 'fuera_ue';
  base_cents: number; tax_cents: number; tax_rate: number;
  vies_valid?: boolean | null; dest_country?: string | null; dest_vat_rate?: number | null; dest_base_cents?: number | null; dest_tax_cents?: number | null;
};

export function splitVat(totalCents: number, rate: number) {
  const base = Math.round(totalCents / (1 + rate / 100));
  return { base, tax: totalCents - base };
}

export function decide(o: { country: string; billType: string; vatEu?: string | null; viesValid: boolean | null; totalCents: number; spainRate: number; roi: boolean; oss: boolean; ossRates: Record<string, number> }): Treatment | { error: string } {
  const c = (o.country || 'ESP').toUpperCase();
  if (c === 'ESP') { const s = splitVat(o.totalCents, o.spainRate); return { tax_treatment: 'nacional', base_cents: s.base, tax_cents: s.tax, tax_rate: o.spainRate }; }
  if (EU.includes(c)) {
    if (o.billType === 'J' && o.vatEu && o.viesValid === true) {
      if (!o.roi) return { error: 'Empresa UE con NIF-IVA válido pero el emisor no está marcado en el ROI' };
      return { tax_treatment: 'ue_b2b', base_cents: o.totalCents, tax_cents: 0, tax_rate: 0, vies_valid: true, dest_country: c };
    }
    if (!o.oss) { // Sin OSS, la venta a particulares UE lleva IVA español (por debajo del umbral de 10.000 €).
      const s = splitVat(o.totalCents, o.spainRate);
      return { tax_treatment: 'nacional', base_cents: s.base, tax_cents: s.tax, tax_rate: o.spainRate, vies_valid: o.viesValid, dest_country: c };
    }
    const r = o.ossRates[c];
    if (r == null) return { error: 'Falta el tipo de IVA OSS de ' + c };
    const d = splitVat(o.totalCents, r);
    return { tax_treatment: 'ue_oss', base_cents: o.totalCents, tax_cents: 0, tax_rate: 0, vies_valid: o.viesValid, dest_country: c, dest_vat_rate: r, dest_base_cents: d.base, dest_tax_cents: d.tax };
  }
  return { tax_treatment: 'fuera_ue', base_cents: o.totalCents, tax_cents: 0, tax_rate: 0, dest_country: c };
}

// Comprobación del NIF-IVA en VIES (servicio oficial de la Comisión Europea). null = VIES no disponible.
export async function checkVies(country: string, vat: string): Promise<{ valid: boolean | null; name?: string }> {
  const cc = VAT_PREFIX[country]; if (!cc) return { valid: false };
  const num = vat.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(new RegExp('^' + cc), '');
  try {
    const base = Deno.env.get('VIES_API_URL') || 'https://ec.europa.eu/taxation_customs/vies/rest-api';
    const r = await fetch(`${base}/ms/${cc}/vat/${encodeURIComponent(num)}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) return { valid: null };
    const d = await r.json();
    if (d.userError && !['VALID', 'INVALID'].includes(d.userError)) return { valid: null }; // p. ej. MS_UNAVAILABLE
    const v = d.valid ?? d.isValid;
    return typeof v === 'boolean' ? { valid: v, name: d.name } : { valid: null };
  } catch { return { valid: null }; }
}
