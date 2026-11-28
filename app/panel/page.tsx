import { redirect } from 'next/navigation';
import { sesionActual } from '@/lib/supabase/servidor';

export default async function Panel() {
  const sesion = await sesionActual();
  if (!sesion) redirect('/entrar');
  const primera = sesion.membresias[0];
  if (!primera) redirect('/entrar?sin=negocio');
  redirect(`/panel/${primera.negocios.slug}`);
}
