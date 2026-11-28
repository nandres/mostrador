'use server';

import { redirect } from 'next/navigation';
import { clienteSesion } from '@/lib/supabase/servidor';

const DEMO = new Set(['oscar@planchabrava.demo', 'lili@planchabrava.demo', 'teresa@tuercaytarugo.demo', 'derlis@tuercaytarugo.demo']);
const CLAVE_DEMO = 'mostrador-demo-2026';

export type Estado = { error: string | null };

/** Entra con una cuenta de la demo (los botones de la tabla). */
export async function entrarComo(correo: string) {
  if (!DEMO.has(correo)) return { error: 'Esa no es una cuenta de la demo.' };
  const db = await clienteSesion();
  const { error } = await db.auth.signInWithPassword({ email: correo, password: CLAVE_DEMO });
  if (error) return { error: 'No se pudo entrar. ¿Está levantada la base?' };
  redirect('/panel');
}

/** Entra con correo y contraseña propios. */
export async function entrar(_antes: Estado, datos: FormData): Promise<Estado> {
  const correo = String(datos.get('correo') ?? '').trim();
  const clave = String(datos.get('clave') ?? '');
  if (!correo || !clave) return { error: 'Escribí el correo y la contraseña.' };
  const db = await clienteSesion();
  const { error } = await db.auth.signInWithPassword({ email: correo, password: clave });
  if (error) return { error: 'El correo o la contraseña no coinciden.' };
  redirect('/panel');
}
