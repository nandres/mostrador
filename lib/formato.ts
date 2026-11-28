// Formatos que comparten el motor, el panel y el teléfono.

/** Guaraníes con punto de miles: «Gs. 78.000». Igual que public.gs() en la base. */
export function gs(n: number) {
  return `Gs. ${miles(n)}`;
}

/** 78000 → «78.000» */
export function miles(n: number) {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** 2 → «2», 2.5 → «2,5». Igual que public.cant() en la base. */
export function cant(c: number | string) {
  const n = typeof c === 'string' ? Number(c) : c;
  return String(Number(n.toFixed(3))).replace('.', ',');
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** «hace 3 min», «hace 2 h», «ayer», o la fecha. */
export function haceCuanto(fecha: string | Date, ahora = new Date()) {
  const ms = ahora.getTime() - new Date(fecha).getTime();
  const min = Math.round(ms / 60000);
  if (min < 1) return 'recién';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  if (h < 48) return 'ayer';
  return new Date(fecha).toLocaleDateString('es-PY', { day: 'numeric', month: 'short', timeZone: 'America/Asuncion' });
}

/** «21:04» en la hora de Asunción. */
export function hora(fecha: string | Date) {
  return new Date(fecha).toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Asuncion' });
}

/** «el martes a las 11:00» para una fecha local «2026-12-01T11:00». */
export function cuando(local: string) {
  const [fecha, horaTexto] = local.split('T');
  const [a, m, d] = fecha.split('-').map(Number);
  const dia = DIAS[new Date(Date.UTC(a, m - 1, d)).getUTCDay()];
  return `el ${dia} a las ${horaTexto}`;
}

/** Lo mismo para un instante (timestamptz), en la hora de Asunción. */
export function cuandoTs(iso: string) {
  const f = new Date(iso);
  const partes = new Intl.DateTimeFormat('es-PY', {
    timeZone: 'America/Asuncion', weekday: 'long', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(f);
  const dia = partes.find(p => p.type === 'weekday')?.value ?? '';
  const h = partes.find(p => p.type === 'hour')?.value ?? '';
  const m = partes.find(p => p.type === 'minute')?.value ?? '';
  return `el ${dia} a las ${h}:${m}`;
}

/** 30 → «unos 30 minutos», 240 → «unas 4 horas». */
export function demora(minutos: number) {
  if (minutos < 90) return `unos ${minutos} minutos`;
  const h = Math.round(minutos / 60);
  return h === 1 ? 'una hora' : `unas ${h} horas`;
}
