'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

type Mensaje = { id: string; autor: 'cliente' | 'asistente' | 'persona'; texto: string; creado_en: string; externo_id: string | null; quien: string | null; enviando?: boolean };

const hora = (f: string) => new Date(f).toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Asuncion' });
const idNuevo = () => crypto.randomUUID();

/**
 * El teléfono del cliente, simulado. No imita ninguna aplicación de mensajería: es el mismo
 * tablero, del lado del cliente. Lo que se escribe acá entra al negocio como un mensaje de WhatsApp.
 */
export function Telefono({ slug, negocio, sugerencias }: { slug: string; negocio: string; sugerencias: string[] }) {
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const [escribiendo, setEscribiendo] = useState(false);
  const [texto, setTexto] = useState('');
  const [error, setError] = useState<string | null>(null);
  const ultimo = useRef<string | null>(null);
  const lista = useRef<HTMLOListElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);

  const leer = useCallback(async () => {
    const r = await fetch(`/api/telefono/${slug}${ultimo.current ? `?desde=${encodeURIComponent(ultimo.current)}` : ''}`, { cache: 'no-store' });
    if (!r.ok) return;
    const d = await r.json() as { mensajes: Mensaje[]; escribiendo: boolean };
    setEscribiendo(d.escribiendo);
    if (d.mensajes.length === 0) return;
    ultimo.current = d.mensajes.at(-1)!.creado_en;
    setMensajes(antes => {
      const reales = new Set(d.mensajes.map(m => m.externo_id).filter(Boolean));
      const ids = new Set(antes.map(m => m.id));
      // Los que mandé y ya llegaron a la base reemplazan a su copia local.
      return [...antes.filter(m => !(m.enviando && reales.has(`tel-${m.id}`))), ...d.mensajes.filter(m => !ids.has(m.id))];
    });
  }, [slug]);

  useEffect(() => {
    leer();
    const id = setInterval(() => { if (document.visibilityState === 'visible') leer(); }, 1500);
    return () => clearInterval(id);
  }, [leer]);

  useEffect(() => {
    lista.current?.lastElementChild?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [mensajes.length, escribiendo]);

  const mandar = async (t: string) => {
    const limpio = t.trim();
    if (!limpio) return;
    const id = idNuevo();
    setError(null);
    setTexto('');
    setMensajes(m => [...m, { id, autor: 'cliente', texto: limpio, creado_en: new Date().toISOString(), externo_id: null, quien: null, enviando: true }]);
    const r = await fetch(`/api/telefono/${slug}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ texto: limpio, id }) });
    if (!r.ok) {
      setMensajes(m => m.filter(x => x.id !== id));
      setTexto(limpio);
      setError((await r.json().catch(() => null))?.error ?? 'No se pudo mandar. Probá de nuevo.');
      return;
    }
    setEscribiendo(true);
    setTimeout(leer, 600);
    campo.current?.focus();
  };

  return (
    <div className="flex w-full flex-col gap-6 lg:flex-row lg:items-start lg:gap-12">
      {/* El aparato: un objeto, con sus esquinas de objeto. Adentro, el tablero. */}
      {/* En un celular de verdad no hace falta dibujar otro: el chat ocupa la pantalla. */}
      <div className="mx-auto flex h-[calc(100dvh-6rem)] w-full shrink-0 flex-col overflow-hidden border-y filete bg-fieltro sm:h-[min(760px,calc(100dvh-7rem))] sm:max-w-[400px] sm:rounded-[36px] sm:border-[10px] sm:border-[#050505] sm:shadow-[0_24px_60px_-20px_rgba(0,0,0,0.8)] lg:mx-0">
        <div className="flex items-end justify-between gap-3 border-b filete px-4 pt-4 pb-2">
          <div className="min-w-0">
            <p className="juego-grande truncate">{negocio}</p>
            <p className="juego-chico" aria-live="polite">{escribiendo ? <span>Escribiendo<span className="titila inline-block animate-[escribiendo_1s_steps(1)_infinite]">…</span></span> : 'Asistente del negocio'}</p>
          </div>
        </div>

        <ol ref={lista} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-4" aria-label="Conversación">
          {mensajes.length === 0 && (
            <li className="juego-mediano px-1">Escribile al negocio como lo harías por WhatsApp. Te contesta el asistente.</li>
          )}
          {mensajes.map(m => {
            const mio = m.autor === 'cliente';
            return (
              <li key={m.id} className={`flex max-w-[85%] flex-col ${mio ? 'self-end items-end' : 'self-start items-start'}`}>
                {m.autor === 'persona' && <span className="juego-chico mb-1">{m.quien?.split(' ')[0] ?? 'Local'} · del local</span>}
                <p className={`juego-mediano whitespace-pre-line px-3 py-2 ${mio ? 'bg-letra text-fieltro' : 'bg-fieltro-2 text-letra'}`}>{m.texto}</p>
                <span className="juego-chico mt-1">{m.enviando ? 'Mandando' : hora(m.creado_en)}</span>
              </li>
            );
          })}
        </ol>

        <form className="flex items-end gap-3 border-t filete p-3" onSubmit={e => { e.preventDefault(); mandar(texto); }}>
          <label className="sr-only" htmlFor="mensaje">Mensaje</label>
          <textarea ref={campo} id="mensaje" rows={1} value={texto} maxLength={1000}
            onChange={e => setTexto(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); mandar(texto); } }}
            className="ranura-campo max-h-28 min-h-10 resize-none" placeholder="Escribí un mensaje" />
          <button className="palabra shrink-0 pb-2" type="submit" disabled={!texto.trim()}>Mandar</button>
        </form>
      </div>

      <aside className="flex w-full flex-col gap-4 px-4 sm:px-0 lg:max-w-md lg:pt-4">
        <h2 className="juego-grande">Probá con</h2>
        <ul className="flex flex-col border-t filete">
          {sugerencias.map(s => (
            <li key={s} className="border-b filete">
              <button type="button" className="w-full cursor-pointer py-3 text-left juego-mediano hover:text-vivo sm:px-2" onClick={() => mandar(s)}>
                «{s}»
              </button>
            </li>
          ))}
        </ul>
        {error && <p className="juego-chico vivo" role="alert">{error}</p>}
        <p className="juego-chico">Teléfono simulado: no se manda ningún WhatsApp real. Tu número de prueba empieza con 0000 y no es de nadie.</p>
      </aside>
    </div>
  );
}
