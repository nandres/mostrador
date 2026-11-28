import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PedidoBase } from '@/lib/asistente/tipos';

export type EstadoConversacion = 'asistente' | 'espera_persona' | 'persona' | 'cerrada';

export type FilaConversacion = {
  id: string;
  estado: EstadoConversacion;
  motivo: string | null;
  actualizado_en: string;
  tomada_por: string | null;
  cliente: { nombre: string | null; telefono: string };
  atiende: string | null;
  ultimo: { autor: string; texto: string } | null;
};

export type Linea =
  | { tipo: 'mensaje'; id: string; autor: 'cliente' | 'asistente' | 'persona' | 'sistema'; texto: string; creado_en: string; quien: string | null }
  | { tipo: 'riel'; id: string; claves: { id: string; herramienta: string; ok: boolean; resumen: string }[]; creado_en: string };

export type Pedido = PedidoBase & { creado_en: string; confirmado_en: string | null };

const ORDEN: Record<EstadoConversacion, number> = { espera_persona: 0, persona: 1, asistente: 2, cerrada: 3 };

/** Las conversaciones del negocio: primero las que esperan a una persona, después las demás por fecha. */
export async function conversaciones(db: SupabaseClient, negocio: string): Promise<FilaConversacion[]> {
  const { data, error } = await db.from('conversaciones')
    .select('id, estado, motivo, actualizado_en, tomada_por, clientes(nombre, telefono), miembros(nombre)')
    .eq('negocio_id', negocio)
    .neq('estado', 'cerrada')
    .order('actualizado_en', { ascending: false })
    .limit(60);
  if (error) throw new Error(error.message);
  const filas = (data ?? []) as unknown as (Omit<FilaConversacion, 'cliente' | 'atiende' | 'ultimo'> & {
    clientes: { nombre: string | null; telefono: string }; miembros: { nombre: string } | null })[];

  const ids = filas.map(f => f.id);
  const ultimos = new Map<string, { autor: string; texto: string }>();
  if (ids.length) {
    const { data: m } = await db.from('mensajes').select('conversacion_id, autor, texto')
      .eq('negocio_id', negocio).in('conversacion_id', ids).neq('autor', 'sistema')
      .order('creado_en', { ascending: false }).order('n', { ascending: false }).limit(400);
    for (const x of m ?? []) if (!ultimos.has(x.conversacion_id)) ultimos.set(x.conversacion_id, { autor: x.autor, texto: x.texto });
  }

  return filas
    .map(f => ({
      id: f.id, estado: f.estado, motivo: f.motivo, actualizado_en: f.actualizado_en, tomada_por: f.tomada_por,
      cliente: f.clientes, atiende: f.miembros?.nombre ?? null, ultimo: ultimos.get(f.id) ?? null,
    }))
    .sort((a, b) => ORDEN[a.estado] - ORDEN[b.estado] || b.actualizado_en.localeCompare(a.actualizado_en));
}

/** El hilo de una conversación: los mensajes, y entre medio el riel con lo que hizo el asistente. */
export async function hilo(db: SupabaseClient, negocio: string, conversacion: string): Promise<Linea[]> {
  const [m, a] = await Promise.all([
    db.from('mensajes').select('id, autor, texto, creado_en, n, miembros(nombre)')
      .eq('negocio_id', negocio).eq('conversacion_id', conversacion).order('creado_en').order('n'),
    db.from('acciones').select('id, herramienta, ok, resumen, creado_en, n, turno_id')
      .eq('negocio_id', negocio).eq('conversacion_id', conversacion).order('creado_en').order('n'),
  ]);
  if (m.error) throw new Error(m.error.message);
  if (a.error) throw new Error(a.error.message);

  const lineas: (Linea & { t: number; n: number })[] = [];
  for (const x of (m.data ?? []) as unknown as { id: string; autor: 'cliente' | 'asistente' | 'persona' | 'sistema'; texto: string; creado_en: string; n: number; miembros: { nombre: string } | null }[]) {
    lineas.push({ tipo: 'mensaje', id: x.id, autor: x.autor, texto: x.texto, creado_en: x.creado_en, quien: x.miembros?.nombre ?? null, t: Date.parse(x.creado_en), n: x.n });
  }
  // Las acciones de un mismo turno van juntas, en un solo renglón del riel.
  const porTurno = new Map<string, { id: string; herramienta: string; ok: boolean; resumen: string; creado_en: string }[]>();
  for (const x of a.data ?? []) {
    const lista = porTurno.get(x.turno_id) ?? [];
    lista.push(x);
    porTurno.set(x.turno_id, lista);
  }
  for (const [turno, claves] of porTurno) {
    lineas.push({ tipo: 'riel', id: turno, claves, creado_en: claves[0].creado_en, t: Date.parse(claves[0].creado_en), n: -1 });
  }
  return lineas.sort((x, y) => x.t - y.t || x.n - y.n);
}

/** El pedido de la conversación: el que está en curso o, si no hay, el último. */
export async function pedidoDe(db: SupabaseClient, negocio: string, conversacion: string): Promise<Pedido | null> {
  const { data } = await db.from('pedidos')
    .select('id, numero, estado, entrega, zona_id, lugar, direccion, forma_pago, nota, subtotal, costo_envio, total, programado_para, creado_en, confirmado_en, zonas_envio(nombre), pedido_items(id, codigo, nombre, unidad, cantidad, precio_unitario, importe, nota, creado_en)')
    .eq('negocio_id', negocio).eq('conversacion_id', conversacion).neq('estado', 'cancelado')
    .order('creado_en', { ascending: false }).limit(1).maybeSingle();
  if (!data) return null;
  const d = data as unknown as Omit<Pedido, 'items' | 'zona' | 'faltantes' | 'resumen'> & {
    zonas_envio: { nombre: string } | null;
    pedido_items: (PedidoBase['items'][number] & { creado_en: string })[];
  };
  const items = [...d.pedido_items].sort((x, y) => x.creado_en.localeCompare(y.creado_en)).map(i => ({ ...i, cantidad: Number(i.cantidad) }));
  const faltantes: string[] = [];
  if (items.length === 0) faltantes.push('productos');
  if (!d.entrega) faltantes.push('envío o retiro');
  if (d.entrega === 'envio' && !d.direccion) faltantes.push('dirección');
  if (!d.forma_pago) faltantes.push('forma de pago');
  return { ...d, zona: d.zonas_envio?.nombre ?? null, items, faltantes, resumen: '' };
}

export async function contarEspera(db: SupabaseClient, negocio: string) {
  const { count } = await db.from('conversaciones').select('*', { count: 'exact', head: true })
    .eq('negocio_id', negocio).eq('estado', 'espera_persona');
  return count ?? 0;
}
