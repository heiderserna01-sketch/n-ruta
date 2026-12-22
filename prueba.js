// Pruebas de la lógica: node prueba.js
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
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

// Terminar en un punto distinto al de partida: se está en 5, hay paradas en 9 y 1, y la bodega está en 10.
const enLinea = [5, 9, 1, 10];
const conFin = NR.regresoA(enLinea.map((a) => enLinea.map((b) => Math.abs(a - b))));
assert.deepStrictEqual(NR.optimizar(conFin, true), [2, 1]);

// Contraseñas con números consecutivos.
for (const mala of ['123456789', '12345678', 'abc123456', 'Clave98765x', '987654321']) assert.notStrictEqual(NR.errorClave(mala), '', mala);
for (const buena of ['Clave-de-prueba-9', 'abcd1234', '13579246', '12341234', '11111111', 'corto']) {
  assert.strictEqual(NR.errorClave(buena) === '', buena !== 'corto', buena);
}

const t0 = Date.parse('2026-12-23T12:00:00Z');
const abierto = { inicio: '2026-12-23T12:00:00Z', minutos: 480, fin: null };
const horas = (h) => NR.estadoTurno(abierto, t0 + h * 3600000);
assert.deepStrictEqual([horas(1).abierto, horas(1).cumplido], [true, false]);
assert.deepStrictEqual([horas(8).abierto, horas(8).cumplido], [true, true]);
assert.strictEqual(horas(10).abierto, false); // vencido
assert.strictEqual(NR.estadoTurno({ ...abierto, fin: abierto.inicio }, t0).abierto, false);
assert.strictEqual(NR.estadoTurno(null, t0).abierto, false);

// Direcciones con "Sur" y de un municipio vecino (respuestas reales del buscador).
assert.strictEqual(NR.cruce('Carrera 42 #37 Sur-60'), 'Carrera 42 con Calle 37 Sur');
assert.ok(NR.coincide('Carrera 43 #38 Sur-35', 'Carrera 43 38 Sur 35, Zona Centro, Envigado'));
assert.ok(!NR.coincide('Carrera 43 #38 Sur-35', 'Carrera 43 38 35, Croacia, Bello'));
assert.ok(!NR.coincide('Carrera 43 #38 Sur-35', 'Carrera 43C 38 35, San Diego, Medellín'));
assert.ok(!NR.coincide('Carrera 43 #38 Sur-35', 'Carrera 43 38A Sur 35, Zona Centro, Envigado'));
const hallazgo = (hallado, municipio) => ({ hallado, municipio, tipo: 'PointAddress', puntaje: 100 });
const envigado = hallazgo('Carrera 48 32B Sur 139, Las Vegas, Envigado, Antioquia', 'Envigado');
assert.strictEqual(NR.elegir([envigado], 'Carrera 48 #32B Sur-139 C.C. Viva Envigado.', 'Medellín').dudosa, false);
assert.strictEqual(NR.elegir([envigado], 'Carrera 48 #32B Sur-139', 'Medellín').dudosa, true); // vecino sin nombrarlo: revisar
assert.strictEqual(NR.elegir([{ ...envigado, puntaje: 80 }], 'Carrera 48 #32B Sur-139', 'Medellín'), null);

const paradas = Array.from({ length: 9 }, (_, i) => ({ lat: i, lng: i }));
const tramos = NR.enlacesMaps(paradas, 4, 'driving');
assert.deepStrictEqual(tramos.map((t) => [t.desde, t.hasta]), [[1, 4], [5, 8], [9, 9]]);

// La cola del histórico: un registro rechazado no traba los demás y sin señal no se pierde nada.
(async () => {
  const guardado = new Map();
  const enviados = [];
  let sinSenal = false;
  const contexto = vm.createContext({
    localStorage: { getItem: (k) => guardado.get(k) ?? null, setItem: (k, v) => guardado.set(k, v) },
    crypto: require('crypto').webcrypto,
    pedir: async (metodo, url, datos) => {
      if (sinSenal) throw new Error('Failed to fetch');
      if (datos.direccion === 'rechazada') throw Object.assign(new Error('RLS'), { code: '42501' });
      enviados.push(datos.direccion);
    },
    estado: () => {},
    addEventListener: () => {},
    setInterval: () => {},
  });
  vm.runInContext(`${fs.readFileSync(`${__dirname}/historial.js`, 'utf8')}; this.Historial = Historial;`, contexto);
  const marcar = async (texto) => {
    contexto.Historial.registrar({ texto, lat: 6, lng: -75, entregada: true });
    await new Promise(setImmediate);
  };
  const cola = () => JSON.parse(guardado.get('n-ruta:cola:u1') || '[]').map((e) => e.datos.direccion);

  contexto.Historial.iniciar({ id: 'u1', rol: 'mensajero' });
  await marcar('rechazada');
  await marcar('buena');
  assert.deepStrictEqual(enviados, ['buena']);
  assert.deepStrictEqual(cola(), []);
  assert.strictEqual(JSON.parse(guardado.get('n-ruta:rechazadas:u1')).length, 1);

  sinSenal = true;
  await marcar('pendiente');
  assert.deepStrictEqual(cola(), ['pendiente']);

  // Tráfico: validación de la petición y traducción de la respuesta de TomTom (formato de su documentación).
  const { validar, urlRuta, normalizar } = await import('./supabase/functions/trafico/tomtom.ts');
  const dos = [{ lat: 6.2, lng: -75.5 }, { lat: 6.3, lng: -75.6 }];
  assert.strictEqual(validar({ puntos: dos, vehiculo: 'bicycling' }), null);
  assert.strictEqual(validar({ puntos: [dos[0]], vehiculo: 'driving' }), null);
  assert.strictEqual(validar({ puntos: [dos[0], { lat: 'x', lng: 1 }], vehiculo: 'driving' }), null);
  const url = urlRuta(validar({ puntos: dos, vehiculo: 'two-wheeler' }), 'CLAVE');
  assert.ok(url.startsWith('https://api.tomtom.com/routing/1/calculateRoute/6.200000,-75.500000:6.300000,-75.600000/json?'));
  assert.ok(url.includes('travelMode=motorcycle') && url.includes('traffic=true') && url.includes('sectionType=traffic'));
  const punto = (latitude, longitude) => ({ latitude, longitude });
  assert.deepStrictEqual(normalizar({ routes: [{
    summary: { lengthInMeters: 1147, travelTimeInSeconds: 161, trafficDelayInSeconds: 15 },
    legs: [{ points: [punto(1, 2), punto(3, 4)] }, { points: [punto(3, 4), punto(5, 6)] }],
    sections: [{ sectionType: 'TRAVEL_MODE', startPointIndex: 0, endPointIndex: 3 },
      { sectionType: 'TRAFFIC', startPointIndex: 1, endPointIndex: 2, magnitudeOfDelay: 2 }],
  }] }), { metros: 1147, segundos: 161, demora: 15, linea: [[1, 2], [3, 4], [3, 4], [5, 6]], tramos: [{ desde: 1, hasta: 2, magnitud: 2 }] });

  console.log(`Todo bien. Peor ruta frente a la óptima: +${((peor - 1) * 100).toFixed(1)}%`);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
