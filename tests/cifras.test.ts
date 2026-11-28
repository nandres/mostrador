// El control de cifras, sin base: qué cuenta como plata en una respuesta y qué no.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enterosEn, montosEn, montosSinRespaldo } from '../lib/asistente/cifras.ts';
import { cant, demora, gs } from '../lib/formato.ts';

test('reconoce los montos en guaraníes como los escribe la gente', () => {
  assert.deepEqual(montosEn('El lomito árabe sale Gs. 28.000.'), [28000]);
  assert.deepEqual(montosEn('son Gs 56000 en total'), [56000]);
  assert.deepEqual(montosEn('₲ 7.600 el metro'), [7600]);
  assert.deepEqual(montosEn('te sale 14.000 guaraníes'), [14000]);
  assert.deepEqual(montosEn('van 48.000 hasta ahora'), [48000]);
  assert.deepEqual(montosEn('unos 56 mil'), [56000]);
  assert.deepEqual(montosEn('Total: Gs. 1.250.000 · Paga en efectivo'), [1250000]);
});

test('no confunde con plata lo que no es plata', () => {
  assert.deepEqual(montosEn('Llega en unos 30 minutos.'), []);
  assert.deepEqual(montosEn('Tu pedido 47 está confirmado.'), []);
  assert.deepEqual(montosEn('Gaseosa 1,5 L y cable de 2,5 mm²'), []);
  assert.deepEqual(montosEn('Abrimos a las 18:30, escribinos al 0000 555 100'), []);
  assert.deepEqual(montosEn('Quedan 25 metros.'), []);
});

test('marca los montos que no salieron de la base', () => {
  const permitidos = [28000, 56000, 8000];
  assert.deepEqual(montosSinRespaldo('2 lomitos: Gs. 56.000, más envío Gs. 8.000', permitidos), []);
  assert.deepEqual(montosSinRespaldo('Te los dejo en Gs. 50.000 los dos', permitidos), [50000]);
});

test('saca los enteros de un resultado guardado', () => {
  assert.deepEqual(enterosEn({ resultados: [{ precio: 28000, nombre: 'Lomito árabe' }], total: 'Gs. 78.000' }), [28000, 78000]);
});

test('los formatos coinciden con los de la base', () => {
  assert.equal(gs(78000), 'Gs. 78.000');
  assert.equal(gs(1250000), 'Gs. 1.250.000');
  assert.equal(gs(0), 'Gs. 0');
  assert.equal(cant(2), '2');
  assert.equal(cant('12.500'), '12,5');
  assert.equal(demora(30), 'unos 30 minutos');
  assert.equal(demora(240), 'unas 4 horas');
});
