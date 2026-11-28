import 'server-only';
import { createClient } from '@supabase/supabase-js';

/**
 * Cliente con la clave secreta: saltea la RLS. Lo usan el motor del asistente (que no es un
 * usuario con sesión) y el teléfono simulado, que solo toca la conversación de su visitante.
 */
export function clienteAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error('Falta SUPABASE_SECRET_KEY en el servidor.');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
