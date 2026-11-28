// Las herramientas que el asistente le puede pedir a la base. Ninguna recibe un precio: el modelo
// dice qué producto y cuántos, y la base devuelve cuánto sale. Lo que vuelve al modelo trae las
// cifras ya escritas en guaraníes, para que las copie en vez de calcularlas.

import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cant, cuandoTs, demora, gs } from '../formato.ts';
import { montosEn } from './cifras.ts';
import type { DefHerramienta, PedidoBase } from './tipos.ts';

export type Contexto = { db: SupabaseClient; negocio: string; turno: string };

export type Ejecucion = {
  ok: boolean;
  /** Lo que vuelve al modelo. */
  paraModelo: unknown;
  /** El renglón del riel: lo que ve el dueño en el panel. */
  resumen: string;
  /** Montos en guaraníes que esta herramienta puso sobre la mesa: los únicos que el asistente puede decir. */
  montos: number[];
  pedido?: PedidoBase;
  derivo?: boolean;
};

/** Una persona tomó la conversación (o el turno venció): el turno se corta ahí. */
export class TurnoInterrumpido extends Error {}

type Respuesta<T> = { ok: true; datos: T } | { ok: false; codigo: string; mensaje: string };

async function llamar<T>(ctx: Contexto, nombre: string, args: Record<string, unknown>): Promise<Respuesta<T>> {
  const { data, error } = await ctx.db.rpc(nombre, args);
  if (!error) return { ok: true, datos: data as T };
  if (error.code === 'MOS30') throw new TurnoInterrumpido(error.message);
  if (error.code?.startsWith('MOS')) return { ok: false, codigo: error.code, mensaje: error.message };
  throw new Error(`${nombre}: ${error.message}`);
}

function fallo(r: { mensaje: string }, resumen: string): Ejecucion {
  return { ok: false, paraModelo: { error: r.mensaje }, resumen, montos: [] };
}

const PAGOS = { efectivo: 'en efectivo', pos: 'con POS al recibir', transferencia: 'por transferencia' } as const;

export function pedidoParaModelo(p: PedidoBase) {
  return {
    estado: p.estado,
    numero: p.numero ?? undefined,
    renglones: p.items.map(i => ({
      codigo: i.codigo, producto: i.nombre, cantidad: cant(i.cantidad), unidad: i.unidad,
      importe: gs(i.importe), nota: i.nota ?? undefined,
    })),
    subtotal: gs(p.subtotal),
    entrega: p.entrega ?? 'sin definir',
    envio: p.entrega === 'envio' ? (p.costo_envio === 0 ? 'sin costo' : gs(p.costo_envio)) : undefined,
    lugar: p.lugar ?? undefined,
    direccion: p.direccion ?? undefined,
    forma_pago: p.forma_pago ? PAGOS[p.forma_pago] : 'sin definir',
    total: gs(p.total),
    programado_para: p.programado_para ? cuandoTs(p.programado_para) : undefined,
    faltan_para_confirmar: p.faltantes,
    resumen: p.resumen,
    siguiente: siguiente(p),
  };
}

/** Una pista de qué hacer ahora: a un modelo chico le ahorra perderse. */
function siguiente(p: PedidoBase) {
  if (p.estado === 'confirmado') {
    return `Decile al cliente que el pedido ${p.numero} está confirmado${p.programado_para ? ` y que queda para ${cuandoTs(p.programado_para)}, cuando abre el local` : ''}.`;
  }
  if (p.estado !== 'armando') return undefined;
  if (p.items.length === 0) return 'Preguntale qué quiere pedir.';
  if (p.faltantes.length > 0) return `Antes de confirmar falta: ${p.faltantes.join(', ')}. Preguntáselo.`;
  return 'Ya está todo: mostrale el resumen tal cual y preguntale si lo confirma. Confirmá recién cuando diga que sí.';
}

export function montosDelPedido(p: PedidoBase) {
  return [p.subtotal, p.costo_envio, p.total, ...p.items.flatMap(i => [i.importe, i.precio_unitario])];
}

function conPedido(p: PedidoBase, resumen: string, extra: Partial<Ejecucion> = {}): Ejecucion {
  return { ok: true, paraModelo: pedidoParaModelo(p), resumen, montos: montosDelPedido(p), pedido: p, ...extra };
}

const plural = (n: number, uno: string, varios: string) => (n === 1 ? `1 ${uno}` : `${n} ${varios}`);
/** «25 metros», «1 bolsa». Igual que public.cant_unidad() en la base. */
const cantUnidad = (n: number, u: string) => `${cant(n)} ${n === 1 ? u : u === 'unidad' ? 'unidades' : u === 'par' ? 'pares' : `${u}s`}`;
const corto = (t: string, n = 48) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

const texto = (max: number, descripcion: string) => z.string().trim().min(1).max(max).describe(descripcion);
const opcional = (max: number, descripcion: string) => z.string().trim().max(max).nullish().describe(descripcion);
const cantidad = z.coerce.number().positive().max(999);

type Def<S extends z.ZodType> = {
  descripcion: string;
  entrada: S;
  ejecutar: (ctx: Contexto, e: z.infer<S>) => Promise<Ejecucion>;
};
const def = <S extends z.ZodType>(d: Def<S>) => d;

export const HERRAMIENTAS = {
  buscar_productos: def({
    descripcion: 'Busca en el catálogo lo que pidió o preguntó el cliente. Devuelve código, nombre, precio y, si se controla, el stock. Usala antes de nombrar, ofrecer o agregar cualquier producto. Buscá un producto por vez.',
    entrada: z.object({ texto: texto(80, 'Lo que pidió el cliente, por ejemplo «lomito árabe», «coca grande» o «cable de 4 mm»') }),
    async ejecutar(ctx, e) {
      const r = await llamar<{ codigo: string; nombre: string; precio: number; unidad: string; stock: number | null }[]>(
        ctx, 'buscar_productos', { p_negocio: ctx.negocio, p_texto: e.texto, p_limite: 6 });
      if (!r.ok) return fallo(r, `no pudo buscar «${e.texto}»`);
      const filas = r.datos ?? [];
      return {
        ok: true,
        paraModelo: filas.length === 0
          ? { resultados: [], nota: 'No hay nada así en el catálogo. No lo ofrezcas ni lo inventes.' }
          : {
              resultados: filas.map(f => ({
                codigo: f.codigo,
                producto: f.nombre,
                precio: f.unidad === 'unidad' ? gs(f.precio) : `${gs(f.precio)} por ${f.unidad}`,
                stock: f.stock === null ? undefined : Number(f.stock) === 0 ? 'sin stock' : `quedan ${cantUnidad(Number(f.stock), f.unidad)}`,
              })),
            },
        resumen: `buscó «${corto(e.texto, 32)}» · ${filas.length === 0 ? 'sin resultados' : plural(filas.length, 'resultado', 'resultados')}`,
        montos: filas.map(f => f.precio),
      };
    },
  }),

  agregar_al_pedido: def({
    descripcion: 'Agrega un producto al pedido en curso (si no hay pedido, lo abre). El precio lo pone el catálogo. Devuelve el pedido con los importes y el total.',
    entrada: z.object({
      codigo: texto(20, 'El código del producto, tal como lo devolvió buscar_productos'),
      cantidad: cantidad.describe('Cuántos (o cuántos metros o kilos, si se vende así)'),
      nota: opcional(120, 'Solo si el cliente pidió una aclaración: el sabor de la gaseosa, «sin cebolla». Nunca el nombre del producto.'),
    }),
    async ejecutar(ctx, e) {
      // Un modelo chico a veces repite el producto como nota («lomito árabe»): eso no es una aclaración.
      const plano = (t: string) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9ñ ]/g, ' ').trim();
      const { data: pr } = await ctx.db.from('productos').select('nombre').eq('negocio_id', ctx.negocio)
        .eq('codigo', e.codigo.trim().toUpperCase()).maybeSingle();
      const nota = e.nota && pr && plano(pr.nombre).includes(plano(e.nota)) ? null : e.nota ?? null;
      const r = await llamar<PedidoBase>(ctx, 'agregar_al_pedido', {
        p_negocio: ctx.negocio, p_turno: ctx.turno, p_codigo: e.codigo, p_cantidad: e.cantidad, p_nota: nota });
      if (!r.ok) {
        const stock = r.mensaje.match(/^Solo quedan (.+?) de /);
        return fallo(r, r.codigo === 'MOS10'
          ? `no alcanzó el stock: ${stock ? `quedan ${stock[1]}` : 'no queda'}`
          : `no pudo agregar ${e.codigo.toUpperCase()}`);
      }
      const item = r.datos.items.findLast(i => i.codigo === e.codigo.trim().toUpperCase());
      return conPedido(r.datos, `agregó ${cant(e.cantidad)} × ${item?.nombre ?? e.codigo}${nota ? ` (${nota})` : ''}`);
    },
  }),

  quitar_del_pedido: def({
    descripcion: 'Quita un producto del pedido en curso, entero o una parte.',
    entrada: z.object({
      codigo: texto(20, 'El código del producto que hay que quitar'),
      cantidad: cantidad.nullish().describe('Cuántos quitar. Sin cantidad, se quita el renglón entero.'),
      nota: opcional(120, 'Si el producto está dos veces con notas distintas, la nota del renglón que hay que quitar'),
    }),
    async ejecutar(ctx, e) {
      const { data: pr } = await ctx.db.from('productos').select('nombre').eq('negocio_id', ctx.negocio)
        .eq('codigo', e.codigo.trim().toUpperCase()).maybeSingle();
      const r = await llamar<PedidoBase>(ctx, 'quitar_del_pedido', {
        p_negocio: ctx.negocio, p_turno: ctx.turno, p_codigo: e.codigo, p_cantidad: e.cantidad ?? null, p_nota: e.nota ?? null });
      if (!r.ok) return fallo(r, `no pudo quitar ${e.codigo.toUpperCase()}`);
      return conPedido(r.datos, `quitó ${e.cantidad ? `${cant(e.cantidad)} × ` : ''}${pr?.nombre ?? e.codigo}`);
    },
  }),

  ver_pedido: def({
    descripcion: 'Devuelve el pedido en curso (o el último confirmado): renglones, envío, forma de pago, total, lo que falta para confirmar y el resumen ya escrito para mostrarle al cliente.',
    entrada: z.object({}),
    async ejecutar(ctx) {
      const r = await llamar<PedidoBase | { estado: 'sin_pedido' }>(ctx, 'ver_pedido', { p_negocio: ctx.negocio, p_turno: ctx.turno });
      if (!r.ok) return fallo(r, 'no pudo leer el pedido');
      if (r.datos.estado === 'sin_pedido') {
        return { ok: true, paraModelo: { estado: 'sin pedido todavía' }, resumen: 'leyó el pedido: todavía no hay', montos: [] };
      }
      const p = r.datos as PedidoBase;
      return conPedido(p, p.items.length === 0 ? 'leyó el pedido: está vacío' : `leyó el pedido · ${gs(p.total)}`);
    },
  }),

  cotizar_envio: def({
    descripcion: 'Dice si hay envío al barrio o ciudad que nombró el cliente, cuánto cuesta y cuánto tarda.',
    entrada: z.object({ lugar: texto(80, 'El barrio o la ciudad, como lo escribió el cliente') }),
    async ejecutar(ctx, e) {
      const r = await llamar<{ zona: string; lugar: string; costo: number; minutos: number }[]>(
        ctx, 'cotizar_envio', { p_negocio: ctx.negocio, p_lugar: e.lugar });
      if (!r.ok) return fallo(r, `no pudo cotizar el envío a «${e.lugar}»`);
      const z0 = r.datos?.[0];
      if (!z0) {
        return {
          ok: true,
          paraModelo: { hay_envio: false, nota: 'No llegamos ahí. Ofrecé el retiro en el local o pasá a una persona.' },
          resumen: `no hay envío a «${corto(e.lugar, 32)}»`,
          montos: [],
        };
      }
      return {
        ok: true,
        paraModelo: { hay_envio: true, lugar: z0.lugar, zona: z0.zona, costo: z0.costo === 0 ? 'sin costo' : gs(z0.costo), demora: demora(z0.minutos) },
        resumen: `cotizó envío a ${z0.lugar} · ${z0.costo === 0 ? 'sin costo' : gs(z0.costo)}`,
        montos: [z0.costo],
      };
    },
  }),

  fijar_entrega: def({
    descripcion: 'Anota en el pedido si es envío o retiro en el local. Para envío hacen falta el barrio o ciudad y la dirección (se pueden mandar en dos veces). El costo del envío lo pone la zona.',
    entrada: z.object({
      entrega: z.enum(['envio', 'retiro']).describe('«envio» o «retiro»'),
      lugar: opcional(80, 'Para envío: el barrio o la ciudad'),
      direccion: opcional(200, 'Para envío: la dirección o la referencia que dio el cliente'),
      nota: opcional(300, 'Una aclaración para la entrega, si la hay'),
    }),
    async ejecutar(ctx, e) {
      const r = await llamar<PedidoBase>(ctx, 'fijar_entrega', {
        p_negocio: ctx.negocio, p_turno: ctx.turno, p_entrega: e.entrega, p_lugar: e.lugar ?? null,
        p_direccion: e.direccion ?? null, p_nota: e.nota ?? null });
      if (!r.ok) return fallo(r, r.codigo === 'MOS18' ? `no hay envío a «${corto(e.lugar ?? '', 32)}»` : 'no pudo anotar la entrega');
      const p = r.datos;
      return conPedido(p, p.entrega === 'retiro'
        ? 'retira en el local'
        : `envío a ${p.lugar} · ${p.costo_envio === 0 ? 'sin costo' : gs(p.costo_envio)}`);
    },
  }),

  fijar_pago: def({
    descripcion: 'Anota la forma de pago en el pedido.',
    entrada: z.object({ forma: z.enum(['efectivo', 'pos', 'transferencia']).describe('«efectivo», «pos» o «transferencia»') }),
    async ejecutar(ctx, e) {
      const r = await llamar<PedidoBase>(ctx, 'fijar_pago', { p_negocio: ctx.negocio, p_turno: ctx.turno, p_forma: e.forma });
      if (!r.ok) return fallo(r, 'no pudo anotar el pago');
      return conPedido(r.datos, `paga ${PAGOS[e.forma]}`);
    },
  }),

  confirmar_pedido: def({
    descripcion: 'Confirma el pedido en curso y le da número. Solo después de mostrar el resumen con el total y de que el cliente haya dicho que sí. Si el local está cerrado, el pedido queda para cuando abra.',
    entrada: z.object({}),
    async ejecutar(ctx) {
      const r = await llamar<PedidoBase>(ctx, 'confirmar_pedido', { p_negocio: ctx.negocio, p_turno: ctx.turno });
      if (!r.ok) return fallo(r, r.codigo === 'MOS20' ? 'quiso confirmar sin que el cliente viera el total' : 'no pudo confirmar todavía');
      const p = r.datos;
      return conPedido(p, `confirmó el pedido ${p.numero}${p.programado_para ? ` para ${cuandoTs(p.programado_para)}` : ''}`);
    },
  }),

  cancelar_pedido: def({
    descripcion: 'Cancela el pedido en curso, si el cliente ya no lo quiere.',
    entrada: z.object({}),
    async ejecutar(ctx) {
      const r = await llamar<{ estado: string }>(ctx, 'cancelar_pedido', { p_negocio: ctx.negocio, p_turno: ctx.turno });
      if (!r.ok) return fallo(r, 'no había pedido para cancelar');
      return { ok: true, paraModelo: { estado: 'cancelado' }, resumen: 'canceló el pedido en curso', montos: [] };
    },
  }),

  consultar_conocimiento: def({
    descripcion: 'Busca en lo que el negocio dejó escrito: formas de pago, demoras, garantía, factura, cambios, celíacos, etc. Si no hay nada, no lo inventes.',
    entrada: z.object({ pregunta: texto(120, 'Lo que preguntó el cliente, con sus palabras') }),
    async ejecutar(ctx, e) {
      const r = await llamar<{ tema: string; respuesta: string; puntaje: number }[]>(
        ctx, 'consultar_conocimiento', { p_negocio: ctx.negocio, p_texto: e.pregunta });
      if (!r.ok) return fallo(r, `no pudo consultar «${e.pregunta}»`);
      const filas = r.datos ?? [];
      return {
        ok: true,
        paraModelo: filas.length === 0
          ? { respuestas: [], nota: 'No hay nada escrito sobre eso. No lo inventes: ofrecé pasar con una persona.' }
          : {
              // La búsqueda amplia acepta cualquier palabra de la pregunta: la relevancia dice si coincide de verdad.
              respuestas: filas.map(f => ({ tema: f.tema, respuesta: f.respuesta, relevancia: f.puntaje >= 0.25 ? 'alta' : 'baja' })),
              nota: 'Usá solo las respuestas que contestan lo que preguntó el cliente.',
            },
        resumen: `consultó «${corto(e.pregunta, 32)}» · ${filas.length === 0 ? 'sin respuesta' : plural(filas.length, 'respuesta', 'respuestas')}`,
        montos: filas.flatMap(f => montosEn(f.respuesta)),
      };
    },
  }),

  consultar_horario: def({
    descripcion: 'Dice si el local está abierto ahora, hasta qué hora, y cuándo vuelve a abrir.',
    entrada: z.object({}),
    async ejecutar(ctx) {
      const r = await llamar<{ abierto: boolean; cierra_a: string | null; abre_proximo: string | null; hoy: { abre: string; cierra: string }[] }>(
        ctx, 'estado_horario', { p_negocio: ctx.negocio });
      if (!r.ok) return fallo(r, 'no pudo consultar el horario');
      const h = r.datos;
      return {
        ok: true,
        paraModelo: {
          abierto_ahora: h.abierto,
          cierra_a: h.cierra_a ?? undefined,
          vuelve_a_abrir: h.abierto ? undefined : h.abre_proximo ? cuandoLocal(h.abre_proximo) : 'sin horario cargado',
          horario_de_hoy: h.hoy.length === 0 ? 'hoy no abre' : h.hoy.map(t => `${t.abre} a ${t.cierra}`).join(' y '),
        },
        resumen: 'consultó el horario',
        montos: [],
      };
    },
  }),

  pasar_a_persona: def({
    descripcion: 'Pasa la conversación a una persona del local. Usala si el cliente lo pide, si hay un reclamo, un problema con un pago, algo que no sabés o algo fuera de lo normal. Después avisale al cliente que una persona le va a escribir.',
    entrada: z.object({ motivo: texto(200, 'Por qué, en pocas palabras, para que la persona del local entienda de qué se trata') }),
    async ejecutar(ctx, e) {
      const r = await llamar<{ estado: string }>(ctx, 'pasar_a_persona', { p_negocio: ctx.negocio, p_turno: ctx.turno, p_motivo: e.motivo });
      if (!r.ok) return fallo(r, 'no pudo pasar a una persona');
      return {
        ok: true,
        paraModelo: { listo: true, nota: 'Avisale al cliente, en una frase, que una persona del local le va a escribir por acá. No prometas nada más.' },
        resumen: `pasó a una persona: ${corto(e.motivo.charAt(0).toLowerCase() + e.motivo.slice(1), 44)}`,
        montos: [],
        derivo: true,
      };
    },
  }),
} as const;

export type NombreHerramienta = keyof typeof HERRAMIENTAS;

function cuandoLocal(local: string) {
  // «2026-12-01T11:00» ya viene en la hora del negocio.
  const [fecha, h] = local.split('T');
  const [a, m, d] = fecha.split('-').map(Number);
  const dia = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'][new Date(Date.UTC(a, m - 1, d)).getUTCDay()];
  return `el ${dia} a las ${h}`;
}

/** Lo que ve el modelo: nombre, descripción y parámetros en JSON Schema. */
export const DEFINICIONES: DefHerramienta[] = Object.entries(HERRAMIENTAS).map(([nombre, d]) => {
  const { $schema: _descartado, ...parametros } = z.toJSONSchema(d.entrada) as Record<string, unknown>;
  return { nombre, descripcion: d.descripcion, parametros };
});

export function esHerramienta(nombre: string): nombre is NombreHerramienta {
  return Object.hasOwn(HERRAMIENTAS, nombre);
}

/** Valida lo que mandó el modelo y ejecuta. Un parámetro mal formado vuelve como error, no rompe el turno. */
export async function ejecutar(ctx: Contexto, nombre: string, entrada: unknown): Promise<Ejecucion> {
  if (!esHerramienta(nombre)) {
    return { ok: false, paraModelo: { error: `No existe la herramienta «${nombre}».` }, resumen: `pidió una herramienta que no existe (${corto(nombre, 24)})`, montos: [] };
  }
  const d = HERRAMIENTAS[nombre] as unknown as Def<z.ZodType>;
  const v = d.entrada.safeParse(entrada ?? {});
  if (!v.success) {
    const detalle = v.error.issues.map(i => `${i.path.join('.') || 'entrada'}: ${i.message}`).join('; ');
    return { ok: false, paraModelo: { error: `Parámetros inválidos: ${detalle}` }, resumen: `mandó mal los datos a ${nombre}`, montos: [] };
  }
  return d.ejecutar(ctx, v.data);
}
