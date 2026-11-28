// Los controles de la respuesta, sin base: qué cuenta como afirmar que se anotó o confirmó algo.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { respuestaDeRespaldo, revisar } from '../lib/asistente/controles.ts';

const nada = () => ({ agrego: false, confirmado: false, respaldo: new Set<number>() });

test('decir que anotó sin haber anotado', () => {
  assert.equal(revisar('Perfecto. Agregando al pedido: 2 lomitos árabes.', nada()).agregoSinAgregar, true);
  assert.equal(revisar('Te anoté 2 lomitos.', nada()).agregoSinAgregar, true);
  assert.equal(revisar('Te anoté 2 lomitos.', { ...nada(), agrego: true }).agregoSinAgregar, false);
  // Una pregunta no afirma nada.
  assert.equal(revisar('¿Te lo anoto?', nada()).agregoSinAgregar, false);
  assert.equal(revisar('La doble sale Gs. 32.000. ¿Te anoto una?', { ...nada(), respaldo: new Set([32000]) }).agregoSinAgregar, false);
});

test('decir que confirmó sin haber confirmado, o con un número que no existe', () => {
  assert.equal(revisar('¡Listo! Tu pedido 48 está confirmado.', nada()).confirmoSinConfirmar, true);
  assert.equal(revisar('¿Lo confirmás?', nada()).confirmoSinConfirmar, false);
  assert.equal(revisar('El pedido está listo para confirmar.', nada()).confirmoSinConfirmar, false);
  const r = revisar('¡Listo! Tu pedido 48 está confirmado.', { agrego: false, confirmado: true, respaldo: new Set([47]) });
  assert.equal(r.confirmoSinConfirmar, false);
  assert.deepEqual(r.numerosAjenos, [48]);
  assert.deepEqual(revisar('Tu pedido nº 47 sale ahora.', { agrego: false, confirmado: true, respaldo: new Set([47]) }).numerosAjenos, []);
});

test('lo que sale si el modelo no corrige', () => {
  const pedido = {
    id: 'x', numero: null, estado: 'armando', entrega: null, zona: null, lugar: null, direccion: null, forma_pago: null, nota: null,
    subtotal: 56000, costo_envio: 0, total: 56000, programado_para: null, faltantes: [],
    items: [{ id: 'i', codigo: 'LOM-ARA', nombre: 'Lomito árabe', unidad: 'unidad', cantidad: 2, precio_unitario: 28000, importe: 56000, nota: null }],
    resumen: '• 2 × Lomito árabe: Gs. 56.000\nTotal: Gs. 56.000',
  };
  const sinAnotar = { cifras: [], agregoSinAgregar: true, confirmoSinConfirmar: false, numerosAjenos: [] };
  assert.equal(respuestaDeRespaldo(sinAnotar, null), 'Disculpá, no llegué a anotar tu pedido. ¿Me lo repetís con las cantidades?');
  assert.equal(respuestaDeRespaldo(sinAnotar, pedido), 'Así va tu pedido, según el sistema:\n• 2 × Lomito árabe: Gs. 56.000\nTotal: Gs. 56.000\n¿Lo confirmo?');
  assert.match(respuestaDeRespaldo(sinAnotar, { ...pedido, faltantes: ['forma de pago'] })!, /Para terminar me falta saber: forma de pago\.$/);
  // Una cifra inventada sin pedido armado no tiene respaldo posible: pasa a una persona.
  assert.equal(respuestaDeRespaldo({ ...sinAnotar, agregoSinAgregar: false, cifras: [1000] }, null), null);
});
