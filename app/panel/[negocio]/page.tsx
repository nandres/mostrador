import Link from 'next/link';
import { cuandoTs, hora, haceCuanto } from '@/lib/formato';
import { conversaciones, hilo, pedidoDe, type FilaConversacion, type Linea, type Pedido } from '@/lib/panel';
import { entrarA } from '@/lib/supabase/servidor';
import { Atender } from './Atender';
import { Calce } from './Calce';
import { Refrescar } from './Refrescar';

export const metadata = { title: 'Bandeja' };

type Vista = 'lista' | 'conversacion' | 'pedido';

export default async function Bandeja({ params, searchParams }: {
  params: Promise<{ negocio: string }>;
  searchParams: Promise<{ c?: string; ver?: string }>;
}) {
  const { negocio: slug } = await params;
  const { c, ver } = await searchParams;
  const { db, yo } = await entrarA(slug);
  const filas = await conversaciones(db, yo.negocio_id);
  const elegida = filas.find(f => f.id === c) ?? filas[0] ?? null;
  const vista: Vista = !c ? 'lista' : ver === 'pedido' ? 'pedido' : 'conversacion';

  const [lineas, pedido] = elegida
    ? await Promise.all([hilo(db, yo.negocio_id, elegida.id), pedidoDe(db, yo.negocio_id, elegida.id)])
    : [[], null];
  const enlace = (id: string, v?: Vista) => `/panel/${slug}?c=${id}${v === 'pedido' ? '&ver=pedido' : ''}`;

  return (
    <main className="mx-auto flex w-full max-w-[1440px] min-h-0 flex-1 flex-col">
      <Refrescar />

      {/* En el celular se ve una columna por vez. */}
      <nav className="flex gap-x-6 border-b filete px-4 py-2 lg:hidden" aria-label="Vista">
        <Link className="palabra" href={`/panel/${slug}`} aria-current={vista === 'lista' ? 'page' : undefined}>Conversaciones</Link>
        {elegida && <Link className="palabra" href={enlace(elegida.id)} aria-current={vista === 'conversacion' ? 'page' : undefined}>Conversación</Link>}
        {elegida && <Link className="palabra" href={enlace(elegida.id, 'pedido')} aria-current={vista === 'pedido' ? 'page' : undefined}>Pedido</Link>}
      </nav>

      <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,3fr)_minmax(0,5fr)_minmax(0,4fr)]" data-vista={vista}>
        <section aria-label="Conversaciones" className={`min-h-0 overflow-y-auto border-r filete ${vista === 'lista' ? '' : 'max-lg:hidden'}`}>
          <h2 className="juego-chico px-4 pt-4 pb-2 sm:px-6">{filas.length === 1 ? '1 conversación abierta' : `${filas.length} conversaciones abiertas`}</h2>
          {filas.length === 0
            ? <p className="juego-mediano px-4 pb-6 sm:px-6">Todavía no escribió nadie. Probá desde el teléfono de prueba: lo que escribas ahí aparece acá.</p>
            : <ol>{filas.map(f => <Renglon key={f.id} f={f} elegida={f.id === elegida?.id} href={enlace(f.id)} />)}</ol>}
        </section>

        <section aria-label="Conversación" className={`flex min-h-0 flex-col border-r filete ${vista === 'conversacion' ? '' : 'max-lg:hidden'}`}>
          {elegida ? (
            <>
              <Cabeza f={elegida} />
              <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 sm:px-6"><Hilo lineas={lineas} cliente={nombreDe(elegida)} /></div>
              <div className="border-t filete px-4 py-3 sm:px-6">
                <Atender slug={slug} conversacion={elegida.id} estado={elegida.estado} motivo={elegida.motivo}
                  tomadaPorMi={elegida.tomada_por === yo.id} atiende={elegida.atiende} puedeSoltar={yo.rol === 'dueno'} />
                {pedido && pedido.items.length > 0 && (
                  <p className="juego-chico mt-2 flex items-center justify-between lg:hidden">
                    <span>{pedido.estado === 'armando' ? 'Pedido en curso' : `Pedido ${pedido.numero}`} · Gs. <Calce grupo={`pie-${pedido.id}`} clave="total" valor={pedido.total} /></span>
                    <Link className="palabra" href={enlace(elegida.id, 'pedido')}>Ver el pedido</Link>
                  </p>
                )}
              </div>
            </>
          ) : <p className="juego-mediano p-6">Elegí una conversación.</p>}
        </section>

        <section aria-label="Pedido" className={`min-h-0 overflow-y-auto ${vista === 'pedido' ? '' : 'max-lg:hidden'}`}>
          <TableroPedido pedido={pedido} />
        </section>
      </div>
    </main>
  );
}

const nombreDe = (f: FilaConversacion) => f.cliente.nombre ?? f.cliente.telefono;

const ESTADO: Record<FilaConversacion['estado'], string> = {
  asistente: 'Atiende el asistente',
  espera_persona: 'Espera a una persona',
  persona: 'La atiende',
  cerrada: 'Cerrada',
};

function estadoDe(f: FilaConversacion) {
  return f.estado === 'persona' ? `La atiende ${f.atiende?.split(' ')[0] ?? 'una persona'}` : ESTADO[f.estado];
}

function Renglon({ f, elegida, href }: { f: FilaConversacion; elegida: boolean; href: string }) {
  const espera = f.estado === 'espera_persona';
  return (
    <li>
      <Link href={href} aria-current={elegida ? 'true' : undefined}
        className={`block border-t filete px-4 py-2 no-underline hover:bg-fieltro-2 sm:px-6 ${elegida ? 'bg-fieltro-2' : ''}`}>
        <span className="flex items-baseline justify-between gap-4">
          <span className={`juego-chico truncate ${elegida ? 'vivo' : ''}`}>{nombreDe(f)}</span>
          <span className="juego-chico shrink-0">{haceCuanto(f.actualizado_en)}</span>
        </span>
        <span className="juego-mediano line-clamp-1">{f.ultimo ?`${f.ultimo.autor === 'cliente' ? '' : f.ultimo.autor === 'asistente' ? 'Asistente: ' : 'Local: '}${f.ultimo.texto}` : '—'}</span>
        <span className={`juego-chico block ${espera ? 'vivo' : ''}`}>{estadoDe(f)}</span>
      </Link>
    </li>
  );
}

function Cabeza({ f }: { f: FilaConversacion }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b filete px-4 pt-4 pb-3 sm:px-6">
      <h2 className="juego-grande min-w-0 truncate">{nombreDe(f)}</h2>
      <p className="juego-chico">
        {f.cliente.nombre ? `${f.cliente.telefono} · ` : ''}
        <span className={f.estado === 'espera_persona' ? 'vivo' : ''}>{estadoDe(f)}</span>
      </p>
    </div>
  );
}

/** Los renglones de la conversación, con el riel de claves entre lo que dijo el cliente y lo que contestó el asistente. */
function Hilo({ lineas, cliente }: { lineas: Linea[]; cliente: string }) {
  if (lineas.length === 0) return <p className="juego-mediano pt-4">Sin mensajes.</p>;
  return (
    <ol className="flex flex-col pt-2">
      {lineas.map(l => {
        if (l.tipo === 'riel') {
          return (
            <li key={`r-${l.id}`} className="grid grid-cols-[56px_minmax(0,1fr)] gap-x-3 py-1 sm:grid-cols-[56px_104px_minmax(0,1fr)]">
              <span aria-hidden="true" />
              <span className="juego-chico pt-1 max-sm:hidden" aria-hidden="true">Hizo</span>
              <ul className="flex flex-wrap gap-2" aria-label="Lo que hizo el asistente">
                {l.claves.map(k => <li key={k.id} className="clave" data-ok={k.ok}>{k.resumen}</li>)}
              </ul>
            </li>
          );
        }
        if (l.autor === 'sistema') {
          return (
            <li key={l.id} className="grid grid-cols-[56px_minmax(0,1fr)] gap-x-3 py-2">
              <span className="juego-chico pt-1">{hora(l.creado_en)}</span>
              <span className="juego-chico pt-1">{l.texto}</span>
            </li>
          );
        }
        const quien = l.autor === 'cliente' ? cliente : l.autor === 'asistente' ? 'Asistente' : (l.quien?.split(' ')[0] ?? 'Local');
        return (
          <li key={l.id} className="grid grid-cols-[56px_minmax(0,1fr)] gap-x-3 py-2 sm:grid-cols-[56px_104px_minmax(0,1fr)]">
            <span className="juego-chico pt-1">{hora(l.creado_en)}</span>
            <span className="juego-chico truncate pt-1 max-sm:col-start-2">{quien}{l.autor === 'persona' ? ' · local' : ''}</span>
            <p className="juego-mediano whitespace-pre-line max-sm:col-start-2">{l.texto}</p>
          </li>
        );
      })}
    </ol>
  );
}

const ENTREGA = (p: Pedido) => p.entrega === 'retiro' ? 'Retira en el local' : p.entrega === 'envio' ? `Envío a ${p.lugar ?? p.zona}` : null;
const PAGO = { efectivo: 'Efectivo', pos: 'POS al recibir', transferencia: 'Transferencia' } as const;

/** El pedido como un tablero de precios: renglones con puntos guía y el total en el juego más grande. */
function TableroPedido({ pedido }: { pedido: Pedido | null }) {
  if (!pedido || pedido.items.length === 0) {
    return (
      <div className="px-4 pt-4 sm:px-6">
        <h2 className="juego-grande">Sin pedido</h2>
        <p className="juego-mediano mt-2 max-w-[44ch]">Cuando el cliente pida algo, el asistente lo arma acá con los precios del catálogo. Las cifras las pone la base, nunca la conversación.</p>
      </div>
    );
  }
  const titulo = pedido.estado === 'armando' || !pedido.numero
    ? 'Pedido en curso'
    : <>Pedido <Calce grupo={pedido.id} clave="numero" valor={pedido.numero} /></>;
  const estado = { armando: 'Lo está armando el asistente', confirmado: 'Confirmado', en_preparacion: 'En preparación', en_camino: 'En camino', listo: 'Listo para retirar', entregado: 'Entregado', cancelado: 'Cancelado' }[pedido.estado] ?? pedido.estado;

  return (
    <div className="flex flex-col px-4 pt-4 pb-8 sm:px-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b filete pb-3">
        <h2 className="juego-grande">{titulo}</h2>
        <p className="juego-chico">{estado}{pedido.programado_para ? ` · para ${cuandoTs(pedido.programado_para)}` : ''}</p>
      </div>

      <ol className="flex flex-col pt-3">
        {pedido.items.map(i => (
          <li key={i.id} className="py-1">
            <div className="juego-grande flex items-end">
              <span className="min-w-0">{String(i.cantidad).replace('.', ',')} × {i.nombre}</span>
              <span className="guia" aria-hidden="true" />
              <Calce grupo={pedido.id} clave={`renglon-${i.id}`} valor={i.importe} className="shrink-0" />
            </div>
            {i.nota && <p className="juego-chico">{i.nota}</p>}
          </li>
        ))}
        {pedido.entrega === 'envio' && (
          <li className="py-1">
            <div className="juego-grande flex items-end">
              <span className="min-w-0">Envío · {pedido.lugar ?? pedido.zona}</span>
              <span className="guia" aria-hidden="true" />
              {pedido.costo_envio === 0 ? <span className="shrink-0">Sin costo</span> : <Calce grupo={pedido.id} clave="envio" valor={pedido.costo_envio} className="shrink-0" />}
            </div>
          </li>
        )}
      </ol>

      <div className="mt-4 flex items-end justify-between border-t filete pt-3">
        <span className="juego-grande">Total Gs.</span>
        <Calce grupo={pedido.id} clave="total" valor={pedido.total} className="juego-enorme" />
      </div>

      <dl className="mt-6 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2">
        <dt className="juego-chico pt-1">Entrega</dt>
        <dd className="juego-mediano">{ENTREGA(pedido) ?? 'Sin definir'}{pedido.direccion ? ` — ${pedido.direccion}` : ''}</dd>
        <dt className="juego-chico pt-1">Pago</dt>
        <dd className="juego-mediano">{pedido.forma_pago ? PAGO[pedido.forma_pago] : 'Sin definir'}</dd>
        {pedido.estado === 'armando' && (
          <>
            <dt className="juego-chico pt-1">Falta</dt>
            <dd className="juego-mediano">{pedido.faltantes.length ? pedido.faltantes.join(', ') : 'Nada: espera que el cliente confirme'}</dd>
          </>
        )}
      </dl>
      <p className="juego-chico mt-6 max-w-[46ch]">Cada precio sale del catálogo y cada total lo calcula la base. El asistente no tiene ninguna herramienta que reciba un precio.</p>
    </div>
  );
}
