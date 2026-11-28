// Pruebas contra Supabase local (npx supabase@3.3.0 start). Si no hay base, se saltean; en CI fallan.
// Verifican lo que solo la base puede garantizar: que un negocio no ve ni toca a otro, que nadie
// escribe por fuera de las funciones, y que la constancia de lo conversado no se edita.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { anon, como, idDemo, opciones, PLANCHA, restaurar, servidor, TUERCA } from './demo.ts';

const TABLAS = ['negocios', 'miembros', 'categorias', 'productos', 'zonas_envio', 'horarios', 'conocimiento',
  'clientes', 'conversaciones', 'turnos', 'mensajes', 'acciones', 'pedidos', 'pedido_items'];

before(async () => { if (!opciones.skip) await restaurar(); });
// Las pruebas dejan conversaciones de más: al terminar, la demo vuelve a quedar como recién armada.
after(async () => { if (!opciones.skip) await restaurar(); });

test('sin sesión no se ve ninguna tabla', opciones, async () => {
  for (const tabla of TABLAS) {
    const { data, error } = await anon.from(tabla).select('*').limit(1);
    assert.ok(error || (data ?? []).length === 0, `anon ve ${tabla}`);
  }
});

test('cada miembro ve solo su negocio', opciones, async () => {
  const oscar = await como('oscar@planchabrava.demo');
  const derlis = await como('derlis@tuercaytarugo.demo');
  for (const tabla of TABLAS) {
    const col = tabla === 'negocios' ? 'id' : 'negocio_id';
    const { data: a, error: ea } = await oscar.from(tabla).select(col);
    assert.equal(ea, null, `${tabla}: ${ea?.message}`);
    assert.ok((a ?? []).every((f: Record<string, string>) => f[col] === PLANCHA), `Óscar ve otro negocio en ${tabla}`);
    const { data: b } = await derlis.from(tabla).select(col);
    assert.ok((b ?? []).every((f: Record<string, string>) => f[col] === TUERCA), `Derlis ve otro negocio en ${tabla}`);
  }
  const { count } = await oscar.from('conversaciones').select('*', { count: 'exact', head: true });
  assert.equal(count, 5);
});

test('desde la sesión no se escribe nada directo en las tablas', opciones, async () => {
  const oscar = await como('oscar@planchabrava.demo');
  const intentos = [
    oscar.from('mensajes').insert({ negocio_id: PLANCHA, conversacion_id: PLANCHA, autor: 'asistente', texto: 'hola' }),
    oscar.from('productos').update({ precio: 1 }).eq('negocio_id', PLANCHA),
    oscar.from('pedidos').update({ subtotal: 1 }).eq('negocio_id', PLANCHA),
    oscar.from('pedido_items').delete().eq('negocio_id', PLANCHA),
    oscar.from('conversaciones').update({ estado: 'cerrada' }).eq('negocio_id', PLANCHA),
  ];
  for (const intento of intentos) {
    const { error } = await intento;
    assert.ok(error, 'una escritura directa tenía que fallar');
    assert.equal(error.code, '42501', error.message);
  }
  const { data } = await servidor.from('productos').select('precio').eq('id', idDemo('producto:plancha-brava:LOM-ARA')).single();
  assert.equal(data?.precio, 28000);
});

test('las herramientas del asistente no se llaman desde una sesión ni sin sesión', opciones, async () => {
  const oscar = await como('oscar@planchabrava.demo');
  const llamadas: [string, Record<string, unknown>][] = [
    ['registrar_mensaje_cliente', { p_negocio: PLANCHA, p_telefono: '0000 111 222', p_texto: 'x', p_canal: 'simulado', p_externo: 'intento-123' }],
    ['agregar_al_pedido', { p_negocio: PLANCHA, p_turno: PLANCHA, p_codigo: 'LOM-ARA', p_cantidad: 1 }],
    ['confirmar_pedido', { p_negocio: PLANCHA, p_turno: PLANCHA }],
    ['buscar_productos', { p_negocio: PLANCHA, p_texto: 'lomito' }],
    ['restaurar_demo', {}],
  ];
  for (const [nombre, args] of llamadas) {
    for (const db of [anon, oscar]) {
      const { error } = await db.rpc(nombre, args);
      assert.ok(error, `${nombre} no tenía que poder llamarse`);
      assert.equal(error.code, '42501', `${nombre}: ${error.message}`);
    }
  }
});

test('ni el servidor cruza datos entre negocios', opciones, async () => {
  // Un producto de la ferretería en un pedido de la lomitería: la clave compuesta lo rechaza.
  const { data: ped } = await servidor.from('pedidos').select('id').eq('negocio_id', PLANCHA).eq('estado', 'armando').limit(1).single();
  const { error } = await servidor.from('pedido_items').insert({
    negocio_id: PLANCHA, pedido_id: ped!.id, producto_id: idDemo('producto:tuerca-y-tarugo:CEM-50'),
    codigo: 'CEM-50', nombre: 'Cemento', unidad: 'bolsa', cantidad: 1, precio_unitario: 1,
  });
  assert.equal(error?.code, '23503', error?.message);

  // Una fila no se muda de negocio.
  const { error: e2 } = await servidor.from('productos').update({ negocio_id: TUERCA }).eq('id', idDemo('producto:plancha-brava:LOM-ARA'));
  assert.equal(e2?.code, 'MOS02', e2?.message);
});

test('lo conversado no se edita ni se borra, ni siquiera desde el servidor', opciones, async () => {
  const { data: m } = await servidor.from('mensajes').select('id').eq('negocio_id', PLANCHA).limit(1).single();
  const { error: e1 } = await servidor.from('mensajes').update({ texto: 'otra cosa' }).eq('id', m!.id);
  assert.equal(e1?.code, 'MOS31', e1?.message);
  const { error: e2 } = await servidor.from('mensajes').delete().eq('id', m!.id);
  assert.equal(e2?.code, 'MOS31', e2?.message);
  const { data: a } = await servidor.from('acciones').select('id').eq('negocio_id', PLANCHA).limit(1).single();
  const { error: e3 } = await servidor.from('acciones').update({ ok: false }).eq('id', a!.id);
  assert.equal(e3?.code, 'MOS31', e3?.message);
  const { data: c } = await servidor.from('conversaciones').select('id').eq('negocio_id', PLANCHA).limit(1).single();
  const { error: e4 } = await servidor.from('conversaciones').delete().eq('id', c!.id);
  assert.equal(e4?.code, 'MOS31', e4?.message);
});

test('la restauración de la demo se puede repetir y deja todo igual', opciones, async () => {
  await restaurar();
  await restaurar();
  const { count: conv } = await servidor.from('conversaciones').select('*', { count: 'exact', head: true }).in('negocio_id', [PLANCHA, TUERCA]);
  assert.equal(conv, 9);
  const { data: ped } = await servidor.from('pedidos').select('numero, total').eq('negocio_id', PLANCHA).eq('estado', 'confirmado');
  assert.deepEqual(ped, [{ numero: 47, total: 78000 }]);
});
