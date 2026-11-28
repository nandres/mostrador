// Ayudas compartidas por las pruebas que corren contra Supabase local.

import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const URL_BASE = process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://127.0.0.1:54621';
const PUBLICA = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';
const SECRETA = process.env.SUPABASE_SECRET_KEY ?? '';

export const disponible = PUBLICA !== '' && SECRETA !== ''
  && await fetch(`${URL_BASE}/auth/v1/health`, { headers: { apikey: PUBLICA } }).then(r => r.ok, () => false);
if (process.env.CI && !disponible) throw new Error('En CI la base tiene que estar levantada: no se saltean estas pruebas.');
export const opciones = { skip: disponible ? false : 'Supabase local no está corriendo' };

const sinSesion = { auth: { persistSession: false, autoRefreshToken: false } };
export const anon = createClient(URL_BASE, PUBLICA || 'sin-clave', sinSesion);
export const servidor = createClient(URL_BASE, SECRETA || 'sin-clave', sinSesion);

export const PLANCHA = 'a1a1a1a1-0000-4000-8000-000000000001';
export const TUERCA = 'b2b2b2b2-0000-4000-8000-000000000002';

/** Los identificadores de la demo salen del md5 de una clave fija (ver la migración de demo). */
export function idDemo(clave: string) {
  const h = createHash('md5').update(`mostrador:${clave}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const sesiones = new Map<string, Promise<SupabaseClient>>();
/** Cliente con la sesión de una cuenta de la demo. Una sola entrada por cuenta. */
export function como(correo: string) {
  let sesion = sesiones.get(correo);
  if (!sesion) {
    sesion = (async () => {
      const db = createClient(URL_BASE, PUBLICA, sinSesion);
      const { error } = await db.auth.signInWithPassword({ email: correo, password: 'mostrador-demo-2026' });
      assert.equal(error, null, `no se pudo entrar como ${correo}`);
      return db;
    })();
    sesiones.set(correo, sesion);
  }
  return sesion;
}

export async function restaurar() {
  const { error } = await servidor.rpc('restaurar_demo');
  assert.equal(error, null, 'restaurar_demo');
}

/** Llama a una función de la base como el servidor y devuelve el dato, o falla la prueba. */
export async function rpc<T = unknown>(nombre: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await servidor.rpc(nombre, args);
  assert.equal(error, null, `${nombre}: ${error?.message}`);
  return data as T;
}

/** Llama y espera un error con ese código. Devuelve el mensaje. */
export async function rpcFalla(nombre: string, args: Record<string, unknown>, codigo: string) {
  const { error } = await servidor.rpc(nombre, args);
  assert.ok(error, `${nombre} tenía que fallar con ${codigo}`);
  assert.equal(error.code, codigo, `${nombre}: ${error.message}`);
  return error.message;
}

/** Un cliente nuevo escribe al negocio: devuelve la conversación y un turno reclamado. */
export async function conversacionNueva(negocio: string, texto = 'hola') {
  const telefono = `0000 9${String(Math.floor(Math.random() * 100)).padStart(2, '0')} ${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}`;
  const r = await rpc<{ conversacion_id: string }>('registrar_mensaje_cliente', {
    p_negocio: negocio, p_telefono: telefono, p_texto: texto, p_canal: 'simulado', p_externo: `prueba-${randomUUID()}`,
  });
  const turno = await rpc<string>('reclamar_turno', { p_negocio: negocio, p_conversacion: r.conversacion_id, p_modelo: 'prueba' });
  assert.ok(turno, 'no se pudo reclamar el turno');
  return { conversacion: r.conversacion_id, turno, telefono };
}

export async function escribe(negocio: string, telefono: string, texto: string) {
  return rpc<{ conversacion_id: string; mensaje_id: string; duplicado: boolean }>('registrar_mensaje_cliente', {
    p_negocio: negocio, p_telefono: telefono, p_texto: texto, p_canal: 'simulado', p_externo: `prueba-${randomUUID()}`,
  });
}
