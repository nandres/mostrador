'use client';

import { useActionState, useState, useTransition } from 'react';
import { entrar, entrarComo, type Estado } from './acciones';

const CUENTAS = [
  { correo: 'oscar@planchabrava.demo', nombre: 'Óscar Giménez', rol: 'Dueño', negocio: 'Lomitería Plancha Brava' },
  { correo: 'lili@planchabrava.demo', nombre: 'Lili Cáceres', rol: 'Equipo', negocio: 'Lomitería Plancha Brava' },
  { correo: 'teresa@tuercaytarugo.demo', nombre: 'Teresa Ayala', rol: 'Dueña', negocio: 'Ferretería Tuerca y Tarugo' },
  { correo: 'derlis@tuercaytarugo.demo', nombre: 'Derlis Ramírez', rol: 'Equipo', negocio: 'Ferretería Tuerca y Tarugo' },
];

/** La tabla de cuentas de la demo: cada renglón entra. Debajo, el formulario para una cuenta propia. */
export function Cuentas() {
  const [pendiente, iniciar] = useTransition();
  const [eligiendo, setEligiendo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [estado, enviar, enviando] = useActionState<Estado, FormData>(entrar, { error: null });

  return (
    <div className="flex flex-col gap-10">
      <div>
        <h2 className="juego-chico border-b filete pb-2">Entrar como</h2>
        <ul>
          {CUENTAS.map(c => (
            <li key={c.correo} className="border-b filete">
              <button type="button" disabled={pendiente}
                className="group grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 py-3 text-left hover:bg-fieltro-2 disabled:cursor-wait sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto] sm:px-2"
                onClick={() => { setEligiendo(c.correo); iniciar(async () => { const r = await entrarComo(c.correo); if (r?.error) setError(r.error); }); }}>
                <span className="juego-grande group-hover:text-vivo">{c.nombre}</span>
                <span className="juego-mediano max-sm:col-start-1 max-sm:row-start-2">{c.negocio}</span>
                <span className="juego-chico">{pendiente && eligiendo === c.correo ? 'Entrando…' : c.rol}</span>
              </button>
            </li>
          ))}
        </ul>
        {error && <p className="juego-chico vivo mt-2" role="alert">{error}</p>}
      </div>

      <form action={enviar} className="flex max-w-md flex-col gap-4">
        <h2 className="juego-chico border-b filete pb-2">O con una cuenta propia</h2>
        <label className="flex flex-col gap-1">
          <span className="juego-chico">Correo</span>
          <input className="ranura-campo" name="correo" type="email" autoComplete="email" required />
        </label>
        <label className="flex flex-col gap-1">
          <span className="juego-chico">Contraseña</span>
          <input className="ranura-campo" name="clave" type="password" autoComplete="current-password" required />
        </label>
        <div className="flex items-center gap-6">
          <button className="palabra palabra-grande" type="submit" disabled={enviando}>{enviando ? 'Entrando…' : 'Entrar'}</button>
          {estado.error && <p className="juego-chico vivo" role="alert">{estado.error}</p>}
        </div>
      </form>
    </div>
  );
}
