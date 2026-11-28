'use server';

import { revalidatePath } from 'next/cache';
import { entrarA } from '@/lib/supabase/servidor';

export type Estado = { error: string | null; ok?: number };

const MENSAJES: Record<string, string> = {
  MOS31: '',
  '42501': 'No tenés permiso para hacer eso.',
};

function traducir(e: { code?: string; message: string }) {
  if (e.code === 'MOS31') return e.message;
  return MENSAJES[e.code ?? ''] || 'No se pudo. Probá de nuevo en un momento.';
}

export async function tomar(slug: string, conversacion: string): Promise<Estado> {
  const { db } = await entrarA(slug);
  const { error } = await db.rpc('tomar_conversacion', { p_conversacion: conversacion });
  revalidatePath(`/panel/${slug}`);
  return { error: error ? traducir(error) : null };
}

export async function soltar(slug: string, conversacion: string): Promise<Estado> {
  const { db } = await entrarA(slug);
  const { error } = await db.rpc('soltar_conversacion', { p_conversacion: conversacion });
  revalidatePath(`/panel/${slug}`);
  return { error: error ? traducir(error) : null };
}

export async function responder(slug: string, conversacion: string, _antes: Estado, datos: FormData): Promise<Estado> {
  const texto = String(datos.get('texto') ?? '').trim();
  if (!texto) return { error: 'Escribí algo antes de mandar.' };
  const { db } = await entrarA(slug);
  const { error } = await db.rpc('responder_como_persona', { p_conversacion: conversacion, p_texto: texto });
  revalidatePath(`/panel/${slug}`);
  return error ? { error: traducir(error) } : { error: null, ok: Date.now() };
}
