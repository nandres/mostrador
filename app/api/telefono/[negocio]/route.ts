import { after, NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { atender } from '@/lib/asistente/motor';
import { modeloDelEntorno } from '@/lib/asistente/modelos';
import { conversacionDelVisitante, negocioDemo, numeroDelVisitante } from '@/lib/telefono';

// El teléfono simulado: el visitante escribe como si fuera un cliente por WhatsApp. El motor
// contesta después de responder la petición (after), como haría con el webhook del canal real.

export const dynamic = 'force-dynamic';

export async function GET(pedido: NextRequest, { params }: { params: Promise<{ negocio: string }> }) {
  const { negocio } = await params;
  const desde = pedido.nextUrl.searchParams.get('desde');
  const r = await conversacionDelVisitante(negocio, desde && !Number.isNaN(Date.parse(desde)) ? desde : null);
  if (!r) return NextResponse.json({ error: 'Ese negocio no tiene teléfono de prueba.' }, { status: 404 });
  return NextResponse.json(r, { headers: { 'Cache-Control': 'no-store' } });
}

const Entrada = z.object({
  texto: z.string().trim().min(1).max(1000),
  id: z.string().regex(/^[a-z0-9-]{8,64}$/),
});

export async function POST(pedido: NextRequest, { params }: { params: Promise<{ negocio: string }> }) {
  const { negocio: slug } = await params;
  const entrada = Entrada.safeParse(await pedido.json().catch(() => null));
  if (!entrada.success) return NextResponse.json({ error: 'El mensaje tiene que tener entre 1 y 1000 caracteres.' }, { status: 400 });

  const encontrado = await negocioDemo(slug);
  if (!encontrado) return NextResponse.json({ error: 'Ese negocio no tiene teléfono de prueba.' }, { status: 404 });
  const { db, negocio } = encontrado;
  const numero = await numeroDelVisitante(slug, true);

  const { data, error } = await db.rpc('registrar_mensaje_cliente', {
    p_negocio: negocio.id, p_telefono: numero, p_texto: entrada.data.texto, p_canal: 'simulado',
    p_externo: `tel-${entrada.data.id}`, p_nombre: null,
  });
  if (error) return NextResponse.json({ error: 'No se pudo mandar el mensaje.' }, { status: 500 });
  const { conversacion_id } = data as { conversacion_id: string };

  // Espera un poco antes de contestar, para juntar los mensajes que llegan en ráfaga.
  after(async () => {
    try {
      await atender({ db, negocio: negocio.id, conversacion: conversacion_id, modelo: modeloDelEntorno(), esperaMs: 1200 });
    } catch (e) {
      console.error('[telefono] no se pudo atender:', e);
    }
  });
  return NextResponse.json({ ok: true });
}
