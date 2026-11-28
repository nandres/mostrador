import Link from 'next/link';

// Fase 1: una entrada simple. La página pública de la demo (teléfono y panel lado a lado) llega en la fase 5.
export default function Inicio() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[1200px] flex-col justify-center gap-10 px-4 py-16 sm:px-6">
      <h1 className="juego-enorme">Mostrador</h1>
      <p className="juego-grande max-w-[30ch]">El asistente que atiende el WhatsApp del negocio y no puede inventar un precio.</p>
      <p className="juego-mediano max-w-[60ch]">
        Responde con el catálogo, toma el pedido dentro del chat y le pasa la conversación a una persona cuando hace falta.
        Precios, stock, envío y totales los pone la base de datos; cada cosa que hace el asistente queda a la vista en el panel.
      </p>
      <ul className="flex flex-col border-t filete">
        {[
          { href: '/telefono/plancha-brava', que: 'Escribirle a la lomitería', detalle: 'Lomitería Plancha Brava: pedidos con envío por zona y horario de noche.' },
          { href: '/telefono/tuerca-y-tarugo', que: 'Escribirle a la ferretería', detalle: 'Ferretería Tuerca y Tarugo: catálogo grande, stock y presupuestos.' },
          { href: '/entrar', que: 'Entrar al panel', detalle: 'Ver las conversaciones, el riel de lo que hizo el asistente y los pedidos.' },
        ].map(f => (
          <li key={f.href} className="border-b filete">
            <Link href={f.href} className="group grid gap-x-8 py-4 no-underline sm:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] sm:px-2 hover:bg-fieltro-2">
              <span className="juego-grande underline decoration-1 underline-offset-[0.3em] group-hover:text-vivo">{f.que}</span>
              <span className="juego-mediano">{f.detalle}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="juego-chico">Demo con datos ficticios. El teléfono es simulado: no se manda ningún WhatsApp real.</p>
    </main>
  );
}
