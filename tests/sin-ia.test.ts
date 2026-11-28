// El modo sin IA contra la base local: lo que tiene que resolver solo, con reglas, cuando la IA no
// está. Las cifras siguen saliendo de la base y cada respuesta avisa que es automática.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { atender } from '../lib/asistente/motor.ts';
import { AVISO_SIN_IA, modeloSinIA, renglonesPedidos } from '../lib/asistente/sin-ia.ts';
import { escribe, opciones, PLANCHA, restaurar, servidor, TUERCA } from './demo.ts';

before(async () => { if (!opciones.skip) await restaurar(); });
after(async () => { if (!opciones.skip) await restaurar(); });

let n = 0;
const telefono = () => `0000 7${String(n++).padStart(2, '0')} ${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}`;

async function charla(negocio: string, tel: string, texto: string) {
  const { conversacion_id } = await escribe(negocio, tel, texto);
  const [r] = await atender({ db: servidor, negocio, conversacion: conversacion_id, modelo: modeloSinIA() });
  return { ...r, conversacion: conversacion_id };
}

test('separa lo que se pidió con cantidad', () => {
  assert.deepEqual(renglonesPedidos('hola, quiero 2 lomitos arabes y una coca grande de cola, para retirar'), [
    { cantidad: 2, que: 'lomitos arabes' },
    { cantidad: 1, que: 'coca grande de cola' },
  ]);
  assert.deepEqual(renglonesPedidos('necesito 3 bolsas de cemento y 2 de cal'), [{ cantidad: 3, que: 'cemento' }, { cantidad: 2, que: 'cal' }]);
  assert.deepEqual(renglonesPedidos('tienen pizza?'), []);
});

test('toma un pedido completo y lo confirma, con las cifras de la base', opciones, async () => {
  const tel = telefono();
  const a = await charla(PLANCHA, tel, 'hola, quiero 2 lomitos arabes y una coca grande de cola, para retirar, pago en efectivo');
  assert.equal(a.resultado, 'respondio');
  assert.equal(a.modelo, 'sin-ia');
  assert.match(a.texto!, /2 × Lomito árabe: Gs\. 56\.000/);
  assert.match(a.texto!, /1 × Gaseosa 1,5 L: Gs\. 14\.000/);
  assert.match(a.texto!, /Total: Gs\. 70\.000/);
  assert.match(a.texto!, /¿Lo confirmo\?/);
  assert.ok(a.texto!.endsWith(AVISO_SIN_IA));

  const b = await charla(PLANCHA, tel, 'si dale');
  assert.match(b.texto!, /^¡Listo! Tu pedido 48 está confirmado\. Total: Gs\. 70\.000\./);
  const { data: p } = await servidor.from('pedidos').select('numero, estado, entrega, forma_pago, total').eq('conversacion_id', b.conversacion).single();
  assert.deepEqual(p, { numero: 48, estado: 'confirmado', entrega: 'retiro', forma_pago: 'efectivo', total: 70000 });
});

test('contesta envíos, horario y preguntas de la base de conocimiento', opciones, async () => {
  const envio = await charla(PLANCHA, telefono(), 'hacen delivery a lambare?');
  assert.match(envio.texto!, /^Sí, llegamos a Lambaré: el envío cuesta Gs\. 18\.000 y tarda unos 50 minutos\./);

  const horario = await charla(TUERCA, telefono(), 'a que hora abren?');
  assert.match(horario.texto!, /^Hoy: /);

  const tacc = await charla(PLANCHA, telefono(), 'tienen algo sin tacc?');
  assert.match(tacc.texto!, /celíacos/);
});

test('lo que no entiende o un reclamo, a una persona; lo que no hay, lo dice', opciones, async () => {
  const reclamo = await charla(PLANCHA, telefono(), 'quiero hablar con alguien del local');
  assert.equal(reclamo.resultado, 'derivo');
  const { data: c } = await servidor.from('conversaciones').select('estado').eq('id', reclamo.conversacion).single();
  assert.equal(c?.estado, 'espera_persona');

  const pizza = await charla(PLANCHA, telefono(), 'tienen pizza?');
  assert.equal(pizza.resultado, 'derivo', 'sin nada que contestar, pasa a una persona');

  const noHay = await charla(PLANCHA, telefono(), 'quiero 2 pizzas');
  assert.match(noHay.texto!, /No encontré «pizzas» en el catálogo/);
});

test('el stock también manda sin IA', opciones, async () => {
  const r = await charla(TUERCA, telefono(), 'quiero 30 metros de cable de 4mm');
  assert.match(r.texto!, /Solo quedan 25 metros de Cable unipolar de 4 mm²/);
});
