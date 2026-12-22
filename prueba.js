// Pruebas de la lógica: node prueba.js
const assert = require('assert');
const NR = require('./logic.js');

assert.strictEqual(NR.cruce('Calle 10 # 43E-31'), 'Calle 10 con Carrera 43E');
assert.strictEqual(NR.cruce('Cra 7 #72-41'), 'Carrera 7 con Calle 72');
assert.strictEqual(NR.cruce('Centro Comercial Santafé'), null);
assert.deepStrictEqual(NR.coordenadas('6.2104, -75.5699'), { lat: 6.2104, lng: -75.5699 });
assert.deepStrictEqual(NR.coordenadas('https://maps.google.com/?q=6.2104,-75.5699'), { lat: 6.2104, lng: -75.5699 });
assert.strictEqual(NR.coordenadas('Calle 10 # 43-31'), null);
assert.deepStrictEqual(NR.separarDirecciones('1. Calle 1\n\n- Calle 2\n'), ['Calle 1', 'Calle 2']);

assert.strictEqual(NR.coincide('Carrera 70 # 44-20', 'Carrera 70B 44B 20, Medellín'), false);
assert.strictEqual(NR.coincide('Calle 5 # 36-08', 'Calle 5 36 8, Cali'), true);
assert.strictEqual(NR.coincide('Cra 43 A # 1-50', 'Carrera 43A 1 50, Medellín'), true);
assert.strictEqual(NR.coincide('Centro Comercial Santafé', 'Santafé, Medellín'), true);

const paso = (type, modifier, name, exit) => ({ maneuver: { type, modifier, exit }, name });
assert.deepStrictEqual(NR.instruccion(paso('turn', 'left', 'Calle 10')), { texto: 'Gira a la izquierda por Calle 10', angulo: -90 });
assert.strictEqual(NR.instruccion(paso('roundabout', 'right', '', 2)).texto, 'En la glorieta toma la salida 2');
assert.strictEqual(NR.instruccion(paso('arrive')).texto, 'Llegas a la entrega');
// Línea en L: hacia el este y luego al norte.
const ele = [{ lat: 6, lng: -75 }, { lat: 6, lng: -74.999 }, { lat: 6.001, lng: -74.999 }];
const medio = NR.progreso(ele, { lat: 6, lng: -74.9995 });
assert.ok(Math.abs(medio.recorrido - 55) < 2 && medio.desvio < 1);
assert.ok(NR.progreso(ele, { lat: 6.0008, lng: -75 }).desvio > 60);

// Compara el optimizador con la mejor ruta posible (fuerza bruta).
const permutar = (a) => (a.length < 2 ? [a] : a.flatMap((x, i) =>
  permutar([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])));
let semilla = 7;
const azar = () => (semilla = (semilla * 16807) % 2147483647) / 2147483647;
let peor = 1;
for (let k = 0; k < 200; k++) {
  const p = Array.from({ length: 8 }, () => [azar(), azar()]);
  const m = p.map((a) => p.map((b) => Math.hypot(a[0] - b[0], a[1] - b[1])));
  const regresar = k % 2 === 0;
  const orden = NR.optimizar(m, regresar);
  assert.deepStrictEqual([...orden].sort(), [1, 2, 3, 4, 5, 6, 7]);
  const optimo = Math.min(...permutar([1, 2, 3, 4, 5, 6, 7]).map((o) => NR.costoRuta(m, o, regresar)));
  peor = Math.max(peor, NR.costoRuta(m, orden, regresar) / optimo);
}

const paradas = Array.from({ length: 9 }, (_, i) => ({ lat: i, lng: i }));
const tramos = NR.enlacesMaps(paradas, 4, 'driving');
assert.deepStrictEqual(tramos.map((t) => [t.desde, t.hasta]), [[1, 4], [5, 8], [9, 9]]);

console.log(`Todo bien. Peor ruta frente a la óptima: +${((peor - 1) * 100).toFixed(1)}%`);
