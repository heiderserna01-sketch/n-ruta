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

// Desempeño del independiente. Se arma con fechas locales para no depender de la zona horaria.
{
  const en = (d, h, m = 0) => new Date(2026, 11, d, h, m).toISOString();
  const ahora = new Date(2026, 11, 22, 18).getTime();
  const e = (cuando, ruta) => ({ entregada_en: cuando, ruta_clave: ruta });
  const entregas = [
    e(en(20, 9), 'A'), e(en(20, 9, 30), 'A'), e(en(20, 10), 'A'), e(en(20, 10, 30), 'A'), // ruta A, completa: 30 min entre entregas
    e(en(21, 15), 'B'), e(en(21, 16), 'B'),                                              // ruta B: 2 de 4
    e(en(22, 9), 'C'),                                                                   // ruta C de hoy, sin terminar
  ];
  const rutas = [
    { clave: 'A', creada_en: en(20, 8, 50), paradas: 4, metros: 8000 },
    { clave: 'B', creada_en: en(21, 14, 50), paradas: 4, metros: 4000 },
    { clave: 'C', creada_en: en(22, 8, 50), paradas: 5, metros: 5000 },
  ];
  const d = NR.desempeno(entregas, rutas, ahora);
  assert.strictEqual(d.total, 7);
  assert.strictEqual(d.diasActivos, 3);
  assert.strictEqual(d.racha, 3);
  assert.deepStrictEqual([d.planeadas, d.hechas, d.completas, d.rutas], [8, 6, 1, 2]); // la ruta de hoy no cuenta aún
  assert.strictEqual(d.efectividad, 0.75);
  assert.strictEqual(d.km, 8 + 2); // la completa entera y la mitad de la otra
  assert.strictEqual(d.minEntreEntregas, 37.5); // intervalos de 30, 30, 30 y 60 minutos
  assert.strictEqual(d.entregasPorHora, 4 / 2.5);
  assert.strictEqual(d.minutosPorRuta, (90 + 60) / 2);
  assert.strictEqual(d.mejorDia.valor, 4);
  assert.strictEqual(d.horaPico, 9);
  assert.strictEqual(d.listaRutas[0].clave, 'B');
  // Sin datos no se inventa nada.
  const vacio = NR.desempeno([], [], ahora);
  assert.deepStrictEqual([vacio.total, vacio.efectividad, vacio.minEntreEntregas, vacio.racha, vacio.horaPico], [0, null, null, 0, null]);
  // Una ruta de hoy ya terminada sí cuenta.
  assert.strictEqual(NR.desempeno([e(en(22, 9), 'C')], [{ clave: 'C', creada_en: en(22, 8), paradas: 1, metros: 1000 }], ahora).efectividad, 1);
  // Si hoy aún no hay entregas, la racha sigue viva desde ayer.
  assert.strictEqual(NR.desempeno([e(en(21, 9))], [], ahora).racha, 1);
  assert.strictEqual(NR.desempeno([e(en(20, 9))], [], ahora).racha, 0);
}

// Rutas sin nada marcado no bajan la efectividad; las que quedaron con pendientes sí cuentan.
{
  const en = (d, h) => new Date(2026, 11, d, h).toISOString();
  const ahora = new Date(2026, 11, 24, 18).getTime();
  const rutas = ['A', 'B', 'C'].map((clave, i) => ({ clave, creada_en: en(21 + i, 8), paradas: 2, metros: 1000 }));
  const entregas = [{ entregada_en: en(21, 9), ruta_clave: 'A' }, { entregada_en: en(21, 10), ruta_clave: 'A' }];
  assert.strictEqual(NR.desempeno(entregas, rutas, ahora).efectividad, 1);
  assert.strictEqual(NR.desempeno(entregas, rutas, ahora, [{ ruta_clave: 'C' }]).efectividad, 0.5);
}

// Municipio distinto al escrito y celular en la nota.
assert.strictEqual(NR.otroMunicipio('Itagüí', 'Medellín'), 'Itagüí');
assert.strictEqual(NR.otroMunicipio('Medellín', 'medellin'), null);
assert.strictEqual(NR.otroMunicipio('Aranjuez', 'Medellín'), null);
assert.strictEqual(NR.otroMunicipio('Itagüí', ''), null);
assert.strictEqual(NR.telefonoEn('Apto 301, llamar 300 123 45 67'), '3001234567');
assert.strictEqual(NR.telefonoEn('Apto 301, llamar 300 123 4567'), '3001234567');
assert.strictEqual(NR.telefonoEn('guía 13001234567'), null);
assert.strictEqual(NR.telefonoEn(undefined), null);

// Mensajes de ánimo: salen en momentos concretos y con cifras ciertas.
{
  const m = (evento, hechas, total) => NR.mensajeAnimo(evento, { nombre: 'Ana Pérez', hechas, total }, () => 0);
  assert.match(m('entrega', 1, 8), /Ana/);
  assert.match(m('entrega', 4, 8), /4 de 8/);
  assert.match(m('entrega', 8, 8), /8 de 8/);
  assert.strictEqual(m('entrega', 2, 8), null);
  assert.strictEqual(m('entrega', 5, 8), null);
  assert.ok(m('entrega', 3, 8));
  assert.match(m('tiempo', 3, 8), /3 de 8/);
  assert.strictEqual(m('tiempo', 8, 8), null);
  assert.strictEqual(m('tiempo', 0, 0), null);
  for (const [h, t] of [[1, 5], [3, 5], [5, 5], [2, 4], [6, 9]]) assert.doesNotMatch(m('entrega', h, t) || '', /\{|undefined/);
}

const t0 = Date.parse('2026-12-23T12:00:00Z');
const abierto = { inicio: '2026-12-23T12:00:00Z', minutos: 480, fin: null };
const horas = (h) => NR.estadoTurno(abierto, t0 + h * 3600000);
assert.deepStrictEqual([horas(1).abierto, horas(1).cumplido], [true, false]);
assert.deepStrictEqual([horas(8).abierto, horas(8).cumplido], [true, true]);
assert.strictEqual(horas(10).abierto, false); // vencido
assert.strictEqual(NR.estadoTurno({ ...abierto, fin: abierto.inicio }, t0).abierto, false);
assert.strictEqual(NR.estadoTurno(null, t0).abierto, false);

// Orden por cercanía encadenada: no se salta de una zona a otra y volver (caso 16 cerca de la 2 y la 5 lejos).
{
  const P = [[0, 0], [0, 10], [10, 0], [10, 1], [0, 11], [10, 2]]; // 0 = salida; dos grupos: arriba (1,4) y a la derecha (2,3,5)
  const m = P.map((a) => P.map((b) => Math.hypot(a[0] - b[0], a[1] - b[1])));
  const radial = [1, 2, 3, 5, 4].sort((x, y) => m[0][x] - m[0][y]); // el orden antiguo: solo por distancia a la salida
  const cerca = NR.ordenCercania(m, 'cerca', false);
  assert.deepStrictEqual([...cerca].sort(), [1, 2, 3, 4, 5]);
  assert.ok(m[0][cerca[0]] <= Math.min(...[1, 2, 3, 4, 5].map((i) => m[0][i])) + 1e-9); // empieza por la más cercana
  const costo = (o) => o.reduce((t, i, k) => t + m[k ? o[k - 1] : 0][i], 0);
  assert.ok(costo(cerca) < costo(radial) - 1, `encadenada ${costo(cerca)} vs por distancia ${costo(radial)}`);
  const grupo = (i) => (i === 1 || i === 4 ? 'a' : 'b');
  assert.strictEqual(cerca.filter((i, k) => k && grupo(i) !== grupo(cerca[k - 1])).length, 1); // cambia de zona una sola vez
  const lejos = NR.ordenCercania(m, 'lejos', false);
  assert.deepStrictEqual([...lejos].sort(), [1, 2, 3, 4, 5]);
  assert.ok(m[0][lejos[0]] >= Math.max(...[1, 2, 3, 4, 5].map((i) => m[0][i])) - 1e-9); // empieza por la más lejana
  assert.strictEqual(lejos.filter((i, k) => k && grupo(i) !== grupo(lejos[k - 1])).length, 1);
  assert.deepStrictEqual(NR.ordenCercania([[0, 1], [1, 0]], 'cerca', true), [1]);
  assert.deepStrictEqual([...NR.ordenCercania(m, 'cerca', true)].sort(), [1, 2, 3, 4, 5]);
}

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

// Dirección + nombre del sitio.
assert.deepStrictEqual(NR.separarLugar('Carrera 70 # 44-20 Éxito Laureles'), { direccion: 'Carrera 70 # 44-20', lugar: 'Éxito Laureles' });
assert.deepStrictEqual(NR.separarLugar('Éxito Laureles Carrera 70 # 44-20'), { direccion: 'Carrera 70 # 44-20', lugar: 'Éxito Laureles' });
assert.deepStrictEqual(NR.separarLugar('Calle 33 # 74-20, Unicentro'), { direccion: 'Calle 33 # 74-20', lugar: 'Unicentro' });
assert.strictEqual(NR.separarLugar('Calle 10 # 43E-31'), null);
assert.strictEqual(NR.separarLugar('Parque Lleras'), null);
assert.strictEqual(NR.nombreCoincide('Éxito Laureles', 'Laureles', 76), false);
assert.strictEqual(NR.nombreCoincide('Unicentro', 'Med Unicentro', 70), true);
assert.strictEqual(NR.nombreCoincide('Panadería Don Pan', 'Panadería', 84), false);
assert.strictEqual(NR.nombreCoincide('Droguería La Rebaja Laureles', 'Droguería La Rebaja', 85), true);

// Valle de Aburrá: de Caldas a Girardota.
assert.strictEqual(NR.esDelValle('Medellín'), true);
assert.strictEqual(NR.esDelValle('La Estrella, Antioquia'), true);
assert.strictEqual(NR.esDelValle('Girardota'), true);
assert.strictEqual(NR.esDelValle('Barbosa'), false);
assert.strictEqual(NR.esDelValle('Bogotá'), false);
assert.strictEqual(NR.dentroValle({ lat: 6.2518, lng: -75.5636 }), true); // Medellín
assert.strictEqual(NR.dentroValle({ lat: 6.0917, lng: -75.6360 }), true); // Caldas
assert.strictEqual(NR.dentroValle({ lat: 6.3770, lng: -75.4460 }), true); // Girardota
assert.strictEqual(NR.dentroValle({ lat: 6.4375, lng: -75.3310 }), false); // Barbosa
assert.strictEqual(NR.dentroValle({ lat: 6.2770, lng: -75.4410 }), false); // Guarne
assert.strictEqual(NR.dentroValle({ lat: 6.1510, lng: -75.4100 }), false); // Rionegro

// Municipio nombrado en la línea.
assert.strictEqual(NR.municipioEn('Calle 50 # 50-50, Bello'), 'Bello');
assert.strictEqual(NR.municipioEn('Cra 43A # 1-50 Medellin'), 'Medellín');
assert.strictEqual(NR.municipioEn('Calle 30 # 40-10 Itagüí'), 'Itagüí');
assert.strictEqual(NR.municipioEn('Carrera 50 # 130 Sur-20 La Estrella'), 'La Estrella');
assert.strictEqual(NR.municipioEn('Calle 10 # 43E-31'), null);
assert.strictEqual(NR.municipioEn('Hospital San Rafael Girardota'), 'Girardota');
assert.strictEqual(NR.separarLugar('Calle 30 # 40-10 Itagüí'), null);
assert.strictEqual(NR.separarLugar('Carrera 43 # 36 Sur-20 Envigado, Antioquia'), null);
assert.deepStrictEqual(NR.separarLugar('Calle 33 # 74-20 Unicentro Medellín'), { direccion: 'Calle 33 # 74-20', lugar: 'Unicentro' });
