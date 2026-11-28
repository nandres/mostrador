'use client';

import { useEffect } from 'react';
import { miles } from '@/lib/formato';

// Las cifras que ya se vieron, por pedido. Al abrir un pedido nada se mueve; después, cada cifra
// que la base fija de nuevo (un renglón que llega, un total que cambia) entra en la ranura.
const vistas = new Map<string, Set<string>>();

/**
 * Una cifra que pone la base. Cuando es nueva para lo que ya estaba a la vista, cada dígito entra
 * en la ranura con un golpe corto, uno detrás de otro. La primera vez que se abre un pedido, quieta.
 */
export function Calce({ valor, grupo, clave, className = '' }: { valor: number; grupo: string; clave: string; className?: string }) {
  const texto = miles(valor);
  const id = `${clave}:${valor}`;
  const conocidas = vistas.get(grupo);
  const nueva = !!conocidas && !conocidas.has(id);

  useEffect(() => {
    let s = vistas.get(grupo);
    if (!s) vistas.set(grupo, (s = new Set()));
    s.add(id);
  }, [grupo, id]);

  return (
    <span key={id} className={`calce ${nueva ? 'calce-cae' : ''} ${className}`} aria-label={texto}>
      {[...texto].map((c, i) => (
        <span key={i} style={{ '--i': i } as React.CSSProperties} aria-hidden="true">{c}</span>
      ))}
    </span>
  );
}
