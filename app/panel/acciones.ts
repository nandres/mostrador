'use server';

import { redirect } from 'next/navigation';
import { clienteSesion } from '@/lib/supabase/servidor';

export async function salir() {
  const db = await clienteSesion();
  await db.auth.signOut();
  redirect('/entrar');
}
