import Link from 'next/link';
import { Cuentas } from './Cuentas';

export const metadata = { title: 'Entrar' };

export default function Entrar() {
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-[1200px] gap-x-16 gap-y-10 px-4 py-10 sm:px-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:py-16">
      <div className="flex flex-col gap-6">
        <h1 className="juego-enorme">Mostrador</h1>
        <p className="juego-mediano max-w-[44ch]">
          El panel de los negocios. Ves lo que está atendiendo el asistente, el pedido que se arma en cada conversación
          y las que necesitan a una persona.
        </p>
        <p className="juego-mediano max-w-[44ch]">
          Los dos negocios de la demo son ficticios: Lomitería Plancha Brava y Ferretería Tuerca y Tarugo.
        </p>
        <p className="flex flex-wrap gap-x-6">
          <Link className="palabra" href="/telefono/plancha-brava">Escribirle a la lomitería</Link>
          <Link className="palabra" href="/telefono/tuerca-y-tarugo">Escribirle a la ferretería</Link>
        </p>
      </div>
      <Cuentas />
    </main>
  );
}
