import type { Metadata, Viewport } from 'next';
import { Barlow, Barlow_Condensed } from 'next/font/google';
import './globals.css';

// Una sola familia, como un juego de letras para tablero: Barlow para leer, Barlow Condensed para
// los rótulos, las cifras y el nombre del negocio. Las dos tienen el trazo parejo y la punta
// apenas redonda de una letra de plástico.
const barlow = Barlow({ subsets: ['latin'], weight: ['400', '500', '600'], display: 'swap', variable: '--fuente-barlow' });
const condensada = Barlow_Condensed({ subsets: ['latin'], weight: ['500', '600', '700'], display: 'swap', variable: '--fuente-condensada' });

export const metadata: Metadata = {
  title: { default: 'Mostrador', template: '%s · Mostrador' },
  description: 'Un asistente con IA que atiende el WhatsApp de un negocio: responde con la información real, toma pedidos y pasa a una persona cuando hace falta. Los precios y los totales los pone la base, no la IA.',
};

export const viewport: Viewport = { themeColor: '#141516', colorScheme: 'dark' };

export default function Raiz({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={`${barlow.variable} ${condensada.variable}`}>
      <body>{children}</body>
    </html>
  );
}
