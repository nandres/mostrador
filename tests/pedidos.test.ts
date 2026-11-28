// Las herramientas del asistente, llamadas como las llama el motor (servidor, con un turno).
// Lo que se prueba es lo que el modelo no puede romper: las cifras salen del catálogo, el stock
// y las zonas se respetan, y un pedido no se confirma sin que el cliente vea el total y conteste.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { como, conversacionNueva, escribe, idDemo, opciones, PLANCHA, restaurar, rpc, rpcFalla, servidor, TUERCA } from './demo.ts';

type Pedido = {
  estado: string; numero: number | null; subtotal: number; costo_envio: number; total: number;
  items: { codigo: string; cantidad: number; importe: number; nota: string | null }[];
  faltantes: string[]; resumen: string; programado_para: string | null;
};

before(async () => { if (!opciones.skip) await restaurar(); });
// Las pruebas dejan conversaciones de más: al terminar, la demo vuelve a quedar como recién armada.
after(async () => { if (!opciones.skip) await restaurar(); });

test('un mensaje repetido por el canal entra una sola vez', opciones, async () => {
  const externo = `prueba-${randomUUID()}`;
  const args = { p_negocio: PLANCHA, p_telefono: '0000 900 001', p_texto: 'hola', p_canal: 'simulado', p_externo: externo };
  const a = await rpc<{ mensaje_id: string; duplicado: boolean; conversacion_id: string }>('registrar_mensaje_cliente', args);
  const b = await rpc<{ mensaje_id: string; duplicado: boolean; conversacion_id: string }>('registrar_mensaje_cliente', args);
  assert.equal(a.duplicado, false);
  assert.equal(b.duplicado, true);
  assert.equal(a.mensaje_id, b.mensaje_id);
  const { count } = await servidor.from('mensajes').select('*', { count: 'exact', head: true }).eq('externo_id', externo);
  assert.equal(count, 1);
});

test('dos procesos no atienden la misma conversación a la vez', opciones, async () => {
  const { conversacion, turno } = await conversacionNueva(PLANCHA);
  const segundo = await rpc('reclamar_turno', { p_negocio: PLANCHA, p_conversacion: conversacion, p_modelo: 'prueba' });
  assert.equal(segundo, null);
  await rpc('registrar_respuesta', { p_negocio: PLANCHA, p_turno: turno, p_texto: '¡Hola!' });
  await rpc('cerrar_turno', { p_negocio: PLANCHA, p_turno: turno, p_resultado: 'respondio' });
  // Ya contestó: no hay nada pendiente.
  assert.equal(await rpc('reclamar_turno', { p_negocio: PLANCHA, p_conversacion: conversacion, p_modelo: 'prueba' }), null);
});

test('el precio y el importe salen del catálogo', opciones, async () => {
  const { turno } = await conversacionNueva(PLANCHA);
  let p = await rpc<Pedido>('agregar_al_pedido', { p_negocio: PLANCHA, p_turno: turno, p_codigo: 'lom-ara', p_cantidad: 2 });
  assert.equal(p.subtotal, 56000);
  p = await rpc<Pedido>('agregar_al_pedido', { p_negocio: PLANCHA, p_turno: turno, p_codigo: 'GAS-1500', p_cantidad: 1, p_nota: 'sabor cola' });
  p = await rpc<Pedido>('agregar_al_pedido', { p_negocio: PLANCHA, p_turno: turno, p_codigo: 'GAS-1500', p_cantidad: 1, p_nota: 'sabor cola' });
  assert.equal(p.items.length, 2, 'el mismo producto con la misma nota suma en el mismo renglón');
  assert.equal(p.subtotal, 56000 + 28000);
  assert.match(p.resumen, /2 × Gaseosa 1,5 L \(sabor cola\): Gs\. 28\.000/);
  assert.match(p.resumen, /Total: Gs\. 84\.000/);
  assert.deepEqual(p.faltantes, ['envío o retiro', 'forma de pago']);

  await rpcFalla('agregar_al_pedido', { p_negocio: PLANCHA, p_turno: turno, p_codigo: 'NO-EXISTE', p_cantidad: 1 }, 'MOS12');
  await rpcFalla('agregar_al_pedido', { p_negocio: PLANCHA, p_turno: turno, p_codigo: 'LOM-ARA', p_cantidad: 1.5 }, 'MOS11');
  await rpcFalla('agregar_al_pedido', { p_negocio: PLANCHA, p_turno: turno, p_codigo: 'LOM-ARA', p_cantidad: 0 }, 'MOS11');
  // Un producto de otro negocio no existe para este.
  await rpcFalla('agregar_al_pedido', { p_negocio: PLANCHA, p_turno: turno, p_codigo: 'CEM-50', p_cantidad: 1 }, 'MOS12');

  p = await rpc<Pedido>('quitar_del_pedido', { p_negocio: PLANCHA, p_turno: turno, p_codigo: 'GAS-1500', p_cantidad: 1 });
  assert.equal(p.subtotal, 70000);
  p = await rpc<Pedido>('quitar_del_pedido', { p_negocio: PLANCHA, p_turno: turno, p_codigo: 'GAS-1500' });
  assert.equal(p.subtotal, 56000);
});

test('el stock manda, y lo que se vende por metro admite fracciones', opciones, async () => {
  const { turno } = await conversacionNueva(TUERCA);
  const mensaje = await rpcFalla('agregar_al_pedido', { p_negocio: TUERCA, p_turno: turno, p_codigo: 'CAB-4', p_cantidad: 30 }, 'MOS10');
  assert.equal(mensaje, 'Solo quedan 25 metros de Cable unipolar de 4 mm².');
  await rpcFalla('agregar_al_pedido', { p_negocio: TUERCA, p_turno: turno, p_codigo: 'CAB-6', p_cantidad: 1 }, 'MOS10');
  const p = await rpc<Pedido>('agregar_al_pedido', { p_negocio: TUERCA, p_turno: turno, p_codigo: 'CAB-25', p_cantidad: 12.5 });
  assert.equal(p.subtotal, 60000);
});

test('el envío sale de la zona, y donde no hay zona no hay envío', opciones, async () => {
  const { turno } = await conversacionNueva(PLANCHA);
  await rpc('agregar_al_pedido', { p_negocio: PLANCHA, p_turno: turno, p_codigo: 'LOM-COM', p_cantidad: 1 });
  let p = await rpc<Pedido>('fijar_entrega', { p_negocio: PLANCHA, p_turno: turno, p_entrega: 'envio', p_lugar: 'lambare', p_direccion: 'Casa 12' });
  assert.equal(p.costo_envio, 18000);
  assert.equal(p.total, 48000);
  await rpcFalla('fijar_entrega', { p_negocio: PLANCHA, p_turno: turno, p_entrega: 'envio', p_lugar: 'Encarnación' }, 'MOS18');
  p = await rpc<Pedido>('fijar_entrega', { p_negocio: PLANCHA, p_turno: turno, p_entrega: 'retiro' });
  assert.equal(p.costo_envio, 0);
  await rpcFalla('fijar_pago', { p_negocio: PLANCHA, p_turno: turno, p_forma: 'cheque' }, 'MOS19');
});

test('el envío gratis y el mínimo de la ferretería', opciones, async () => {
  const { turno } = await conversacionNueva(TUERCA);
  await rpc('agregar_al_pedido', { p_negocio: TUERCA, p_turno: turno, p_codigo: 'LAM-9', p_cantidad: 2 });
  let p = await rpc<Pedido>('fijar_entrega', { p_negocio: TUERCA, p_turno: turno, p_entrega: 'envio', p_lugar: 'Luque', p_direccion: 'Calle 1' });
  assert.ok(p.faltantes.some(f => f.startsWith('llegar al mínimo')), p.faltantes.join());
  p = await rpc<Pedido>('agregar_al_pedido', { p_negocio: TUERCA, p_turno: turno, p_codigo: 'TAL-600', p_cantidad: 2 });
  assert.equal(p.subtotal, 19000 + 778000);
  assert.equal(p.costo_envio, 0, 'desde Gs. 600.000 el envío es gratis');
});

test('no se confirma sin que el cliente vea el total y conteste', opciones, async () => {
  const { conversacion, turno, telefono } = await conversacionNueva(TUERCA);
  await rpc('agregar_al_pedido', { p_negocio: TUERCA, p_turno: turno, p_codigo: 'CEM-50', p_cantidad: 2 });
  await rpcFalla('confirmar_pedido', { p_negocio: TUERCA, p_turno: turno }, 'MOS16');
  await rpc('fijar_entrega', { p_negocio: TUERCA, p_turno: turno, p_entrega: 'retiro' });
  const p = await rpc<Pedido>('fijar_pago', { p_negocio: TUERCA, p_turno: turno, p_forma: 'efectivo' });
  assert.deepEqual(p.faltantes, []);
  await rpcFalla('confirmar_pedido', { p_negocio: TUERCA, p_turno: turno }, 'MOS20');

  // El resumen que se mostró tiene que ser el de ahora.
  assert.equal(await rpc('marcar_resumen_mostrado', { p_negocio: TUERCA, p_turno: turno, p_total: 1 }), false);
  await rpc('registrar_respuesta', { p_negocio: TUERCA, p_turno: turno, p_texto: p.resumen });
  assert.equal(await rpc('marcar_resumen_mostrado', { p_negocio: TUERCA, p_turno: turno, p_total: p.total }), true);
  await rpcFalla('confirmar_pedido', { p_negocio: TUERCA, p_turno: turno }, 'MOS20');
  await rpc('cerrar_turno', { p_negocio: TUERCA, p_turno: turno, p_resultado: 'respondio' });

  // El cliente contesta: nuevo turno, y ahora sí.
  await escribe(TUERCA, telefono, 'sí, confirmo');
  const turno2 = await rpc<string>('reclamar_turno', { p_negocio: TUERCA, p_conversacion: conversacion, p_modelo: 'prueba' });
  const { data: antes } = await servidor.from('productos').select('stock').eq('id', idDemo('producto:tuerca-y-tarugo:CEM-50')).single();
  const ok = await rpc<Pedido>('confirmar_pedido', { p_negocio: TUERCA, p_turno: turno2 });
  assert.equal(ok.estado, 'confirmado');
  assert.equal(ok.numero, 213);
  const { data: despues } = await servidor.from('productos').select('stock').eq('id', idDemo('producto:tuerca-y-tarugo:CEM-50')).single();
  assert.equal(Number(antes!.stock) - Number(despues!.stock), 2, 'el stock se descuenta al confirmar');

  // Confirmado, sus renglones ya no cambian.
  const { data: item } = await servidor.from('pedido_items').select('id').eq('negocio_id', TUERCA).eq('codigo', 'CEM-50')
    .order('creado_en', { ascending: false }).limit(1).single();
  const { error } = await servidor.from('pedido_items').update({ cantidad: 9 }).eq('id', item!.id);
  assert.equal(error?.code, 'MOS15', error?.message);
});

test('si una persona toma la conversación, el asistente se calla', opciones, async () => {
  const { conversacion, turno } = await conversacionNueva(PLANCHA, 'quiero hablar con alguien');
  const lili = await como('lili@planchabrava.demo');
  const oscar = await como('oscar@planchabrava.demo');
  const { error: e1 } = await lili.rpc('tomar_conversacion', { p_conversacion: conversacion });
  assert.equal(e1, null, e1?.message);

  assert.equal(await rpc('registrar_respuesta', { p_negocio: PLANCHA, p_turno: turno, p_texto: 'tarde' }), null);
  await rpcFalla('agregar_al_pedido', { p_negocio: PLANCHA, p_turno: turno, p_codigo: 'LOM-ARA', p_cantidad: 1 }, 'MOS30');

  // Óscar no la tomó: no puede escribir. Lili sí.
  const { error: e2 } = await oscar.rpc('responder_como_persona', { p_conversacion: conversacion, p_texto: 'hola' });
  assert.equal(e2?.code, 'MOS31');
  const { error: e3 } = await lili.rpc('responder_como_persona', { p_conversacion: conversacion, p_texto: 'Hola, soy Lili. ¿En qué te ayudo?' });
  assert.equal(e3, null, e3?.message);

  // Derlis es de otro negocio: ni la ve.
  const derlis = await como('derlis@tuercaytarugo.demo');
  const { error: e4 } = await derlis.rpc('tomar_conversacion', { p_conversacion: conversacion });
  assert.equal(e4?.code, 'MOS31');

  // La suelta el dueño (aunque la haya tomado Lili) y vuelve el asistente.
  const { error: e5 } = await oscar.rpc('soltar_conversacion', { p_conversacion: conversacion });
  assert.equal(e5, null, e5?.message);
  const { data: c } = await servidor.from('conversaciones').select('estado, tomada_por').eq('id', conversacion).single();
  assert.deepEqual(c, { estado: 'asistente', tomada_por: null });
  const { data: sis } = await servidor.from('mensajes').select('texto').eq('conversacion_id', conversacion).eq('autor', 'sistema').order('n');
  assert.deepEqual(sis?.map(m => m.texto), ['Lili Cáceres tomó la conversación.', 'Óscar Giménez le devolvió la conversación al asistente.']);
});

test('el horario entiende los tramos que pasan la medianoche', opciones, async () => {
  type Horario = { abierto: boolean; cierra_a: string | null; abre_proximo: string | null };
  // Domingo 29-11-2026 00:15 en Asunción: sigue abierto el tramo del sábado a la noche.
  const a = await rpc<Horario>('estado_horario', { p_negocio: PLANCHA, p_en: '2026-11-29T00:15:00-03:00' });
  assert.equal(a.abierto, true);
  assert.equal(a.cierra_a, '00:30');
  // Lunes al mediodía: cerrado (los lunes no abre), y abre el martes a las 11.
  const b = await rpc<Horario>('estado_horario', { p_negocio: PLANCHA, p_en: '2026-11-30T12:00:00-03:00' });
  assert.equal(b.abierto, false);
  assert.equal(b.abre_proximo, '2026-12-01T11:00');
  // La ferretería el sábado a las 13: ya cerró, abre el lunes a las 7.
  const c = await rpc<Horario>('estado_horario', { p_negocio: TUERCA, p_en: '2026-11-28T13:00:00-03:00' });
  assert.equal(c.abierto, false);
  assert.equal(c.abre_proximo, '2026-11-30T07:00');
});
