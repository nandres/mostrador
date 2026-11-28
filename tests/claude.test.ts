// El adaptador de Claude, sin red: un fetch falso hace de AI Gateway. Se prueba lo que el
// adaptador le manda (formato, caché, razonamiento devuelto sin tocar, el aviso de corrección como
// mensaje de sistema) y cómo lee lo que vuelve (herramientas, negativas, errores del gateway).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { aMensajes, costoDe, modeloClaude } from '../lib/asistente/modelo-claude.ts';
import { conRespaldo } from '../lib/asistente/modelos.ts';
import { ModeloNoDisponible, ModeloSeNego, type MensajeModelo, type Modelo } from '../lib/asistente/tipos.ts';

type Pedido = { cuerpo: Record<string, unknown>; cabeceras: Headers };

function gatewayFalso(respuestas: { status: number; body: unknown }[]) {
  const pedidos: Pedido[] = [];
  const fetchFalso = async (_url: unknown, init?: RequestInit) => {
    pedidos.push({ cuerpo: JSON.parse(String(init?.body)), cabeceras: new Headers(init?.headers) });
    const r = respuestas.shift();
    if (!r) throw new Error('el gateway falso no tiene más respuestas');
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json' } });
  };
  const cliente = new Anthropic({ apiKey: 'clave-de-prueba', baseURL: 'http://gateway.prueba', fetch: fetchFalso as typeof fetch, maxRetries: 0 });
  return { cliente, pedidos };
}

const mensaje = (content: unknown[], stop_reason: string, usage = {}) => ({
  id: 'msg_1', type: 'message', role: 'assistant', model: 'anthropic/claude-haiku-5.5', content, stop_reason, stop_sequence: null,
  usage: { input_tokens: 1000, output_tokens: 50, cache_creation_input_tokens: 3000, cache_read_input_tokens: 0, ...usage },
});

const herramientas = [{ nombre: 'buscar_productos', descripcion: 'Busca', parametros: { type: 'object', properties: { texto: { type: 'string' } }, required: ['texto'] } }];

test('lo que le manda al gateway: caché, estado aparte, razonamiento devuelto y sin temperature', async () => {
  const crudo = [
    { type: 'thinking', thinking: '', signature: 'firma-1' },
    { type: 'tool_use', id: 'toolu_1', name: 'buscar_productos', input: { texto: 'lomito' } },
    { type: 'tool_use', id: 'toolu_2', name: 'agregar_al_pedido', input: { codigo: 'X', cantidad: 1 } },
  ];
  const historial: MensajeModelo[] = [
    { rol: 'sistema', texto: 'Instrucciones fijas' },
    { rol: 'asistente', texto: '(Escribió Teresa, del local) hola' }, // antes del primer mensaje del cliente: se omite
    { rol: 'cliente', texto: 'hola' },
    { rol: 'cliente', texto: 'quiero un lomito' },
    { rol: 'estado', texto: 'Estado de ahora' },
    { rol: 'asistente', texto: '', llamadas: [], crudo },
    { rol: 'herramienta', id: 'toolu_1', nombre: 'buscar_productos', resultado: '{"resultados":[]}' },
    { rol: 'herramienta', id: 'toolu_2', nombre: 'agregar_al_pedido', resultado: '{"error":"No existe"}', error: true },
  ];
  const { cliente, pedidos } = gatewayFalso([{ status: 200, body: mensaje([{ type: 'text', text: 'No lo tenemos.' }], 'end_turn') }]);
  const p = await modeloClaude({ cliente, esfuerzo: 'low' }).paso(historial, herramientas, undefined, 'conv-123');

  const c = pedidos[0].cuerpo as Record<string, any>;
  assert.equal(c.model, 'anthropic/claude-haiku-5.5');
  assert.deepEqual(c.system, [
    { type: 'text', text: 'Instrucciones fijas', cache_control: { type: 'ephemeral' } },
    { type: 'text', text: 'Estado de ahora' },
  ]);
  assert.deepEqual(c.messages.map((m: any) => m.role), ['user', 'assistant', 'user']);
  assert.deepEqual(c.messages[0].content.map((b: any) => b.text), ['hola', 'quiero un lomito']);
  assert.deepEqual(c.messages[1].content, crudo, 'el razonamiento vuelve sin tocar');
  assert.deepEqual(c.messages[2].content, [
    { type: 'tool_result', tool_use_id: 'toolu_1', content: '{"resultados":[]}' },
    { type: 'tool_result', tool_use_id: 'toolu_2', content: '{"error":"No existe"}', is_error: true },
  ]);
  assert.deepEqual(c.cache_control, { type: 'ephemeral' });
  assert.deepEqual(c.output_config, { effort: 'low' });
  assert.deepEqual(c.tool_choice, { type: 'auto' });
  assert.equal(c.tools[0].name, 'buscar_productos');
  assert.ok(!('temperature' in c) && !('top_p' in c) && !('thinking' in c));
  assert.equal(pedidos[0].cabeceras.get('x-session-id'), 'conv-123');

  assert.equal(p.texto, 'No lo tenemos.');
  assert.equal(p.uso?.cacheEscritura, 3000);
  assert.equal(p.uso?.costoUsd, costoDe('anthropic/claude-haiku-5.5', { entrada: 1000, salida: 50, cacheLectura: 0, cacheEscritura: 3000 }));
});

test('lee las herramientas que pide y conserva el contenido para el próximo paso', async () => {
  const contenido = [
    { type: 'thinking', thinking: '', signature: 'firma-2' },
    { type: 'text', text: 'Te lo busco.' },
    { type: 'tool_use', id: 'toolu_9', name: 'buscar_productos', input: { texto: 'coca grande' } },
  ];
  const { cliente } = gatewayFalso([{ status: 200, body: mensaje(contenido, 'tool_use') }]);
  const p = await modeloClaude({ cliente }).paso([{ rol: 'sistema', texto: 's' }, { rol: 'cliente', texto: 'una coca' }], herramientas);
  assert.equal(p.texto, 'Te lo busco.');
  assert.deepEqual(p.llamadas, [{ id: 'toolu_9', nombre: 'buscar_productos', entrada: { texto: 'coca grande' } }]);
  assert.deepEqual(p.crudo, contenido);
});

test('el aviso de corrección va como mensaje de sistema, y si el gateway no lo acepta, como recordatorio', async () => {
  const historial: MensajeModelo[] = [
    { rol: 'sistema', texto: 's' },
    { rol: 'cliente', texto: 'haceme precio' },
    { rol: 'control', texto: 'Control de la respuesta: corregí el monto.', descartada: 'Te lo dejo en Gs. 1.000.' },
  ];
  assert.deepEqual(aMensajes(historial).messages.at(-1), { role: 'system', content: 'Control de la respuesta: corregí el monto.' });
  assert.ok(!JSON.stringify(aMensajes(historial)).includes('Gs. 1.000'), 'la respuesta descartada no se manda');

  const { cliente, pedidos } = gatewayFalso([
    { status: 400, body: { type: 'error', error: { type: 'invalid_request_error', message: "role 'system' is not supported on this model" } } },
    { status: 200, body: mensaje([{ type: 'text', text: 'El precio es el del catálogo.' }], 'end_turn') },
  ]);
  const p = await modeloClaude({ cliente }).paso(historial, herramientas);
  assert.equal(p.texto, 'El precio es el del catálogo.');
  const ultimo = (pedidos[1].cuerpo as any).messages.at(-1);
  assert.equal(ultimo.role, 'user');
  assert.match(ultimo.content[0].text, /^<system-reminder>Control de la respuesta/);
});

test('sin créditos o sin tarjeta, el gateway queda como no disponible; una negativa pasa a una persona', async () => {
  const sinTarjeta = gatewayFalso([{ status: 403, body: { error: { message: 'AI Gateway requires a valid credit card on file', type: 'customer_verification_required' } } }]);
  await assert.rejects(modeloClaude({ cliente: sinTarjeta.cliente }).paso([{ rol: 'cliente', texto: 'hola' }], herramientas),
    (e: unknown) => e instanceof ModeloNoDisponible && e.motivo === 'http_403');

  const negativa = gatewayFalso([{ status: 200, body: { ...mensaje([], 'refusal'), stop_details: { type: 'refusal', category: 'general_harms', explanation: null } } }]);
  await assert.rejects(modeloClaude({ cliente: negativa.cliente }).paso([{ rol: 'cliente', texto: 'x' }], herramientas), ModeloSeNego);
});

test('con el principal caído, el resto del turno lo atiende el respaldo y queda anotado', async () => {
  let llamadas = 0;
  const caido: Modelo = { nombre: 'gateway:prueba', async paso() { llamadas++; throw new ModeloNoDisponible('http_402', 'sin créditos'); } };
  const respaldo: Modelo = { nombre: 'sin-ia', async paso() { return { texto: 'hola sin IA', llamadas: [], tokensEntrada: 0, tokensSalida: 0 }; } };
  const errores = console.warn;
  console.warn = () => {};
  try {
    const m = conRespaldo(caido, respaldo);
    const a = await m.paso([], []);
    const b = await m.paso([], []);
    assert.equal(a.modelo, 'sin-ia');
    assert.equal(b.texto, 'hola sin IA');
    assert.equal(llamadas, 1, 'una vez caído, no lo vuelve a intentar en el mismo turno');
    assert.equal(m.motivo(), 'http_402');
  } finally {
    console.warn = errores;
  }
});

test('el costo de Haiku 5.5 por millón de tokens', () => {
  // 1.000 de entrada a 0,10; 3.000 escritos en caché a 0,125; 50 de salida a 0,50.
  assert.equal(costoDe('anthropic/claude-haiku-5.5', { entrada: 1000, salida: 50, cacheLectura: 0, cacheEscritura: 3000 }), 0.0005);
  assert.equal(costoDe('modelo/desconocido', { entrada: 1, salida: 1, cacheLectura: 0, cacheEscritura: 0 }), 0);
});
