// El modo sin IA: cuando la IA no está disponible (sin créditos, tope de gasto, caída del
// proveedor, Ollama apagado), el asistente sigue atendiendo con reglas simples y lo dice.
//
// Usa las mismas herramientas que el modelo, así que las cifras siguen saliendo de la base y
// pasan por los mismos controles. Entiende lo básico: pedidos con cantidad («2 lomitos árabes»),
// envío o retiro, forma de pago, confirmar, horario, envíos a un barrio, preguntas que están en
// la base de conocimiento y pedir una persona. Lo que no entiende, se lo pasa a una persona.

import type { MensajeModelo, Modelo, Paso } from './tipos.ts';

export const AVISO_SIN_IA = '(Respuesta automática: el asistente con IA no está disponible en este momento.)';

const plano = (t: string) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

const NUMEROS: Record<string, number> = {
  un: 1, una: 1, uno: 1, unos: 1, unas: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9,
  diez: 10, doce: 12, quince: 15, veinte: 20, treinta: 30, docena: 12,
};
const CANTIDAD = `\\d{1,3}(?:[.,]\\d+)?|${Object.keys(NUMEROS).sort((a, b) => b.length - a.length).join('|')}`;
const UNIDAD = /^(bolsas?|metros?|mts?|kilos?|kg|cajas?|barras?|unidades?|rollos?|pares?)$/;
/** Lo que se dice antes del producto: «tienen cable de 4mm» → «cable de 4mm». */
const VERBOS = /^(hola|buenas|buen dia|tienen|tenes|tenés|hay|quiero|quisiera|necesito|dame|me das|me pasas|mandame|vendes|venden|aipota)\s+/;

type Resultado = { nombre: string; entrada: Record<string, unknown>; datos: Record<string, unknown> & { error?: string } };

/** Lo que escribió el cliente desde la última respuesta, y lo que ya se hizo en este turno. */
function leer(historial: MensajeModelo[]) {
  const iEstado = historial.findIndex(m => m.rol === 'estado');
  const corte = iEstado >= 0 ? iEstado : historial.length;
  const textos: string[] = [];
  for (let i = corte - 1; i >= 0; i--) {
    const m = historial[i];
    if (m.rol === 'cliente') textos.unshift(m.texto);
    else if (m.rol === 'asistente') break;
  }
  const llamadas = new Map<string, { nombre: string; entrada: Record<string, unknown> }>();
  for (const m of historial.slice(corte)) {
    if (m.rol === 'asistente') for (const l of m.llamadas ?? []) llamadas.set(l.id, { nombre: l.nombre, entrada: l.entrada });
  }
  const hechos: Resultado[] = [];
  for (const m of historial.slice(corte)) {
    if (m.rol !== 'herramienta') continue;
    let datos: Resultado['datos'] = {};
    try { datos = JSON.parse(m.resultado); } catch { /* resultado que no es JSON: queda vacío */ }
    hechos.push({ nombre: m.nombre, entrada: llamadas.get(m.id)?.entrada ?? {}, datos });
  }
  return { texto: textos.join('\n'), hechos };
}

/**
 * «2 lomitos árabes y una coca grande» → [{2, lomitos árabes}, {1, coca grande}]. Si la cantidad
 * viene sola con su unidad («necesito 30 metros»), el producto es lo que nombró en otra parte del
 * mensaje («tienen cable de 4mm?»): nunca la unidad, que se confunde con otro producto.
 */
export function renglonesPedidos(texto: string) {
  const t = plano(texto);
  // Se corta en frases (también en los signos de pregunta: «¿tienen cable de 4mm? necesito 30 metros»).
  const partes = t.split(/[,;.¿?¡!\n]|\s+y\s+|\s+ha\s+|\s+mas\s+/).map(p => p.trim()).filter(Boolean);
  const conCantidad = new RegExp(`(?:^|\\s)(${CANTIDAD})\\s+(?:(?:bolsas?|metros?|kilos?|cajas?|barras?|unidades?|rollos?)\\s+)?(?:de\\s+)?([a-zñ][a-zñ0-9 /"',.-]{0,60})?`);
  const renglones: { cantidad: number; que: string }[] = [];
  const sueltos: string[] = [];
  for (const parte of partes) {
    const m = parte.match(conCantidad);
    if (!m) {
      const producto = parte.replace(VERBOS, '').replace(VERBOS, '').trim();
      if (producto.length >= 3 && !/^(para|con|pago|mandalo|gracias)/.test(producto)) sueltos.push(producto);
      continue;
    }
    const cantidad = /^\d/.test(m[1]) ? Number(m[1].replace(',', '.')) : NUMEROS[m[1]];
    let que = (m[2] ?? '')
      .replace(/\b(para retirar|para llevar|por favor|porfa|nomas|nada mas|gracias|con envio.*|para (hoy|ahora|la noche).*|a (las|la) .*)$/g, '')
      .trim();
    if (!que || UNIDAD.test(que)) que = sueltos.shift() ?? '';
    if (cantidad > 0 && que.length >= 2) renglones.push({ cantidad, que });
  }
  return renglones;
}

const QUIERE_PERSONA = /\b(persona|humano|alguien del local|encargad|dueno|reclamo|queja|problema|estafa|devolucion|no anda|no funciona|llego mal|llegaron (frias|mal))/;
const CONFIRMA = /^\s*(si|sii+|dale|ok|okey|confirmo|confirmar|listo|de una|perfecto|esta bien|correcto|si,? confirm)/;
const PAGO: [RegExp, string][] = [[/\befectivo\b/, 'efectivo'], [/\b(pos|tarjeta|debito|credito)\b/, 'pos'], [/\btransferencia\b/, 'transferencia']];
const RETIRA = /\b(retir|paso a buscar|lo busco|la busco|los busco|voy a buscar|para llevar)/;
const PIDE_ENVIO = /\b(mand(a|en)(lo|la|los|melo|mela)|envi(a|en)(lo|la|los)|traemelo|para (enviar|delivery))\b/;
const PREGUNTA_ENVIO = /\b(delivery|envio|envian|mandan|llegan|hacen envio|cuanto sale el envio)\b/;
const HORARIO = /\b(horario|abren|abierto|cierran|hasta que hora|a que hora)\b/;

/**
 * Para envíos se le pasa a la base el mensaje entero: la búsqueda de zonas encuentra el barrio o la
 * ciudad dentro de la frase («mandalo a sajonia, cerca de la plaza»). Si no hay ninguno, no hay envío.
 */
function lugarEn(texto: string) {
  return texto.replace(/\s+/g, ' ').trim().slice(0, 80);
}

function paso(texto: string, llamadas: { nombre: string; entrada?: Record<string, unknown> }[] = []): Paso {
  return {
    texto,
    llamadas: llamadas.map((l, i) => ({ id: `sin-ia-${Date.now().toString(36)}-${i}`, nombre: l.nombre, entrada: l.entrada ?? {} })),
    tokensEntrada: 0,
    tokensSalida: 0,
  };
}

function conAviso(texto: string) {
  return `${texto}\n\n${AVISO_SIN_IA}`;
}

type Pedido = { estado?: string; numero?: number; total?: string; resumen?: string; faltan_para_confirmar?: string[]; programado_para?: string };

function textoDelPedido(p: Pedido) {
  if (p.estado === 'confirmado') {
    return `¡Listo! Tu pedido ${p.numero} está confirmado. Total: ${p.total}.${p.programado_para ? ` Queda para ${p.programado_para}, cuando abre el local.` : ''}`;
  }
  const falta = p.faltan_para_confirmar ?? [];
  return `Así va tu pedido, según el sistema:\n${p.resumen}\n${falta.length ? `Para terminar me falta saber: ${falta.join(', ')}.` : '¿Lo confirmo?'}`;
}

/** Arma la respuesta con lo que devolvieron las herramientas de este turno. */
function responder(hechos: Resultado[]): string | null {
  const ultimo = (nombre: string) => hechos.findLast(h => h.nombre === nombre);
  const partes: string[] = [];

  if (ultimo('pasar_a_persona') && !ultimo('pasar_a_persona')!.datos.error) {
    return 'Le paso tu mensaje a una persona del local, que te va a escribir por acá.';
  }
  // Los errores de la base están escritos para el asistente; los que el cliente no tiene por qué leer así, se traducen.
  const errores = hechos.filter(h => h.datos.error && h.nombre !== 'confirmar_pedido')
    .map(h => /^No hay envío a/.test(h.datos.error!) ? 'A ese lugar no llegamos con el envío. Podés retirar en el local.' : h.datos.error!);
  const pedido = [...hechos].reverse().find(h => !h.datos.error && typeof h.datos.resumen === 'string')?.datos as Pedido | undefined;
  const confirmo = ultimo('confirmar_pedido');

  if (confirmo && !confirmo.datos.error) return textoDelPedido(confirmo.datos as Pedido);
  if (errores.length) partes.push(errores.join(' '));
  if (pedido && (hechos.some(h => ['agregar_al_pedido', 'fijar_entrega', 'fijar_pago', 'ver_pedido'].includes(h.nombre)))) {
    partes.push(textoDelPedido(pedido));
    return partes.join('\n');
  }

  const envio = ultimo('cotizar_envio');
  if (envio) {
    const d = envio.datos as { hay_envio?: boolean; lugar?: string; costo?: string; demora?: string };
    partes.push(d.hay_envio
      ? `Sí, llegamos a ${d.lugar}: el envío cuesta ${d.costo} y tarda ${d.demora}.`
      : 'A ese lugar no llegamos con el envío. Podés retirar en el local.');
  }
  const horario = ultimo('consultar_horario');
  if (horario) {
    const d = horario.datos as { abierto_ahora?: boolean; cierra_a?: string; vuelve_a_abrir?: string; horario_de_hoy?: string };
    partes.push(`Hoy: ${d.horario_de_hoy}. ${d.abierto_ahora ? `Ahora estamos abiertos hasta las ${d.cierra_a}.` : `Ahora estamos cerrados; abrimos ${d.vuelve_a_abrir}.`}`);
  }
  const noHay = hechos
    .filter(h => h.nombre === 'buscar_productos' && typeof h.entrada.cantidad === 'number' && !((h.datos.resultados as unknown[] | undefined) ?? []).length)
    .map(h => `«${h.entrada.texto}»`);
  if (noHay.length) partes.push(`No encontré ${noHay.join(' ni ')} en el catálogo.`);

  const conocimiento = ultimo('consultar_conocimiento');
  // Sin IA no hay quién juzgue si una respuesta viene al caso: solo las de relevancia alta.
  const respuestas = ((conocimiento?.datos.respuestas as { tema: string; respuesta: string; relevancia?: string }[] | undefined) ?? [])
    .filter(r => r.relevancia === 'alta');
  const busqueda = ultimo('buscar_productos');
  const productos = (busqueda?.datos.resultados as { producto: string; precio: string; stock?: string }[] | undefined) ?? [];

  if (respuestas.length) partes.push(respuestas[0].respuesta);
  if (productos.length && !respuestas.length) {
    partes.push(`Esto es lo que tenemos:\n${productos.slice(0, 4).map(p => `• ${p.producto}: ${p.precio}${p.stock === 'sin stock' ? ' (sin stock)' : ''}`).join('\n')}\nPara pedir, escribí la cantidad y el producto, por ejemplo: «2 ${productos[0].producto.toLowerCase()}».`);
  }
  return partes.length ? partes.join('\n') : null;
}

export function modeloSinIA(): Modelo {
  return {
    nombre: 'sin-ia',
    async paso(historial) {
      const { texto, hechos } = leer(historial);
      const t = plano(texto);

      // Segunda vuelta: ya se buscó lo que pidió con cantidad; ahora se agrega lo que se encontró.
      const pendientes = hechos.filter(h => h.nombre === 'buscar_productos' && typeof h.entrada.cantidad === 'number');
      if (pendientes.length && !hechos.some(h => h.nombre === 'agregar_al_pedido')) {
        const agregar = pendientes.flatMap(h => {
          const r = (h.datos.resultados as { codigo: string }[] | undefined) ?? [];
          return r.length ? [{ nombre: 'agregar_al_pedido', entrada: { codigo: r[0].codigo, cantidad: h.entrada.cantidad } }] : [];
        });
        if (agregar.length) return paso('', agregar);
      }
      // Confirmación: si el pedido ya tiene todo, se confirma.
      const visto = hechos.findLast(h => h.nombre === 'ver_pedido');
      if (visto && CONFIRMA.test(t) && !hechos.some(h => h.nombre === 'confirmar_pedido')) {
        const falta = (visto.datos.faltan_para_confirmar as string[] | undefined) ?? ['productos'];
        if (falta.length === 0) return paso('', [{ nombre: 'confirmar_pedido' }]);
      }

      if (hechos.length > 0) {
        const respuesta = responder(hechos);
        if (respuesta) return paso(conAviso(respuesta));
        if (!hechos.some(h => h.nombre === 'pasar_a_persona')) {
          return paso('', [{ nombre: 'pasar_a_persona', entrada: { motivo: 'El asistente estaba sin IA y no entendió el mensaje' } }]);
        }
        return paso(conAviso('Le paso tu mensaje a una persona del local, que te va a escribir por acá.'));
      }

      // Primera vuelta: qué pide el mensaje.
      if (!t.trim()) return paso(conAviso('¡Hola! ¿En qué te ayudo?'));
      if (QUIERE_PERSONA.test(t)) {
        return paso('', [{ nombre: 'pasar_a_persona', entrada: { motivo: `Pidió una persona o tiene un reclamo (modo sin IA): «${texto.slice(0, 120)}»` } }]);
      }
      if (CONFIRMA.test(t) && t.length < 40) return paso('', [{ nombre: 'ver_pedido' }]);

      const llamadas: { nombre: string; entrada?: Record<string, unknown> }[] = [];
      const renglones = renglonesPedidos(texto);
      for (const r of renglones) llamadas.push({ nombre: 'buscar_productos', entrada: { texto: r.que, cantidad: r.cantidad } });
      const pago = PAGO.find(([re]) => re.test(t));
      if (pago) llamadas.push({ nombre: 'fijar_pago', entrada: { forma: pago[1] } });
      if (RETIRA.test(t)) llamadas.push({ nombre: 'fijar_entrega', entrada: { entrega: 'retiro' } });
      else if (PIDE_ENVIO.test(t) || (PREGUNTA_ENVIO.test(t) && renglones.length)) {
        // Si está pidiendo, el envío va al pedido; si solo pregunta, se cotiza.
        llamadas.push({ nombre: 'fijar_entrega', entrada: { entrega: 'envio', lugar: lugarEn(texto), direccion: texto.slice(0, 200) } });
      } else if (PREGUNTA_ENVIO.test(t)) {
        llamadas.push({ nombre: 'cotizar_envio', entrada: { lugar: lugarEn(texto) } });
      }
      if (HORARIO.test(t)) llamadas.push({ nombre: 'consultar_horario' });
      if (llamadas.length === 0) {
        if (/^\s*(hola|buenas|buen dia|buenos dias|buenas tardes|buenas noches|mbaeichapa)\b/.test(t) && t.length < 30) {
          return paso(conAviso('¡Hola! ¿Qué necesitás? Podés escribir lo que querés pedir, por ejemplo: «2 lomitos árabes».'));
        }
        llamadas.push({ nombre: 'buscar_productos', entrada: { texto: texto.slice(0, 80) } }, { nombre: 'consultar_conocimiento', entrada: { pregunta: texto.slice(0, 120) } });
      }
      return paso('', llamadas);
    },
  };
}
