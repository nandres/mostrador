import Link from 'next/link';
import { contarEspera } from '@/lib/panel';
import { entrarA } from '@/lib/supabase/servidor';
import { salir } from '../acciones';

export default async function TableroDelNegocio({ children, params }: { children: React.ReactNode; params: Promise<{ negocio: string }> }) {
  const { negocio } = await params;
  const { db, yo } = await entrarA(negocio);
  const espera = await contarEspera(db, yo.negocio_id);

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      {/* El renglón de cabecera: el nombre del negocio en el juego grande y el estado del asistente. */}
      <header className="sticky top-0 z-10 border-b filete bg-fieltro">
        <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-end justify-between gap-x-8 gap-y-3 px-4 pt-4 pb-3 sm:px-6">
          <h1 className="juego-grande sm:juego-enorme min-w-0 truncate">{yo.negocios.nombre}</h1>
          <div className="flex flex-col items-start gap-1 sm:items-end">
            <p className="juego-chico">
              {yo.negocios.asistente_activo ? 'El asistente está atendiendo' : 'El asistente está apagado'}
              {espera > 0 && <span className="vivo"> · {espera === 1 ? '1 conversación espera a una persona' : `${espera} conversaciones esperan a una persona`}</span>}
            </p>
            <nav className="flex flex-wrap items-center gap-x-6" aria-label="Panel">
              <Link className="palabra" href={`/panel/${negocio}`} aria-current="page">Bandeja</Link>
              <Link className="palabra" href={`/telefono/${negocio}`} target="_blank">Teléfono de prueba</Link>
              <span className="juego-chico">{yo.nombre} ({yo.rol === 'dueno' ? 'dueño' : 'equipo'})</span>
              <form action={salir}><button className="palabra" type="submit">Salir</button></form>
            </nav>
          </div>
        </div>
      </header>
      {children}
    </div>
  );
}
