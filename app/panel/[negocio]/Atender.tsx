'use client';

import { useActionState, useEffect, useRef, useState, useTransition } from 'react';
import { responder, soltar, tomar, type Estado } from './acciones';

type Props = {
  slug: string;
  conversacion: string;
  estado: 'asistente' | 'espera_persona' | 'persona' | 'cerrada';
  tomadaPorMi: boolean;
  atiende: string | null;
  motivo: string | null;
  puedeSoltar: boolean;
};

/** El pie de la conversación: tomarla, escribir como persona del local o devolvérsela al asistente. */
export function Atender({ slug, conversacion, estado, tomadaPorMi, atiende, motivo, puedeSoltar }: Props) {
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [respuesta, mandar, mandando] = useActionState<Estado, FormData>(responder.bind(null, slug, conversacion), { error: null });
  const formulario = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (respuesta.ok) formulario.current?.reset();
  }, [respuesta.ok]);

  const hacer = (accion: typeof tomar) => iniciar(async () => {
    const r = await accion(slug, conversacion);
    setError(r.error);
  });

  if (estado === 'persona' && tomadaPorMi) {
    return (
      <div className="flex flex-col gap-2">
        <form ref={formulario} action={mandar} className="flex flex-col gap-2">
          <label className="juego-chico" htmlFor="texto">Escribile como persona del local</label>
          <textarea id="texto" name="texto" rows={2} className="ranura-campo resize-none" required maxLength={4000}
            placeholder="El cliente lo recibe en su teléfono"
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <button className="palabra palabra-grande" type="submit" disabled={mandando}>{mandando ? 'Mandando…' : 'Mandar'}</button>
            <button className="palabra" type="button" disabled={pendiente} onClick={() => hacer(soltar)}>Devolver al asistente</button>
          </div>
        </form>
        {(respuesta.error || error) && <p className="juego-chico vivo" role="alert">{respuesta.error || error}</p>}
      </div>
    );
  }

  if (estado === 'persona') {
    return (
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <p className="juego-chico">La está atendiendo {atiende}. El asistente se calla hasta que la suelte.</p>
        {puedeSoltar && <button className="palabra" type="button" disabled={pendiente} onClick={() => hacer(soltar)}>Devolver al asistente</button>}
        {error && <p className="juego-chico vivo w-full" role="alert">{error}</p>}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      {estado === 'espera_persona' && motivo && <p className="juego-chico vivo">El asistente la pasó: {motivo}</p>}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <button className="palabra palabra-grande" type="button" disabled={pendiente} onClick={() => hacer(tomar)}>
          {pendiente ? 'Tomando…' : 'Tomar la conversación'}
        </button>
        <p className="juego-chico">El asistente se calla hasta que la sueltes.</p>
      </div>
      {error && <p className="juego-chico vivo" role="alert">{error}</p>}
    </div>
  );
}
