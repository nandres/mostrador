import { createHash } from 'node:crypto';
import { after, NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { atender } from '@/lib/asistente/motor';
import { modeloParaTurno } from '@/lib/asistente/modelos';
import { conversacionDelVisitante, negocioDemo, numeroDelVisitante } from '@/lib/telefono';

// El teléfono simulado: el visitante escribe como si fuera un cliente por WhatsApp. El motor
// contesta después de responder la petición (after), como haría con el webhook del canal real.
// Como es público, cada visitante tiene un tope de mensajes por minuto y por día, por su número de
// prueba y por una huella de su conexión (nunca se guarda la IP tal cual).

export const dynamic = 'force-dynamic';

const TOPES = {
  porMinuto: Number(process.env.MOSTRADOR_MENSAJES_MINUTO ?? '6'),
  porDia: Number(process.env.MOSTRADOR_MENSAJES_DIA ?? '60'),
  porConexionDia: Number(process.env.MOSTRADOR_MENSAJES_CONEXION_DIA ?? '150'),
};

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

/** Una huella de la conexión: el hash de la IP con una sal del servidor, recortado. */
function huella(pedido: NextRequest) {
  const ip = pedido.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || pedido.headers.get('x-real-ip') || 'local';
  return createHash('sha256').update(`${process.env.MOSTRADOR_SAL ?? 'mostrador-local'}:${ip}`).digest('hex').slice(0, 24);
}

export async function POST(pedido: NextRequest, { params }: { params: Promise<{ negocio: string }> }) {
  const { negocio: slug } = await params;
  const entrada = Entrada.safeParse(await pedido.json().catch(() => null));
  if (!entrada.success) return NextResponse.json({ error: 'El mensaje tiene que tener entre 1 y 1000 caracteres.' }, { status: 400 });

  const encontrado = await negocioDemo(slug);
  if (!encontrado) return NextResponse.json({ error: 'Ese negocio no tiene teléfono de prueba.' }, { status: 404 });
  const { db, negocio } = encontrado;
  const numero = await numeroDelVisitante(slug, true);

  for (const [clave, por, tope] of [
    [`tel:${numero}`, 'minuto', TOPES.porMinuto],
    [`tel:${numero}`, 'dia', TOPES.porDia],
    [`con:${huella(pedido)}`, 'dia', TOPES.porConexionDia],
  ] as const) {
    const { error } = await db.rpc('contar_uso', { p_clave: clave, p_por: por, p_tope: tope });
    if (error?.code === 'MOS40') return NextResponse.json({ error: error.message }, { status: 429 });
    if (error) return NextResponse.json({ error: 'No se pudo mandar el mensaje.' }, { status: 500 });
  }

  const { data, error } = await db.rpc('registrar_mensaje_cliente', {
    p_negocio: negocio.id, p_telefono: numero, p_texto: entrada.data.texto, p_canal: 'simulado',
    p_externo: `tel-${entrada.data.id}`, p_nombre: null,
  });
  if (error) return NextResponse.json({ error: 'No se pudo mandar el mensaje.' }, { status: 500 });
  const { conversacion_id } = data as { conversacion_id: string };

  // Espera un poco antes de contestar, para juntar los mensajes que llegan en ráfaga.
  after(async () => {
    try {
      const { modelo, motivo } = await modeloParaTurno(db);
      if (motivo) console.warn(`[telefono] atiende sin IA (${motivo})`);
      await atender({ db, negocio: negocio.id, conversacion: conversacion_id, modelo, esperaMs: 1200 });
    } catch (e) {
      console.error('[telefono] no se pudo atender:', e);
    }
  });
  return NextResponse.json({ ok: true });
}
