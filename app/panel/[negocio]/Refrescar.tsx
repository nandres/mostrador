'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** Vuelve a leer la bandeja cada pocos segundos mientras la pestaña está a la vista. */
export function Refrescar({ cada = 4000 }: { cada?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh();
    }, cada);
    return () => clearInterval(id);
  }, [router, cada]);
  return null;
}
