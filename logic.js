// Lógica pura de N-ruta (sin DOM ni red), usable en el navegador y en Node.
(function (root) {
  'use strict';

  const sinTildes = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  const VIAS = {
    calle: 'Calle', cl: 'Calle', cll: 'Calle', cle: 'Calle',
    carrera: 'Carrera', cra: 'Carrera', cr: 'Carrera', kr: 'Carrera', kra: 'Carrera', k: 'Carrera',
    diagonal: 'Diagonal', dg: 'Diagonal', diag: 'Diagonal',
    transversal: 'Transversal', tv: 'Transversal', tr: 'Transversal', trans: 'Transversal',
    avenida: 'Avenida', av: 'Avenida',
  };

  // "Calle 10 # 43E-31" -> "Calle 10 con Carrera 43E". Devuelve null si no aplica.
  function cruce(direccion) {
    const m = direccion.match(
      /^\s*([a-záéíóú]+)\.?\s*(\d+\s?[a-z]?(?:\s?bis)?(?:\s(?:sur|norte|este|oeste))?)\s*(?:#|n[°º]\.?|no\.)\s*(\d+\s?[a-z]?(?:\s?bis)?(?:\s(?:sur|norte|este|oeste))?)\s*[-–\s]\s*\d+/i
    );
    if (!m) return null;
    const via = VIAS[sinTildes(m[1])];
    if (!via || via === 'Avenida') return null;
    const otra = via === 'Calle' || via === 'Diagonal' ? 'Carrera' : 'Calle';
    return `${via} ${m[2].trim()} con ${otra} ${m[3].trim()}`;
  }

  // "Cra 70 # 44-20 Éxito Laureles" -> { direccion: 'Cra 70 # 44-20', lugar: 'Éxito Laureles' }.
  // Devuelve null si la línea no mezcla una dirección con el nombre de un sitio.
  function separarLugar(linea) {
    const m = linea.match(
      /(?<![a-záéíóúñ])(?:calle|cll?|cle|carrera|cra|cr|kra?|k|diagonal|dg|diag|transversal|tv|tr|trans|avenida|av|circular|autopista)\.?\s+[a-záéíóúñ ]*?\d*\s?[a-z]?(?:\s?bis)?(?:\s(?:sur|norte|este|oeste))?\s*(?:#|n[°º]\.?|no\.?)?\s*\d+\s?[a-z]?(?:\s?bis)?(?:\s(?:sur|norte|este|oeste))?\s*[-–]\s*\d+[a-z]?(?![a-záéíóúñ\d])/i
    );
    if (!m) return null;
    let lugar = (linea.slice(0, m.index) + ' ' + linea.slice(m.index + m[0].length)).replace(/[,;()\-–·]+/g, ' ');
    // El nombre de un municipio indica dónde buscar, no es el nombre del sitio.
    const plano = sinTildes(lugar);
    if (plano.length === lugar.length) {
      for (const nombre of [...Object.keys(NOMBRES_MUNICIPIOS), 'antioquia']) {
        for (const m2 of plano.matchAll(new RegExp('(?<![a-z])' + nombre + '(?![a-z])', 'g'))) {
          lugar = lugar.slice(0, m2.index) + ' '.repeat(nombre.length) + lugar.slice(m2.index + nombre.length);
        }
      }
    }
    lugar = lugar.replace(/\s+/g, ' ').trim();
    return lugar.length >= 3 ? { direccion: m[0].trim(), lugar } : null;
  }

  // Municipio donde quedó el punto, si es otro distinto al escrito; null si es el mismo o no se sabe.
  function otroMunicipio(hallado, ciudad) {
    const a = municipioEn(hallado || '');
    const b = municipioEn(ciudad || '');
    return a && b && a !== b ? a : null;
  }

  // Primer celular colombiano escrito en la nota ("llamar 300 123 4567"); null si no hay.
  function telefonoEn(nota) {
    const m = (nota || '').match(/(?<!\d)3(?:[ .-]?\d){9}(?!\d)/);
    return m ? m[0].replace(/\D/g, '') : null;
  }

  // ¿El sitio hallado es el que se nombró? La mayoría de las palabras del nombre deben aparecer en lo hallado
  // (así "Éxito Laureles" no se confunde con el barrio "Laureles"); un puntaje muy alto también basta.
  function nombreCoincide(nombre, hallado, puntaje) {
    const palabras = (t) => sinTildes(t).split(/[^a-z0-9]+/).filter((p) => p.length >= 3 && !['del', 'las', 'los', 'por', 'con'].includes(p));
    const pedidas = palabras(nombre);
    const halladas = palabras(hallado);
    if (!pedidas.length) return false;
    const aciertos = pedidas.filter((p) => halladas.includes(p)).length;
    return aciertos * 2 > pedidas.length || puntaje >= 95;
  }

  // ---------- Valle de Aburrá (de Caldas a Girardota; no incluye Barbosa ni el oriente) ----------
  const MUNICIPIOS_VALLE = ['medellin', 'bello', 'itagui', 'envigado', 'sabaneta', 'la estrella', 'caldas', 'copacabana', 'girardota'];
  // Rectángulo para limitar la búsqueda: oeste, sur, este, norte.
  const VALLE = { oeste: -75.74, sur: 6.05, este: -75.38, norte: 6.44 };
  const esDelValle = (ciudad) => {
    const t = sinTildes(ciudad || '');
    return MUNICIPIOS_VALLE.some((m) => new RegExp('(?<![a-z])' + m + '(?![a-z])').test(t));
  };
  // Municipio nombrado dentro de la línea ("Calle 10 # 43-31, Bello"); null si no hay. Gana el último que aparezca.
  const NOMBRES_MUNICIPIOS = {
    medellin: 'Medellín', bello: 'Bello', itagui: 'Itagüí', envigado: 'Envigado', sabaneta: 'Sabaneta',
    'la estrella': 'La Estrella', caldas: 'Caldas', copacabana: 'Copacabana', girardota: 'Girardota', barbosa: 'Barbosa',
  };
  function municipioEn(linea) {
    const t = sinTildes(linea);
    let mejor = null;
    for (const [clave, nombre] of Object.entries(NOMBRES_MUNICIPIOS)) {
      for (const m of t.matchAll(new RegExp('(?<![a-z])' + clave + '(?![a-z])', 'g'))) {
        if (!mejor || m.index > mejor.pos) mejor = { pos: m.index, nombre };
      }
    }
    return mejor && mejor.nombre;
  }

  // Al norte de Bello el valle se ensancha hacia Girardota; más al sur el borde oriental está cerca de -75.47.
  const dentroValle = (p) => p.lat >= VALLE.sur && p.lat <= VALLE.norte && p.lng >= VALLE.oeste && p.lng <= (p.lat >= 6.33 ? VALLE.este : -75.47);

  // Números de la nomenclatura: "Cra 70B # 44-08" -> ['70b', '44', '8']
  function numeros(direccion) {
    return (sinTildes(direccion).match(/\d+(?:[a-z](?![a-z]))?/g) || []).map((x) => x.replace(/^0+(?=\d)/, ''));
  }

  // true si el resultado del buscador conserva los mismos números, letras y "Sur/Norte" que se pidieron.
  function coincide(pedida, hallada) {
    const via = pedida.match(/^[^\d]*\d+\s?[a-z]?.*?(?:#|n[°º]|no\.)\s*\d+\s?[a-z]?(?:\s?bis)?(?:\s*(?:sur|norte|este|oeste))?\s*[-–\s]\s*\d+/i);
    if (!via) return true;
    const limpiar = (t) => numeros(t.replace(/(\d)\s([a-z])(?![a-z])/gi, '$1$2'));
    const rumbos = (t) => (sinTildes(t).match(/(?<![a-z])(sur|norte|este|oeste)(?![a-z])/g) || []).join();
    const primera = hallada.split(',')[0];
    const b = limpiar(primera);
    return rumbos(via[0]) === rumbos(primera) && limpiar(via[0]).every((x, i) => x === b[i]);
  }

  // Entre los resultados con la placa exacta: primero el municipio que nombra la línea, luego la ciudad escrita.
  // Si no es ninguno de los dos (un municipio vecino) queda marcado para revisar.
  function elegir(candidatos, direccion, ciudad) {
    const exactas = candidatos.filter((r) =>
      ['PointAddress', 'StreetAddress', 'Subaddress', 'POI'].includes(r.tipo) && r.puntaje >= 90 && coincide(direccion, r.hallado));
    const linea = sinTildes(direccion);
    const nombrada = exactas.find((r) => r.municipio && new RegExp('(?<![a-z])' + sinTildes(r.municipio) + '(?![a-z])').test(linea));
    const local = exactas.find((r) => sinTildes(r.hallado).includes(sinTildes(ciudad)));
    const r = nombrada || local || exactas[0];
    return r ? { ...r, dudosa: !(nombrada || local) } : null;
  }

  // Coordenadas escritas directamente o dentro de un enlace de Google Maps / Waze.
  function coordenadas(texto) {
    const n = '(-?\\d{1,3}\\.\\d{3,})';
    const patrones = [
      new RegExp(`!3d${n}!4d${n}`),
      new RegExp(`[?&](?:q|ll|query|destination)=${n}(?:,|%2C)\\s*${n}`, 'i'),
      new RegExp(`@${n},${n}`),
      new RegExp(`^\\s*${n}\\s*[,;]\\s*${n}\\s*$`),
    ];
    for (const p of patrones) {
      const m = texto.match(p);
      if (!m) continue;
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
    }
    return null;
  }

  function separarDirecciones(texto) {
    return texto
      .split(/\r?\n/)
      .map((l) => l.replace(/^\s*(?:\d{1,3}[.)]\s+|[-*•]\s+)/, '').trim())
      .filter(Boolean);
  }

  // Distancia en línea recta, en metros.
  function haversine(a, b) {
    const r = Math.PI / 180;
    const h =
      Math.sin(((b.lat - a.lat) * r) / 2) ** 2 +
      Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(h));
  }

  function costoRuta(m, orden, regresar) {
    let total = 0;
    let previo = 0;
    for (const i of orden) {
      total += m[previo][i];
      previo = i;
    }
    return regresar && orden.length ? total + m[previo][0] : total;
  }

  // m: matriz de costos donde el índice 0 es el punto de partida.
  // Devuelve los índices 1..n en el orden de visita.
  function optimizar(m, regresar) {
    const pendientes = new Set();
    for (let i = 1; i < m.length; i++) pendientes.add(i);

    // Vecino más cercano
    let orden = [];
    let actual = 0;
    while (pendientes.size) {
      let mejor = null;
      for (const i of pendientes) if (mejor === null || m[actual][i] < m[actual][mejor]) mejor = i;
      orden.push(mejor);
      pendientes.delete(mejor);
      actual = mejor;
    }
    return optimizarMas(m, mejorar(m, orden, regresar), regresar);
  }

  function mejorar(m, inicial, regresar) {
    // Invertir tramos (2-opt) y mover bloques de 1 a 3 paradas
    let orden = inicial;
    let costo = costoRuta(m, orden, regresar);
    const probar = (nuevo) => {
      const c = costoRuta(m, nuevo, regresar);
      if (c >= costo - 1e-6) return false;
      orden = nuevo;
      costo = c;
      return true;
    };
    let mejoro = true;
    while (mejoro) {
      mejoro = false;
      for (let i = 0; i < orden.length - 1; i++) {
        for (let j = i + 1; j < orden.length; j++) {
          const nuevo = orden.slice();
          nuevo.splice(i, j - i + 1, ...orden.slice(i, j + 1).reverse());
          if (probar(nuevo)) mejoro = true;
        }
      }
      for (let largo = 1; largo <= 3; largo++) {
        for (let i = 0; i + largo <= orden.length; i++) {
          for (let j = 0; j <= orden.length - largo; j++) {
            if (i === j) continue;
            const nuevo = orden.slice();
            const bloque = nuevo.splice(i, largo);
            nuevo.splice(j, 0, ...bloque);
            if (probar(nuevo)) mejoro = true;
          }
        }
      }
    }
    return orden;
  }

  // Intercambia dos tramos varias veces para escapar de soluciones "casi buenas".
  function optimizarMas(m, base, regresar) {
    let mejor = base;
    let semilla = 1;
    const azar = (max) => (semilla = (semilla * 16807) % 2147483647) % max;
    const n = base.length;
    const vueltas = n < 4 ? 0 : Math.max(8, Math.round(800 / n));
    for (let v = 0; v < vueltas; v++) {
      const [a, b, c] = [1 + azar(n - 1), 1 + azar(n - 1), 1 + azar(n - 1)].sort((x, y) => x - y);
      const movido = [...mejor.slice(0, a), ...mejor.slice(b, c), ...mejor.slice(a, b), ...mejor.slice(c)];
      const candidato = mejorar(m, movido, regresar);
      if (costoRuta(m, candidato, regresar) < costoRuta(m, mejor, regresar) - 1e-6) mejor = candidato;
    }
    return mejor;
  }

  // Orden por cercanía encadenada: se empieza por la parada más cercana (o la más lejana) a la salida y se sigue
  // siempre por las que quedan cerca de la anterior, sin ir y volver entre zonas. El resto se ordena por el
  // recorrido más corto. Con 'lejos' se arranca en el extremo y se vuelve barriendo hacia la salida.
  // m: matriz de costos, índice 0 = salida. Devuelve los índices 1..n.
  function ordenCercania(m, modo, regresar) {
    const n = m.length - 1;
    if (n < 2) return Array.from({ length: n }, (_, i) => i + 1);
    let primera = 1;
    for (let i = 2; i <= n; i++) if (modo === 'lejos' ? m[0][i] > m[0][primera] : m[0][i] < m[0][primera]) primera = i;
    const idx = [primera];
    for (let i = 1; i <= n; i++) if (i !== primera) idx.push(i);
    // Matriz desde la primera parada; la última columna es la salida, a la que 'lejos' tiende a volver.
    const vuelve = regresar || modo === 'lejos';
    const puntos = [...idx, 0];
    const base = puntos.map((a) => puntos.map((b) => m[a][b]));
    const orden = optimizar(vuelve ? regresoA(base) : base.slice(0, -1).map((fila) => fila.slice(0, -1)), vuelve);
    return [primera, ...orden.map((k) => idx[k])];
  }

  // El último punto de la matriz es donde hay que terminar: pasa a ser el costo de "regresar".
  function regresoA(m) {
    const n = m.length - 1;
    return m.slice(0, n).map((fila) => [fila[n], ...fila.slice(1, n)]);
  }

  // Un turno vence solo 2 horas después de cumplido (la base usa la misma regla).
  function estadoTurno(turno, ahora) {
    const cerrado = { abierto: false, cumplido: false };
    if (!turno || turno.fin) return cerrado;
    const inicio = Date.parse(turno.inicio);
    const cumple = inicio + turno.minutos * 60000;
    if (ahora >= cumple + 2 * 3600000) return cerrado;
    return { abierto: true, cumplido: ahora >= cumple, inicio, cumple };
  }

  // Enlaces de Google Maps partidos en tramos, porque Maps limita las paradas por enlace.
  function enlacesMaps(paradas, porTramo, modo) {
    const p = (x) => `${x.lat.toFixed(6)},${x.lng.toFixed(6)}`;
    const enlaces = [];
    for (let i = 0; i < paradas.length; i += porTramo) {
      const tramo = paradas.slice(i, i + porTramo);
      const q = new URLSearchParams({ api: '1', travelmode: modo, destination: p(tramo[tramo.length - 1]) });
      if (i > 0) q.set('origin', p(paradas[i - 1]));
      if (tramo.length > 1) q.set('waypoints', tramo.slice(0, -1).map(p).join('|'));
      enlaces.push({ desde: i + 1, hasta: i + tramo.length, url: `https://www.google.com/maps/dir/?${q}` });
    }
    return enlaces;
  }

  // ---------- Guiado paso a paso ----------
  const GIROS = {
    left: ['Gira a la izquierda', -90], right: ['Gira a la derecha', 90],
    'slight left': ['Gira levemente a la izquierda', -45], 'slight right': ['Gira levemente a la derecha', 45],
    'sharp left': ['Gira cerrado a la izquierda', -135], 'sharp right': ['Gira cerrado a la derecha', 135],
    straight: ['Sigue derecho', 0], uturn: ['Haz un retorno', 180],
  };

  // Convierte una maniobra de OSRM en texto y en el ángulo de la flecha.
  function instruccion({ maneuver: m, name }) {
    const calle = name ? ` por ${name}` : '';
    const [giro, angulo] = GIROS[m.modifier] || GIROS.straight;
    if (m.type === 'depart') return { texto: `Arranca${calle}`, angulo: 0 };
    if (m.type === 'arrive') return { texto: 'Llegas a la entrega', angulo: 0 };
    if (['roundabout', 'rotary'].includes(m.type)) {
      return { texto: `En la glorieta toma la salida ${m.exit || 1}${calle}`, angulo };
    }
    if (['continue', 'new name'].includes(m.type) && (!m.modifier || m.modifier === 'straight')) {
      return { texto: `Sigue derecho${calle}`, angulo: 0 };
    }
    return { texto: `${giro}${calle}`, angulo };
  }

  // Cuántos metros se han recorrido sobre la línea y a cuántos metros se está de ella.
  // "desde" evita saltar hacia atrás cuando la ruta pasa dos veces por la misma calle.
  function progreso(linea, punto, desde = 0) {
    const k = Math.cos((punto.lat * Math.PI) / 180) * 111320;
    const xy = (p) => [(p.lng - punto.lng) * k, (p.lat - punto.lat) * 110540];
    let acumulado = 0;
    let mejor = null;
    let adelante = null;
    for (let i = 1; i < linea.length; i++) {
      const [ax, ay] = xy(linea[i - 1]);
      const [bx, by] = xy(linea[i]);
      const largo = haversine(linea[i - 1], linea[i]);
      const d2 = (bx - ax) ** 2 + (by - ay) ** 2;
      const t = d2 ? Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / d2)) : 0;
      const actual = { desvio: Math.hypot(ax + t * (bx - ax), ay + t * (by - ay)), recorrido: acumulado + t * largo };
      if (!mejor || actual.desvio < mejor.desvio) mejor = actual;
      if (actual.recorrido >= desde - 50 && (!adelante || actual.desvio < adelante.desvio)) adelante = actual;
      acumulado += largo;
    }
    const elegido = adelante && adelante.desvio < 40 ? adelante : mejor;
    return elegido || { desvio: linea.length ? haversine(linea[0], punto) : 0, recorrido: 0 };
  }

  // Mensaje si la contraseña es débil: números seguidos como 12345 o 98765 (la misma regla está en la función cuentas).
  function errorClave(clave) {
    if (typeof clave !== 'string' || clave.length < 8) return 'La contraseña debe tener mínimo 8 caracteres.';
    let corrida = 1;
    let sentido = 0;
    for (let i = 1; i < clave.length; i++) {
      const paso = /\d/.test(clave[i]) && /\d/.test(clave[i - 1]) ? clave.charCodeAt(i) - clave.charCodeAt(i - 1) : 0;
      corrida = Math.abs(paso) === 1 && (paso === sentido || corrida === 1) ? corrida + 1 : 1;
      sentido = Math.abs(paso) === 1 ? paso : 0;
      if (corrida >= 5) return 'La contraseña no puede tener números consecutivos como 12345 o 98765.';
    }
    return '';
  }

  const horaBogota = (t) => Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'America/Bogota' }).format(new Date(t)));
  const diaDe = (t) => { const f = new Date(t); return f.getFullYear() * 10000 + (f.getMonth() + 1) * 100 + f.getDate(); };
  const HUECO = 90 * 60000; // más de 90 minutos sin entregar = otra salida a trabajar

  // Indicadores del independiente. entregas: [{ entregada_en, ruta_clave }]; rutas: [{ clave, creada_en, paradas, metros }].
  function desempeno(entregas, rutas, ahora = Date.now(), pendientes = []) {
    const conPendientes = new Set(pendientes.map((p) => p.ruta_clave).filter(Boolean));
    const tiempos = entregas.map((e) => Date.parse(e.entregada_en)).sort((a, b) => a - b);

    // Salidas: entregas seguidas sin pausas largas. El ritmo se mide solo entre entregas de una misma salida.
    const salidas = [];
    for (const t of tiempos) {
      const ultima = salidas[salidas.length - 1];
      if (ultima && t - ultima.fin <= HUECO) { ultima.fin = t; ultima.n++; } else salidas.push({ inicio: t, fin: t, n: 1 });
    }
    const intervalos = salidas.reduce((s, x) => s + x.n - 1, 0);
    const ms = salidas.reduce((s, x) => s + x.fin - x.inicio, 0);

    const porDia = new Map();
    const porHora = Array(24).fill(0);
    for (const t of tiempos) {
      porDia.set(diaDe(t), (porDia.get(diaDe(t)) || 0) + 1);
      porHora[horaBogota(t)]++;
    }
    let mejorDia = null;
    for (const [dia, valor] of porDia) if (!mejorDia || valor > mejorDia.valor) mejorDia = { dia, valor };
    const horaPico = tiempos.length ? porHora.indexOf(Math.max(...porHora)) : null;

    // Días seguidos con entregas, contando desde hoy (o desde ayer si hoy aún no entrega).
    let racha = 0;
    const dia = new Date(ahora);
    if (!porDia.has(diaDe(dia))) dia.setDate(dia.getDate() - 1);
    while (porDia.has(diaDe(dia))) { racha++; dia.setDate(dia.getDate() - 1); }

    // Efectividad: paradas cumplidas / paradas planeadas. La ruta de hoy sin terminar aún no cuenta.
    const hoy = diaDe(ahora);
    const hechasPor = new Map();
    for (const e of entregas) if (e.ruta_clave) hechasPor.set(e.ruta_clave, (hechasPor.get(e.ruta_clave) || []).concat(Date.parse(e.entregada_en)));
    let planeadas = 0;
    let hechas = 0;
    let completas = 0;
    let metros = 0;
    const rutasContadas = [];
    for (const r of rutas) {
      const lista = hechasPor.get(r.clave) || [];
      const cumplidas = Math.min(lista.length, r.paradas);
      const completa = cumplidas >= r.paradas;
      if (!lista.length && !conPendientes.has(r.clave)) continue;
      if (!completa && diaDe(Date.parse(r.creada_en)) >= hoy) continue;
      planeadas += r.paradas;
      hechas += cumplidas;
      completas += completa ? 1 : 0;
      metros += (r.metros || 0) * (cumplidas / r.paradas);
      rutasContadas.push({
        clave: r.clave, creada_en: r.creada_en, paradas: r.paradas, hechas: cumplidas,
        minutos: lista.length > 1 ? Math.round((Math.max(...lista) - Math.min(...lista)) / 60000) : null,
      });
    }
    const conTiempo = rutasContadas.filter((r) => r.minutos !== null);

    return {
      total: tiempos.length,
      diasActivos: porDia.size,
      porDia, porHora, mejorDia, horaPico, racha,
      minEntreEntregas: intervalos ? ms / intervalos / 60000 : null,
      entregasPorHora: ms ? intervalos / (ms / 3600000) : null,
      planeadas, hechas, rutas: rutasContadas.length, completas,
      efectividad: planeadas ? hechas / planeadas : null,
      km: metros / 1000,
      minutosPorRuta: conTiempo.length ? conTiempo.reduce((s, r) => s + r.minutos, 0) / conTiempo.length : null,
      listaRutas: rutasContadas.sort((a, b) => Date.parse(b.creada_en) - Date.parse(a.creada_en)),
    };
  }

  // Mensajes de ánimo para quien está en la calle. Solo dicen cosas ciertas: usan sus propias cifras.
  const ANIMO = {
    inicio: ['¡Buen arranque, {nombre}! Ya llevas la primera entrega.', 'Primera entrega lista, {nombre}. Así se empieza el día.'],
    mitad: ['Ya vas por la mitad ({hechas} de {total}), {nombre}. Sigue con ese ritmo.', '{hechas} de {total} entregadas. Lo estás haciendo muy bien, {nombre}.'],
    racha: ['{hechas} entregas hechas, {nombre}. Buen ritmo, no lo sueltes.', 'Llevas {hechas} entregas en esta ruta. ¡Sigue así!', '{hechas} entregas y contando. Tu esfuerzo se nota, {nombre}.'],
    fin: ['¡Ruta completa! {total} de {total} entregadas, {nombre}. Buen trabajo.', 'Terminaste las {total} entregas, {nombre}. Te lo ganaste: descansa un momento.'],
    tiempo: [
      'Vas {hechas} de {total}, {nombre}. Un paso a la vez, lo estás haciendo bien.',
      'Te faltan {faltan}. Tómate un sorbo de agua y sigue, vas bien.',
      'Gracias por tu esfuerzo, {nombre}. Recuerda respetar las normas de tránsito: llegar bien es lo primero.',
      'Cada entrega cuenta, y tú ya llevas {hechas}. ¡Ánimo!',
    ],
  };

  // evento: 'entrega' (acaba de marcar una) o 'tiempo' (aviso periódico). Devuelve null si no toca decir nada.
  function mensajeAnimo(evento, { nombre = '', hechas = 0, total = 0 } = {}, azar = Math.random) {
    let tipo = null;
    if (evento === 'tiempo') tipo = total > hechas ? 'tiempo' : null;
    else if (total && hechas >= total) tipo = 'fin';
    else if (hechas === 1) tipo = 'inicio';
    else if (total >= 4 && hechas === Math.ceil(total / 2)) tipo = 'mitad';
    else if (hechas > 0 && hechas % 3 === 0) tipo = 'racha';
    if (!tipo) return null;
    const opciones = ANIMO[tipo];
    const valores = { nombre: nombre.split(' ')[0], hechas, total, faltan: Math.max(0, total - hechas) };
    return opciones[Math.min(opciones.length - 1, Math.floor(azar() * opciones.length))]
      .replace(/\{(\w+)\}/g, (_, k) => valores[k]);
  }

  const api = { otroMunicipio, telefonoEn, ordenCercania, horaBogota, desempeno, mensajeAnimo, errorClave, estadoTurno, regresoA, instruccion,progreso, coincide, elegir, sinTildes, cruce, municipioEn, esDelValle, dentroValle, VALLE, separarLugar, nombreCoincide, coordenadas, separarDirecciones, haversine, costoRuta, optimizar, enlacesMaps };
  if (typeof module !== 'undefined') module.exports = api;
  else root.NR = api;
})(this);
