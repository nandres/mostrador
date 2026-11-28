// Una conversación de prueba contra la base local y el modelo de MOSTRADOR_MODELO.
//   node --env-file=.env.local scripts/conversar.ts plancha-brava "hola" "quiero 2 lomitos árabes" ...
// Cada argumento es un mensaje del cliente; entre uno y otro, el asistente contesta. Imprime lo que
// hizo el asistente (el riel) y lo que respondió, con el tiempo de cada turno.

import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { atender } from '../lib/asistente/motor.ts';
import { modeloDelEntorno } from '../lib/asistente/modelos.ts';

const [slug, ...mensajes] = process.argv.slice(2);
if (!slug || mensajes.length === 0) {
  console.error('Uso: node --env-file=.env.local scripts/conversar.ts <negocio> "mensaje 1" "mensaje 2" ...');
  process.exit(1);
}

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
const { data: negocio } = await db.from('negocios').select('id, nombre').eq('slug', slug).single();
if (!negocio) throw new Error(`No existe el negocio ${slug}`);
const modelo = modeloDelEntorno();
const telefono = `0000 7${String(Math.floor(Math.random() * 100)).padStart(2, '0')} ${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}`;
console.log(`${negocio.nombre} · ${modelo.nombre} · cliente ${telefono}\n`);

let visto = new Date(0).toISOString();
for (const texto of mensajes) {
  console.log(`CLIENTE   ${texto}`);
  const { data: r, error } = await db.rpc('registrar_mensaje_cliente', {
    p_negocio: negocio.id, p_telefono: telefono, p_texto: texto, p_canal: 'simulado', p_externo: `prueba-${randomUUID()}`,
  });
  if (error) throw error;
  const t0 = Date.now();
  const hechos = await atender({ db, negocio: negocio.id, conversacion: r.conversacion_id, modelo });
  const ms = Date.now() - t0;
  const { data: acciones } = await db.from('acciones').select('ok, resumen, creado_en').eq('conversacion_id', r.conversacion_id)
    .gt('creado_en', visto).order('creado_en').order('n');
  for (const a of acciones ?? []) console.log(`  ${a.ok ? '·' : '✗'} ${a.resumen}`);
  for (const h of hechos) console.log(`ASISTENTE ${h.texto ?? `(${h.resultado})`}`.replace(/\n/g, '\n          '));
  console.log(`          [${hechos.map(h => `${h.resultado}, ${h.pasos} pasos${h.corregido ? ', corregido' : ''}`).join(' · ')} · ${(ms / 1000).toFixed(1)} s]\n`);
  visto = new Date().toISOString();
}
