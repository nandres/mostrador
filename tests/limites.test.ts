// Los topes: mensajes por visitante, gasto del mes y turnos con IA por día. Cuando se pasa un
// tope de gasto, el asistente sigue atendiendo, pero sin IA.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { modeloDelEntorno, modeloParaTurno } from '../lib/asistente/modelos.ts';
import { conversacionNueva, opciones, PLANCHA, restaurar, rpc, rpcFalla, servidor } from './demo.ts';

const ENTORNO = ['MOSTRADOR_MODELO', 'MOSTRADOR_TOPE_USD_MES', 'MOSTRADOR_TURNOS_IA_DIA', 'AI_GATEWAY_API_KEY', 'VERCEL_OIDC_TOKEN'] as const;
const antes = Object.fromEntries(ENTORNO.map(k => [k, process.env[k]]));

before(async () => {
  if (opciones.skip) return;
  await restaurar();
  await servidor.from('limites').delete().like('clave', 'prueba:%');
  await servidor.from('limites').delete().eq('clave', 'demo:turnos-ia');
});
after(async () => {
  for (const k of ENTORNO) { if (antes[k] === undefined) delete process.env[k]; else process.env[k] = antes[k]; }
  if (opciones.skip) return;
  await servidor.from('limites').delete().like('clave', 'prueba:%');
  await servidor.from('limites').delete().eq('clave', 'demo:turnos-ia');
  await restaurar();
});

test('el tope de mensajes por minuto corta al que se pasa', opciones, async () => {
  assert.equal(await rpc('contar_uso', { p_clave: 'prueba:visitante-1', p_por: 'minuto', p_tope: 2 }), 1);
  assert.equal(await rpc('contar_uso', { p_clave: 'prueba:visitante-1', p_por: 'minuto', p_tope: 2 }), 2);
  const msj = await rpcFalla('contar_uso', { p_clave: 'prueba:visitante-1', p_por: 'minuto', p_tope: 2 }, 'MOS40');
  assert.equal(msj, 'Estás escribiendo muy rápido: esperá un minuto.');
  // Otro visitante no se ve afectado.
  assert.equal(await rpc('contar_uso', { p_clave: 'prueba:visitante-2', p_por: 'minuto', p_tope: 2 }), 1);
});

test('con el gasto del mes cerca del tope, el turno va sin IA', opciones, async () => {
  process.env.MOSTRADOR_MODELO = 'gateway:anthropic/claude-haiku-5.5';
  process.env.MOSTRADOR_TOPE_USD_MES = '2';
  process.env.MOSTRADOR_TURNOS_IA_DIA = '1000';
  assert.equal(Number(await rpc('gasto_del_mes', {})), 0);
  const conGasto = await modeloParaTurno(servidor);
  assert.equal(conGasto.modelo.nombre, 'gateway:anthropic/claude-haiku-5.5');
  assert.equal(conGasto.motivo, null);

  // Un turno que gastó US$ 1,85: pasa el 90 % del tope.
  const { turno } = await conversacionNueva(PLANCHA);
  await rpc('cerrar_turno', { p_negocio: PLANCHA, p_turno: turno, p_resultado: 'respondio', p_costo_usd: 1.85, p_modelo: 'gateway:anthropic/claude-haiku-5.5' });
  assert.equal(Number(await rpc('gasto_del_mes', {})), 1.85);
  const sinIA = await modeloParaTurno(servidor);
  assert.equal(sinIA.modelo.nombre, 'sin-ia');
  assert.equal(sinIA.motivo, 'tope_del_mes');
});

test('con el tope diario de turnos con IA de la demo, también', opciones, async () => {
  await restaurar();
  await servidor.from('limites').delete().eq('clave', 'demo:turnos-ia');
  process.env.MOSTRADOR_MODELO = 'gateway:anthropic/claude-haiku-5.5';
  process.env.MOSTRADOR_TURNOS_IA_DIA = '1';
  assert.equal((await modeloParaTurno(servidor)).motivo, null);
  const segundo = await modeloParaTurno(servidor);
  assert.equal(segundo.modelo.nombre, 'sin-ia');
  assert.equal(segundo.motivo, 'tope_del_dia');
});

test('con MOSTRADOR_MODELO vacío, como lo deja .env.example, elige igual que sin definir', async () => {
  delete process.env.AI_GATEWAY_API_KEY;
  delete process.env.VERCEL_OIDC_TOKEN;
  process.env.MOSTRADOR_MODELO = '';
  assert.equal((await modeloParaTurno(servidor)).modelo.nombre, 'ollama:qwen3.5:9b');
  assert.equal(modeloDelEntorno().nombre, 'ollama:qwen3.5:9b');
});
