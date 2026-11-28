// El control de cifras. Antes de que salga una respuesta, cada monto en guaraníes que el asistente
// escribió tiene que haber salido de la base en esta conversación (un precio del catálogo, un
// importe, un costo de envío, un total) o de lo que el negocio dejó escrito. Si no, no sale.

/**
 * Los montos en guaraníes de un texto. Cuenta como monto lo que lleva «Gs.», «₲» o «guaraníes»
 * al lado, lo escrito con punto de miles (28.000) y «56 mil». No cuenta los números sueltos:
 * «30 minutos», «el pedido 47» o un teléfono no son plata.
 */
export function montosEn(texto: string): number[] {
  const montos: number[] = [];
  const conMarca = /(?:gs\.?|₲|g\$)\s*(\d{1,3}(?:[.\s]\d{3})+|\d+)(?!\s*[.,]?\d)|(\d{1,3}(?:[.\s]\d{3})+|\d+)\s*(?:gs\b\.?|₲|guaran[ií]es)/giu;
  const conMiles = /(?<![\d.,])(\d{1,3}(?:\.\d{3})+)(?![\d]|,\d)/gu;
  const conMil = /(?<![\d.,])(\d{1,3}(?:,\d)?)\s*mil\b/giu;

  for (const m of texto.matchAll(conMarca)) montos.push(entero(m[1] ?? m[2]));
  for (const m of texto.matchAll(conMiles)) montos.push(entero(m[1]));
  for (const m of texto.matchAll(conMil)) montos.push(Math.round(Number(m[1].replace(',', '.')) * 1000));
  return [...new Set(montos)].filter(n => Number.isFinite(n) && n > 0);
}

function entero(t: string) {
  return Number(t.replace(/[.\s]/g, ''));
}

/** Los montos de la respuesta que no salieron de ningún lado. */
export function montosSinRespaldo(texto: string, permitidos: Iterable<number>) {
  const ok = new Set(permitidos);
  return montosEn(texto).filter(n => !ok.has(n));
}

/** Todos los enteros de un dato de la base (un resultado guardado de una acción, por ejemplo). */
export function enterosEn(dato: unknown, salida: number[] = []): number[] {
  if (typeof dato === 'number' && Number.isInteger(dato)) salida.push(dato);
  else if (typeof dato === 'string') salida.push(...montosEn(dato));
  else if (Array.isArray(dato)) for (const d of dato) enterosEn(d, salida);
  else if (dato && typeof dato === 'object') for (const d of Object.values(dato)) enterosEn(d, salida);
  return salida;
}
