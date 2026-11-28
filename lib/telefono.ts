import 'server-only';
import { randomInt } from 'node:crypto';
import { cookies } from 'next/headers';
import { clienteAdmin } from '@/lib/supabase/admin';

// El teléfono simulado de la demo. Cada visitante recibe un número ficticio (prefijo 0000) en una
// cookie y solo puede leer y escribir su propia conversación: el servidor la busca por ese número.

const nombreCookie = (slug: string) => `mostrador_tel_${slug}`;
const FORMATO = /^0000 6\d{2} \d{3}$/;

export async function numeroDelVisitante(slug: string, crear: boolean) {
  const almacen = await cookies();
  const actual = almacen.get(nombreCookie(slug))?.value;
  if (actual && FORMATO.test(actual)) return actual;
  if (!crear) return null;
  const nuevo = `0000 6${String(randomInt(0, 100)).padStart(2, '0')} ${String(randomInt(0, 1000)).padStart(3, '0')}`;
  almacen.set(nombreCookie(slug), nuevo, {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 60 * 60 * 24 * 7,
  });
  return nuevo;
}

/** Solo los negocios de la demo atienden el teléfono simulado. */
export async function negocioDemo(slug: string) {
  const db = clienteAdmin();
  const { data } = await db.from('negocios').select('id, slug, nombre, rubro, telefono').eq('slug', slug).eq('demo', true).maybeSingle();
  return data ? { db, negocio: data as { id: string; slug: string; nombre: string; rubro: 'comida' | 'ferreteria'; telefono: string } } : null;
}

export type MensajeTelefono = { id: string; autor: 'cliente' | 'asistente' | 'persona'; texto: string; creado_en: string; externo_id: string | null; quien: string | null };

/** Los mensajes de la conversación abierta del visitante, y si el asistente está escribiendo. */
export async function conversacionDelVisitante(slug: string, desde: string | null) {
  const encontrado = await negocioDemo(slug);
  if (!encontrado) return null;
  const { db, negocio } = encontrado;
  const numero = await numeroDelVisitante(slug, false);
  if (!numero) return { mensajes: [] as MensajeTelefono[], escribiendo: false, estado: null };

  const { data: cliente } = await db.from('clientes').select('id').eq('negocio_id', negocio.id).eq('telefono', numero).maybeSingle();
  if (!cliente) return { mensajes: [] as MensajeTelefono[], escribiendo: false, estado: null };
  const { data: conv } = await db.from('conversaciones').select('id, estado, procesando_hasta, turno_actual')
    .eq('negocio_id', negocio.id).eq('cliente_id', cliente.id).eq('canal', 'simulado').neq('estado', 'cerrada').maybeSingle();
  if (!conv) return { mensajes: [] as MensajeTelefono[], escribiendo: false, estado: null };

  let q = db.from('mensajes').select('id, autor, texto, creado_en, externo_id, miembros(nombre)')
    .eq('negocio_id', negocio.id).eq('conversacion_id', conv.id).in('autor', ['cliente', 'asistente', 'persona'])
    .order('creado_en').order('n').limit(200);
  if (desde) q = q.gt('creado_en', desde);
  const { data } = await q;
  const mensajes = ((data ?? []) as unknown as (Omit<MensajeTelefono, 'quien'> & { miembros: { nombre: string } | null })[])
    .map(({ miembros, ...m }) => ({ ...m, quien: miembros?.nombre ?? null }));
  const escribiendo = !!conv.turno_actual && !!conv.procesando_hasta && Date.parse(conv.procesando_hasta) > Date.now();
  return { mensajes, escribiendo, estado: conv.estado as string };
}
