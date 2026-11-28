// El motor del asistente: reclama la conversación, le muestra al modelo lo que pasó, ejecuta las
// herramientas que pide (cada una queda en el riel), revisa la respuesta y la manda.
//
// Lo que el motor garantiza, pase lo que pase con el modelo:
//  · Ningún monto sale sin respaldo de la base, y la respuesta no dice que anotó o confirmó algo
//    que la base no registró (controles.ts). Si el modelo no corrige, sale una respuesta escrita
//    con lo que dice la base, o la conversación pasa a una persona.
//  · Si una persona toma la conversación en el medio, la respuesta no sale (lo decide la base).
//  · Si el modelo falla, el cliente no queda hablando solo: se le avisa y pasa a una persona.
//  · Cada turno queda anotado con el modelo que respondió, los tokens y lo que costó.

import type { SupabaseClient } from '@supabase/supabase-js';
import { gs } from '../formato.ts';
import { enterosEn, montosEn } from './cifras.ts';
import { esGrave, hayProblemas, pedidoDeCorreccion, respuestaDeRespaldo, resumenDelControl, revisar, type Hechos } from './controles.ts';
import { DEFINICIONES, ejecutar, montosDelPedido, TurnoInterrumpido, type Ejecucion } from './herramientas.ts';
import { estadoAhora, instruccionesFijas, montosDeLasInstrucciones, type Horario, type Negocio } from './instrucciones.ts';
import { ModeloSeNego, type Llamada, type MensajeModelo, type Modelo, type PedidoBase, type ResultadoTurno } from './tipos.ts';

export type OpcionesMotor = {
  db: SupabaseClient;
  negocio: string;
  conversacion: string;
  modelo: Modelo;
  /** Cuánto esperar antes de empezar, para juntar los mensajes que llegan en ráfaga. */
  esperaMs?: number;
  /** Tope de pasos del modelo por turno. */
  maxPasos?: number;
  /** Tope de tiempo por turno. */
  limiteMs?: number;
};

const HISTORIA = 16;

/** Atiende la conversación mientras haya mensajes sin contestar (hasta tres turnos seguidos). */
export async function atender(op: OpcionesMotor): Promise<ResultadoTurno[]> {
  if (op.esperaMs) await new Promise(r => setTimeout(r, op.esperaMs));
  const hechos: ResultadoTurno[] = [];
  for (let vuelta = 0; vuelta < 3; vuelta++) {
    const segundos = Math.ceil((op.limiteMs ?? 110_000) / 1000) + 30;
    const { data: turno, error } = await op.db.rpc('reclamar_turno', {
      p_negocio: op.negocio, p_conversacion: op.conversacion, p_modelo: op.modelo.nombre, p_segundos: segundos });
    if (error) throw new Error(`reclamar_turno: ${error.message}`);
    if (!turno) break;
    hechos.push(await unTurno(op, turno as string));
  }
  return hechos;
}

type Cargado = { negocio: Negocio; horario: Horario | null; pedido: PedidoBase | null; historia: MensajeModelo[]; respaldo: number[]; cliente: string | null };

async function cargar(op: OpcionesMotor, turno: string): Promise<Cargado> {
  const [neg, conv, msjs, ped, hor, acc] = await Promise.all([
    op.db.from('negocios').select('id, nombre, rubro, ubicacion, formas_pago, acepta_envio, acepta_retiro, pedido_minimo_envio, envio_gratis_desde')
      .eq('id', op.negocio).single(),
    op.db.from('conversaciones').select('clientes(nombre)').eq('negocio_id', op.negocio).eq('id', op.conversacion).single(),
    op.db.from('mensajes').select('autor, texto, miembros(nombre)').eq('negocio_id', op.negocio).eq('conversacion_id', op.conversacion)
      .order('creado_en', { ascending: false }).order('n', { ascending: false }).limit(HISTORIA),
    op.db.rpc('ver_pedido', { p_negocio: op.negocio, p_turno: turno }),
    op.db.rpc('estado_horario', { p_negocio: op.negocio }),
    op.db.from('acciones').select('resultado').eq('negocio_id', op.negocio).eq('conversacion_id', op.conversacion).eq('ok', true),
  ]);
  for (const r of [neg, conv, msjs, ped, hor, acc]) if (r.error) throw new Error(r.error.message);

  const negocio = neg.data as unknown as Negocio;
  const pedido = (ped.data as { estado: string }).estado === 'sin_pedido' ? null : ped.data as PedidoBase;
  const historia: MensajeModelo[] = [];
  for (const m of [...(msjs.data ?? [])].reverse() as unknown as { autor: string; texto: string; miembros: { nombre: string } | null }[]) {
    if (m.autor === 'cliente') historia.push({ rol: 'cliente', texto: m.texto });
    else if (m.autor === 'asistente') historia.push({ rol: 'asistente', texto: m.texto });
    else if (m.autor === 'persona') historia.push({ rol: 'asistente', texto: `(Escribió ${m.miembros?.nombre ?? 'una persona'}, del local) ${m.texto}` });
  }
  const respaldo = [
    ...montosDeLasInstrucciones(negocio),
    ...(pedido ? [...montosDelPedido(pedido), ...(pedido.numero ? [pedido.numero] : [])] : []),
    ...(acc.data ?? []).flatMap(a => enterosEn(a.resultado)),
  ];
  const cliente = (conv.data as unknown as { clientes: { nombre: string | null } | null }).clientes?.nombre ?? null;
  return { negocio, horario: hor.data as Horario, pedido, historia, respaldo, cliente };
}

async function anotar(op: OpcionesMotor, turno: string, herramienta: string, entrada: unknown, ej: Pick<Ejecucion, 'ok' | 'paraModelo' | 'resumen'>) {
  const { error } = await op.db.rpc('registrar_accion', {
    p_negocio: op.negocio, p_turno: turno, p_herramienta: herramienta, p_entrada: entrada ?? {},
    p_resultado: ej.paraModelo ?? {}, p_ok: ej.ok, p_resumen: ej.resumen,
  });
  if (error) throw new Error(`registrar_accion: ${error.message}`);
}

async function unTurno(op: OpcionesMotor, turno: string): Promise<ResultadoTurno> {
  const reloj = new AbortController();
  const limite = setTimeout(() => reloj.abort(), op.limiteMs ?? 110_000);
  const estado = {
    pasos: 0, entrada: 0, salida: 0, cacheLectura: 0, cacheEscritura: 0, costo: 0,
    derivo: false, corregido: false, modelo: op.modelo.nombre,
  };
  const hechos: Hechos = { agrego: false, confirmado: false, respaldo: new Set() };
  let pedido: PedidoBase | null = null;
  const verPedido = () => pedido as PedidoBase | null;

  const cerrar = async (resultado: ResultadoTurno['resultado'], texto: string | null): Promise<ResultadoTurno> => {
    clearTimeout(limite);
    await op.db.rpc('cerrar_turno', {
      p_negocio: op.negocio, p_turno: turno, p_resultado: resultado,
      p_pasos: estado.pasos, p_tokens_entrada: estado.entrada, p_tokens_salida: estado.salida,
      p_cache_lectura: estado.cacheLectura, p_cache_escritura: estado.cacheEscritura,
      p_costo_usd: Number(estado.costo.toFixed(6)), p_modelo: estado.modelo,
    });
    return { turno, resultado, texto, pasos: estado.pasos, corregido: estado.corregido, modelo: estado.modelo, costoUsd: estado.costo };
  };

  const ejecutarUna = async (l: Llamada, vistas: Map<string, number>): Promise<Ejecucion> => {
    const clave = `${l.nombre}:${JSON.stringify(l.entrada)}`;
    const veces = (vistas.get(clave) ?? 0) + 1;
    vistas.set(clave, veces);
    const ej: Ejecucion = veces > 2
      ? { ok: false, paraModelo: { error: 'Ya hiciste esto mismo dos veces. Contestale al cliente con lo que tenés.' }, resumen: `repitió ${l.nombre}`, montos: [] }
      : await ejecutar({ db: op.db, negocio: op.negocio, turno }, l.nombre, l.entrada);
    for (const m of ej.montos) hechos.respaldo.add(m);
    if (ej.pedido) {
      pedido = ej.pedido;
      if (ej.pedido.numero) hechos.respaldo.add(ej.pedido.numero);
    }
    if (ej.ok && l.nombre === 'agregar_al_pedido') hechos.agrego = true;
    if (ej.derivo) estado.derivo = true;
    await anotar(op, turno, l.nombre, l.entrada, ej);
    return ej;
  };

  /** Hace andar al modelo hasta que conteste sin pedir herramientas, o hasta el tope de pasos. */
  const correr = async (historial: MensajeModelo[], tope: number) => {
    const vistas = new Map<string, number>();
    for (let i = 0; i < tope; i++) {
      const p = await op.modelo.paso(historial, DEFINICIONES, reloj.signal, op.conversacion);
      estado.pasos++;
      estado.entrada += p.uso?.entrada ?? p.tokensEntrada;
      estado.salida += p.uso?.salida ?? p.tokensSalida;
      estado.cacheLectura += p.uso?.cacheLectura ?? 0;
      estado.cacheEscritura += p.uso?.cacheEscritura ?? 0;
      estado.costo += p.uso?.costoUsd ?? 0;
      if (p.modelo) estado.modelo = p.modelo;
      if (p.llamadas.length === 0) return p.texto;
      historial.push({ rol: 'asistente', texto: p.texto, llamadas: p.llamadas, crudo: p.crudo });
      for (const l of p.llamadas) {
        const ej = await ejecutarUna(l, vistas);
        historial.push({ rol: 'herramienta', id: l.id, nombre: l.nombre, resultado: JSON.stringify(ej.paraModelo), error: !ej.ok });
      }
    }
    return '';
  };

  const revisarAhora = (texto: string) => {
    const p = verPedido();
    hechos.confirmado = !!p && p.estado !== 'armando' && p.estado !== 'cancelado';
    return revisar(texto, hechos);
  };

  try {
    const c = await cargar(op, turno);
    pedido = c.pedido;
    for (const m of c.respaldo) hechos.respaldo.add(m);
    // Las instrucciones fijas primero (se pueden guardar en caché), después la historia y al final el estado de ahora.
    const historial: MensajeModelo[] = [
      { rol: 'sistema', texto: instruccionesFijas(c.negocio) },
      ...c.historia,
      { rol: 'estado', texto: estadoAhora(c.horario, c.pedido, c.cliente) },
    ];

    let texto = await correr(historial, op.maxPasos ?? 8);

    // Los controles: una corrección, y si no alcanza, habla la base.
    const r1 = revisarAhora(texto);
    if (texto && hayProblemas(r1)) {
      estado.corregido = true;
      historial.push({ rol: 'control', texto: pedidoDeCorreccion(r1), descartada: texto });
      const segundo = await correr(historial, 6);
      const r2 = segundo ? revisarAhora(segundo) : null;
      const bien = !!segundo && !!r2 && !hayProblemas(r2);
      await anotar(op, turno, 'control_respuesta', { antes: r1 }, {
        ok: bien, paraModelo: { antes: r1, despues: r2 }, resumen: resumenDelControl(r1, r2),
      });
      texto = bien ? segundo : (respuestaDeRespaldo(r2 ?? r1, verPedido()) ?? '');
      if (!bien && esGrave(r2 ?? r1) && !texto) texto = '';
    }

    if (!texto) {
      // Sin respuesta usable: que lo vea una persona, y que el cliente lo sepa.
      if (estado.derivo) {
        texto = 'Ya le pasé tu consulta a una persona del local, que te va a escribir por acá.';
      } else {
        const ej = await ejecutarUna({ id: 'motor', nombre: 'pasar_a_persona', entrada: { motivo: 'El asistente no pudo armar una respuesta segura' } }, new Map());
        if (!ej.ok) return cerrar('sin_respuesta', null);
        texto = 'Disculpá, no te pude responder bien. Ya le aviso a una persona del local para que te escriba por acá.';
      }
    }

    const { data: enviado, error } = await op.db.rpc('registrar_respuesta', { p_negocio: op.negocio, p_turno: turno, p_texto: texto });
    if (error) throw new Error(`registrar_respuesta: ${error.message}`);
    if (!enviado) return cerrar('interrumpido', null);

    // Si la respuesta muestra el total del pedido en curso, queda anotado que el cliente lo vio.
    const p = verPedido();
    if (p && p.estado === 'armando' && p.items.length > 0 && montosEn(texto).includes(p.total)) {
      const { data: marcado } = await op.db.rpc('marcar_resumen_mostrado', { p_negocio: op.negocio, p_turno: turno, p_total: p.total });
      if (marcado) await anotar(op, turno, 'resumen_mostrado', { total: p.total }, { ok: true, paraModelo: { total: p.total }, resumen: `mostró el total · ${gs(p.total)}` });
    }
    return cerrar(estado.derivo ? 'derivo' : 'respondio', texto);
  } catch (e) {
    if (e instanceof TurnoInterrumpido) return cerrar('interrumpido', null);
    const seNego = e instanceof ModeloSeNego;
    if (!seNego) console.error('[motor] turno con error:', e);
    // El cliente no queda hablando solo.
    try {
      if (!estado.derivo) {
        await op.db.rpc('pasar_a_persona', {
          p_negocio: op.negocio, p_turno: turno,
          p_motivo: seNego ? 'El modelo no quiso responder este mensaje' : 'El asistente tuvo un error al responder',
        });
      }
      await op.db.rpc('registrar_respuesta', {
        p_negocio: op.negocio, p_turno: turno,
        p_texto: seNego
          ? 'Eso no lo puedo responder yo. Ya le paso tu mensaje a una persona del local, que te va a escribir por acá.'
          : 'Disculpá, tuve un problema para responderte. Ya le aviso a una persona del local para que te escriba por acá.',
      });
    } catch { /* si ni esto se puede, queda el turno con error para revisar */ }
    return cerrar(seNego ? 'derivo' : 'error', null);
  }
}
