// Los controles de la respuesta, antes de que salga. Un modelo chico a veces dice que hizo algo
// que no hizo («te anoté los lomitos») o inventa una cifra. Lo que la respuesta afirma tiene que
// coincidir con lo que la base registró: si no, se le pide que la corrija, y si no la corrige,
// no sale.

import { gs } from '../formato.ts';
import { montosSinRespaldo } from './cifras.ts';
import type { PedidoBase } from './tipos.ts';

export type Hechos = {
  /** En este turno se agregó algo al pedido (con éxito). */
  agrego: boolean;
  /** En este turno se confirmó el pedido, o el último pedido ya estaba confirmado. */
  confirmado: boolean;
  /** Montos y números que salieron de la base. */
  respaldo: Set<number>;
};

export type Revision = {
  cifras: number[];
  agregoSinAgregar: boolean;
  confirmoSinConfirmar: boolean;
  numerosAjenos: number[];
};

const sinTildes = (t: string) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** Las oraciones que afirman (las preguntas no cuentan: «¿te lo anoto?» no dice que lo anotó). */
function afirmaciones(texto: string) {
  return sinTildes(texto)
    .split(/(?<=[.!?\n])/)
    .map(o => o.trim())
    .filter(o => o.length > 0 && !o.endsWith('?') && !o.startsWith('¿'));
}

const DICE_QUE_AGREGO = /\b(agregue|agregando|agregad[oa]s?|anote|anotad[oa]s?|anotando|sume|sumad[oa]s?|te (lo|la|los|las) (agrego|anoto|sumo))\b/;
const DICE_QUE_CONFIRMO = /\b(confirmad[oa]|confirme (tu|el) pedido)\b/;
const NUMERO_DE_PEDIDO = /\bpedido\s*(?:n(?:ro|umero|[o°º])?\.?\s*)?(\d{1,6})\b/g;

export function revisar(texto: string, h: Hechos): Revision {
  const oraciones = afirmaciones(texto);
  const numeros = [...sinTildes(texto).matchAll(NUMERO_DE_PEDIDO)].map(m => Number(m[1]));
  return {
    cifras: montosSinRespaldo(texto, h.respaldo),
    agregoSinAgregar: !h.agrego && oraciones.some(o => DICE_QUE_AGREGO.test(o)),
    confirmoSinConfirmar: !h.confirmado && oraciones.some(o => DICE_QUE_CONFIRMO.test(o)),
    numerosAjenos: [...new Set(numeros.filter(n => !h.respaldo.has(n)))],
  };
}

export function hayProblemas(r: Revision) {
  return r.cifras.length > 0 || r.agregoSinAgregar || r.confirmoSinConfirmar || r.numerosAjenos.length > 0;
}

/** Lo grave: lo que no puede salir aunque el resto esté bien. */
export function esGrave(r: Revision) {
  return r.cifras.length > 0 || r.confirmoSinConfirmar || r.numerosAjenos.length > 0;
}

/** El mensaje que vuelve al modelo para que corrija. */
export function pedidoDeCorreccion(r: Revision) {
  const partes: string[] = [];
  if (r.cifras.length) partes.push(`tiene montos que no salieron de ninguna herramienta (${r.cifras.map(gs).join(', ')}); para un total, agregá los productos al pedido y usá el que devuelve`);
  if (r.agregoSinAgregar) partes.push('dice que anotaste o agregaste productos, pero en este turno no llamaste a agregar_al_pedido: si el cliente pidió productos, agregalos ahora (una llamada por producto); si no, no digas que los agregaste');
  if (r.confirmoSinConfirmar) partes.push('dice que el pedido está confirmado, pero confirmar_pedido no lo confirmó: no lo digas hasta que devuelva el número');
  if (r.numerosAjenos.length) partes.push(`nombra el pedido ${r.numerosAjenos.join(', ')}, que no es el número que dio la base`);
  return `Control de la respuesta: tu última respuesta no se mandó porque ${partes.join('; además, ')}. Corregí lo que haga falta con las herramientas y escribí la respuesta de nuevo.`;
}

/** Para el riel: qué se corrigió o qué se frenó. */
export function resumenDelControl(antes: Revision, despues: Revision | null) {
  const que = [
    antes.cifras.length ? `un monto que no salió de la base (${antes.cifras.map(gs).join(', ')})` : null,
    antes.agregoSinAgregar ? 'decir que anotó sin anotar' : null,
    antes.confirmoSinConfirmar ? 'decir que confirmó sin confirmar' : null,
    antes.numerosAjenos.length ? `un número de pedido que no existe (${antes.numerosAjenos.join(', ')})` : null,
  ].filter(Boolean).join(' y ');
  return despues && !hayProblemas(despues) ? `corrigió ${que}` : `frenó ${que}`;
}

/** Lo que sale si el modelo no corrigió: escrito con lo que dice la base, sin inventar nada. */
export function respuestaDeRespaldo(r: Revision, pedido: PedidoBase | null) {
  const conPedido = pedido && pedido.estado === 'armando' && pedido.items.length > 0;
  if (esGrave(r)) return conPedido ? `Te paso el detalle con los precios del sistema:\n${pedido.resumen}` : null;
  if (!conPedido) return 'Disculpá, no llegué a anotar tu pedido. ¿Me lo repetís con las cantidades?';
  return pedido.faltantes.length === 0
    ? `Así va tu pedido, según el sistema:\n${pedido.resumen}\n¿Lo confirmo?`
    : `Así va tu pedido, según el sistema:\n${pedido.resumen}\nPara terminar me falta saber: ${pedido.faltantes.join(', ')}.`;
}
