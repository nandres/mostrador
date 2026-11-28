import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';

const opcionesCookie = { httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production', path: '/' };

/** Cliente con la sesión del usuario (cookies). La RLS decide qué ve. */
export async function clienteSesion() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error('Faltan NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.');
  const almacen = await cookies();
  return createServerClient(url, key, {
    cookieOptions: opcionesCookie,
    cookies: {
      getAll: () => almacen.getAll(),
      setAll(valores) {
        try {
          for (const { name, value, options } of valores) almacen.set(name, value, options);
        } catch {
          // En un Server Component no se pueden escribir cookies; proxy.ts ya refrescó la sesión.
        }
      },
    },
  });
}

export type Membresia = {
  id: string;
  negocio_id: string;
  nombre: string;
  rol: 'dueno' | 'equipo';
  negocios: { slug: string; nombre: string; rubro: 'comida' | 'ferreteria'; asistente_activo: boolean };
};

/** Usuario actual y los negocios donde es miembro activo. Una consulta por pedido. */
export const sesionActual = cache(async () => {
  const db = await clienteSesion();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return null;
  const { data } = await db.from('miembros')
    .select('id, negocio_id, nombre, rol, negocios!inner(slug, nombre, rubro, asistente_activo)')
    .eq('usuario_id', user.id)
    .eq('activo', true)
    .order('creado_en');
  return { db, usuario: user, membresias: (data ?? []) as unknown as Membresia[] };
});

/** Para las páginas y acciones del panel: exige sesión y membresía activa en ese negocio. */
export async function entrarA(slug: string) {
  const sesion = await sesionActual();
  if (!sesion) redirect('/entrar');
  const yo = sesion.membresias.find(m => m.negocios.slug === slug);
  if (!yo) notFound();
  return { db: sesion.db, yo };
}
