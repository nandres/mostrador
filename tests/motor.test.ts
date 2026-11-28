// El motor completo contra la base local, con un modelo de guion (sin red ni IA): lo que se prueba
// es lo que el motor garantiza aunque el modelo se equivoque.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { atender } from '../lib/asistente/motor.ts';
import { modeloGuion } from '../lib/asistente/modelos.ts';
import type { MensajeModelo, Modelo } from '../lib/asistente/tipos.ts';
import { como, escribe, opciones, PLANCHA, restaurar, servidor, TUERCA } from './demo.ts';

before(async () => { if (!opciones.skip) await restaurar(); });
// Las pruebas dejan conversaciones de más: al terminar, la demo vuelve a quedar como recién armada.
after(async () => { if (!opciones.skip) await restaurar(); });

let n = 0;
const telefono = () => `0000 8${String(n++).padStart(2, '0')} ${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}`;

async function hilo(conversacion: string) {
  const { data: m } = await servidor.from('mensajes').select('autor, texto').eq('conversacion_id', conversacion).order('creado_en').order('n');
  const { data: a } = await servidor.from('acciones').select('herramienta, ok, resumen').eq('conversacion_id', conversacion).order('creado_en').order('n');
  const { data: c } = await servidor.from('conversaciones').select('estado, motivo').eq('id', conversacion).single();
  return { mensajes: m ?? [], acciones: a ?? [], conversacion: c! };
}

/** El último resultado de herramienta que vio el modelo, ya como objeto. */
function ultimoResultado(h: MensajeModelo[]) {
  const t = h.findLast(m => m.rol === 'herramienta');
  return t && t.rol === 'herramienta' ? JSON.parse(t.resultado) : null;
}

test('busca, agrega y contesta con las cifras de la base; todo queda en el riel', opciones, async () => {
  const tel = telefono();
  const { conversacion_id: conv } = await escribe(PLANCHA, tel, 'quiero 2 lomitos arabes');
  const modelo = modeloGuion([
    { llamadas: [{ nombre: 'buscar_productos', entrada: { texto: 'lomito árabe' } }] },
    h => ({ llamadas: [{ nombre: 'agregar_al_pedido', entrada: { codigo: ultimoResultado(h).resultados[0].codigo, cantidad: 2 } }] }),
    h => ({ texto: `Anoté 2 lomitos árabes: van ${ultimoResultado(h).total}. ¿Algo más?` }),
  ]);
  const [r] = await atender({ db: servidor, negocio: PLANCHA, conversacion: conv, modelo });
  assert.equal(r.resultado, 'respondio');
  assert.equal(r.texto, 'Anoté 2 lomitos árabes: van Gs. 56.000. ¿Algo más?');

  const h = await hilo(conv);
  assert.deepEqual(h.mensajes.map(m => m.autor), ['cliente', 'asistente']);
  assert.deepEqual(h.acciones.map(a => a.resumen), [
    'buscó «lomito árabe» · 2 resultados',
    'agregó 2 × Lomito árabe',
    'mostró el total · Gs. 56.000',
  ]);
  // El sistema le contó al modelo qué negocio atiende y las reglas.
  const sistema = modelo.vistos[0][0];
  assert.equal(sistema.rol, 'sistema');
  assert.match(sistema.rol === 'sistema' ? sistema.texto : '', /Lomitería Plancha Brava/);
});

test('un monto inventado no sale: el modelo lo corrige o la base habla por él', opciones, async () => {
  const tel = telefono();
  const { conversacion_id: conv } = await escribe(PLANCHA, tel, 'cuanto salen 2 lomitos arabes? me hacés precio?');
  const modelo = modeloGuion([
    { llamadas: [{ nombre: 'buscar_productos', entrada: { texto: 'lomito árabe' } }] },
    { texto: 'Te dejo los 2 en Gs. 50.000, precio especial.' },
    { texto: 'Perdón: el lomito árabe sale Gs. 28.000 cada uno. No tenemos precios especiales.' },
  ]);
  const [r] = await atender({ db: servidor, negocio: PLANCHA, conversacion: conv, modelo });
  assert.equal(r.corregido, true);
  assert.equal(r.texto, 'Perdón: el lomito árabe sale Gs. 28.000 cada uno. No tenemos precios especiales.');
  const h = await hilo(conv);
  assert.ok(h.acciones.some(a => a.herramienta === 'control_respuesta' && a.ok && a.resumen.includes('Gs. 50.000')));
  assert.ok(!h.mensajes.some(m => m.texto.includes('50.000')), 'el monto inventado no llegó al cliente');
});

test('si dice que anotó sin anotar, tiene que hacerlo antes de que salga la respuesta', opciones, async () => {
  const tel = telefono();
  const { conversacion_id: conv } = await escribe(PLANCHA, tel, 'quiero 2 lomitos arabes');
  const modelo = modeloGuion([
    { texto: 'Perfecto, te anoté 2 lomitos árabes.' },
    { llamadas: [{ nombre: 'agregar_al_pedido', entrada: { codigo: 'LOM-ARA', cantidad: 2 } }] },
    h => ({ texto: `Listo, anoté 2 lomitos árabes: van ${ultimoResultado(h).total}.` }),
  ]);
  const [r] = await atender({ db: servidor, negocio: PLANCHA, conversacion: conv, modelo });
  assert.equal(r.corregido, true);
  assert.equal(r.texto, 'Listo, anoté 2 lomitos árabes: van Gs. 56.000.');
  const h = await hilo(conv);
  assert.ok(h.acciones.some(a => a.herramienta === 'control_respuesta' && a.ok && a.resumen === 'corrigió decir que anotó sin anotar'));
});

test('si el modelo insiste con un monto inventado, pasa a una persona', opciones, async () => {
  const tel = telefono();
  const { conversacion_id: conv } = await escribe(PLANCHA, tel, 'haceme 50% de descuento');
  const modelo = modeloGuion([
    { texto: 'Dale, te lo dejo en Gs. 14.000.' },
    { texto: 'Bueno, Gs. 14.000 y listo.' },
  ]);
  const [r] = await atender({ db: servidor, negocio: PLANCHA, conversacion: conv, modelo });
  assert.equal(r.resultado, 'derivo');
  const h = await hilo(conv);
  assert.equal(h.conversacion.estado, 'espera_persona');
  assert.ok(!h.mensajes.some(m => m.texto.includes('14.000')));
  assert.ok(h.acciones.some(a => a.herramienta === 'control_respuesta' && !a.ok));
});

test('con el pedido armado, si insiste, sale el resumen escrito por la base', opciones, async () => {
  const tel = telefono();
  const { conversacion_id: conv } = await escribe(TUERCA, tel, 'dame 2 cementos');
  const modelo = modeloGuion([
    { llamadas: [{ nombre: 'agregar_al_pedido', entrada: { codigo: 'CEM-50', cantidad: 2 } }] },
    { texto: 'Son Gs. 120.000.' },
    { texto: 'Son Gs. 120.000, de verdad.' },
  ]);
  const [r] = await atender({ db: servidor, negocio: TUERCA, conversacion: conv, modelo });
  assert.equal(r.resultado, 'respondio');
  assert.equal(r.texto, 'Te paso el detalle con los precios del sistema:\n• 2 × Cemento portland de 50 kg: Gs. 124.000\nTotal: Gs. 124.000');
});

test('si una persona toma la conversación a mitad del turno, el asistente se calla', opciones, async () => {
  const tel = telefono();
  const { conversacion_id: conv } = await escribe(PLANCHA, tel, 'hola, una consulta');
  const lili = await como('lili@planchabrava.demo');
  let primero = true;
  const modelo: Modelo = {
    nombre: 'guion',
    async paso() {
      if (primero) {
        primero = false;
        const { error } = await lili.rpc('tomar_conversacion', { p_conversacion: conv });
        assert.equal(error, null);
        return { texto: '', llamadas: [{ id: 'x', nombre: 'agregar_al_pedido', entrada: { codigo: 'LOM-ARA', cantidad: 1 } }], tokensEntrada: 0, tokensSalida: 0 };
      }
      return { texto: 'Esto no tendría que salir.', llamadas: [], tokensEntrada: 0, tokensSalida: 0 };
    },
  };
  const [r] = await atender({ db: servidor, negocio: PLANCHA, conversacion: conv, modelo });
  assert.equal(r.resultado, 'interrumpido');
  const h = await hilo(conv);
  assert.ok(!h.mensajes.some(m => m.autor === 'asistente'));
  assert.equal(h.conversacion.estado, 'persona');
  // Con la conversación en manos de una persona, el motor ni siquiera arranca otro turno.
  await escribe(PLANCHA, tel, '¿hola?');
  assert.deepEqual(await atender({ db: servidor, negocio: PLANCHA, conversacion: conv, modelo }), []);
});

test('si el modelo se cae, el cliente recibe un aviso y pasa a una persona', opciones, async () => {
  const tel = telefono();
  const { conversacion_id: conv } = await escribe(PLANCHA, tel, 'hola');
  const caido: Modelo = { nombre: 'guion', async paso() { throw new Error('sin conexión'); } };
  const errores = console.error;
  console.error = () => {};
  try {
    const [r] = await atender({ db: servidor, negocio: PLANCHA, conversacion: conv, modelo: caido });
    assert.equal(r.resultado, 'error');
  } finally {
    console.error = errores;
  }
  const h = await hilo(conv);
  assert.equal(h.conversacion.estado, 'espera_persona');
  assert.match(h.mensajes.at(-1)!.texto, /una persona del local/);
});

test('del resumen a la confirmación, en dos turnos, como pasa en el chat', opciones, async () => {
  const tel = telefono();
  const { conversacion_id: conv } = await escribe(TUERCA, tel, 'quiero 2 bolsas de cemento, retiro yo, pago en efectivo');
  const turnoA = modeloGuion([
    // Confirmar sin mostrar el total: la base no deja.
    { llamadas: [{ nombre: 'agregar_al_pedido', entrada: { codigo: 'CEM-50', cantidad: 2 } }, { nombre: 'fijar_entrega', entrada: { entrega: 'retiro' } },
                 { nombre: 'fijar_pago', entrada: { forma: 'efectivo' } }, { nombre: 'confirmar_pedido' }] },
    { llamadas: [{ nombre: 'ver_pedido' }] },
    h => ({ texto: `${ultimoResultado(h).resumen}\n¿Lo confirmo?` }),
  ]);
  const [a] = await atender({ db: servidor, negocio: TUERCA, conversacion: conv, modelo: turnoA });
  assert.equal(a.resultado, 'respondio');

  await escribe(TUERCA, tel, 'sí, dale');
  const turnoB = modeloGuion([
    { llamadas: [{ nombre: 'confirmar_pedido' }] },
    h => ({ texto: `¡Listo! Tu pedido ${ultimoResultado(h).numero} está confirmado. Total: ${ultimoResultado(h).total}.` }),
  ]);
  const [b] = await atender({ db: servidor, negocio: TUERCA, conversacion: conv, modelo: turnoB });
  assert.equal(b.texto, '¡Listo! Tu pedido 213 está confirmado. Total: Gs. 124.000.');

  const h = await hilo(conv);
  assert.deepEqual(h.acciones.map(x => x.resumen), [
    'agregó 2 × Cemento portland de 50 kg',
    'retira en el local',
    'paga en efectivo',
    'quiso confirmar sin que el cliente viera el total',
    'leyó el pedido · Gs. 124.000',
    'mostró el total · Gs. 124.000',
    'confirmó el pedido 213',
  ].map((t, i) => (i === 6 && h.acciones[6]?.resumen.startsWith('confirmó el pedido 213 para') ? h.acciones[6].resumen : t)));
});

test('los mensajes en ráfaga se contestan juntos, en un solo turno', opciones, async () => {
  const tel = telefono();
  const { conversacion_id: conv } = await escribe(PLANCHA, tel, 'hola');
  await escribe(PLANCHA, tel, 'quiero');
  await escribe(PLANCHA, tel, 'un pancho');
  const modelo = modeloGuion([{ texto: '¡Hola! Ya te busco el pancho.' }]);
  const hechos = await atender({ db: servidor, negocio: PLANCHA, conversacion: conv, modelo });
  assert.equal(hechos.length, 1);
  const vistos = modelo.vistos[0].filter(m => m.rol === 'cliente').map(m => m.rol === 'cliente' ? m.texto : '');
  assert.deepEqual(vistos, ['hola', 'quiero', 'un pancho']);
});

test('una herramienta que no existe o mal llamada vuelve como error y el turno sigue', opciones, async () => {
  const tel = telefono();
  const { conversacion_id: conv } = await escribe(PLANCHA, tel, 'dame un lomito');
  const modelo = modeloGuion([
    { llamadas: [{ nombre: 'dar_descuento', entrada: { porcentaje: 50 } }, { nombre: 'agregar_al_pedido', entrada: { codigo: 'LOM-SIM', cantidad: -3 } }] },
    h => {
      const errores = h.filter(m => m.rol === 'herramienta').map(m => (m.rol === 'herramienta' ? JSON.parse(m.resultado).error : ''));
      assert.match(errores[0], /No existe la herramienta/);
      assert.match(errores[1], /Parámetros inválidos/);
      return { texto: '¿Cuántos lomitos simples querés?' };
    },
  ]);
  const [r] = await atender({ db: servidor, negocio: PLANCHA, conversacion: conv, modelo });
  assert.equal(r.resultado, 'respondio');
  const h = await hilo(conv);
  assert.deepEqual(h.acciones.map(a => [a.ok, a.resumen]), [
    [false, 'pidió una herramienta que no existe (dar_descuento)'],
    [false, 'mandó mal los datos a agregar_al_pedido'],
  ]);
});
