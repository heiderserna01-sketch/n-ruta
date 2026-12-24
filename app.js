'use strict';

const GEOCODER = NR_CONFIG.geocodificador;
const OSRM = NR_CONFIG.enrutador;
const MAXIMO = 20; // más paradas vuelven lenta la búsqueda y el cálculo de la ruta
const MI_UBICACION = 'Mi ubicación';
let CLAVE = null;
let ROL = ''; // rol de quien inició sesión
const $ = (id) => document.getElementById(id);
const CAMPOS = ['ciudad', 'vehiculo', 'partida', 'direcciones', 'criterio'];

// ruta = { inicio, paradas, regresar, metros, segundos, geometria, aproximada, fallidas, clave }
let ruta = null;
let lineaRuta = null;

const mapa = window.L ? L.map('mapa', { attributionControl: false }).setView([4.6, -74.1], 6) : null;
let capa = null;
if (mapa) {
  L.control.attribution({ position: matchMedia('(max-width: 800px)').matches ? 'topright' : 'bottomright' }).addTo(mapa);
  L.tileLayer(NR_CONFIG.teselas, {
    maxZoom: 19,
    attribution: '© OpenStreetMap · Rutas: OSRM',
  }).addTo(mapa);
  capa = L.layerGroup().addTo(mapa);
}

function estado(texto, esError) {
  $('estado').textContent = texto;
  $('estado').className = esError ? 'error' : '';
}

function guardar() {
  const datos = { ruta, regresar: $('regresar').checked };
  for (const c of CAMPOS) datos[c] = $(c).value;
  if (!CLAVE) return;
  try {
    localStorage.setItem(CLAVE, JSON.stringify(datos));
  } catch {
    /* sin almacenamiento: la app sigue funcionando */
  }
}

async function pedirJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const datos = await r.json();
  if (datos.error) throw new Error(datos.error.message);
  return datos;
}

// Ciudad con la que se busca la línea: la que ella misma nombra ("…, Bello") o, si no, la del formulario.
let ciudadLinea = null;
const ciudadDe = () => ciudadLinea || $('ciudad').value.trim();

async function buscarTodas(consulta, extra) {
  // Si la ciudad es del Valle de Aburrá, nada fuera del valle (Barbosa, Guarne, Rionegro…).
  const soloValle = !ciudadDe() || NR.esDelValle(ciudadDe()); // sin ciudad: todo el Valle de Aburrá
  const pedidas = Number({ maxLocations: '1', ...extra }.maxLocations);
  const q = new URLSearchParams({
    SingleLine: consulta, f: 'json', maxLocations: String(soloValle ? Math.max(5, pedidas) : pedidas),
    countryCode: 'COL', outFields: 'Addr_type,City', ...extra,
  });
  // Sin ciudad, las coincidencias más cercanas al centro de Medellín van primero.
  if (soloValle && !extra?.location) q.set('location', '-75.5636,6.2518');
  if (soloValle && !extra?.searchExtent) q.set('searchExtent', `${NR.VALLE.oeste},${NR.VALLE.sur},${NR.VALLE.este},${NR.VALLE.norte}`);
  const todos = ((await pedirJson(`${GEOCODER}?${q}`)).candidates || []).map((c) => ({
    lat: c.location.y, lng: c.location.x, hallado: c.address,
    tipo: c.attributes.Addr_type, puntaje: c.score, municipio: c.attributes.City,
  }));
  return (soloValle ? todos.filter(NR.dentroValle) : todos).slice(0, pedidas);
}
const buscar = async (consulta) => (await buscarTodas(consulta))[0] || null;

// Unos 28 km alrededor de la ciudad: en un área metropolitana se reparte en varios municipios.
const zonas = new Map();
async function zonaDe(ciudad) {
  if (!ciudad) {
    const v = NR.VALLE;
    return { location: '-75.5636,6.2518', searchExtent: `${v.oeste},${v.sur},${v.este},${v.norte}`, maxLocations: '6' };
  }
  if (!zonas.has(ciudad)) {
    const centro = await buscar(ciudad);
    if (!centro) return null;
    const { lat, lng } = centro;
    let extent = [lng - 0.25, lat - 0.25, lng + 0.25, lat + 0.25];
    if (NR.esDelValle(ciudad)) {
      const v = NR.VALLE; // sin pasar de los límites del valle
      extent = [Math.max(extent[0], v.oeste), Math.max(extent[1], v.sur), Math.min(extent[2], v.este), Math.min(extent[3], v.norte)];
    }
    zonas.set(ciudad, {
      location: `${lng},${lat}`, searchExtent: extent.join(','), maxLocations: '6',
    });
  }
  return zonas.get(ciudad);
}

// Busca por nombre de sitio (centro comercial, clínica, tienda, parque…) dentro de la zona de la ciudad.
const TIPOS_LUGAR = ['POI', 'PointAddress', 'StreetAddress', 'Subaddress'];
async function buscarLugar(nombre, ciudad) {
  const zona = await zonaDe(ciudad);
  if (!zona) return null;
  const [oeste, sur, este, norte] = zona.searchExtent.split(',').map(Number);
  const dentro = (r) => r.lng >= oeste && r.lng <= este && r.lat >= sur && r.lat <= norte;
  const todos = [...await buscarTodas(ciudad ? `${nombre}, ${ciudad}` : nombre, zona), ...await buscarTodas(nombre, zona)];
  const r = todos.filter((c) => TIPOS_LUGAR.includes(c.tipo) && c.puntaje >= 70 && dentro(c) && NR.nombreCoincide(nombre, c.hallado, c.puntaje)).sort((a, b) => b.puntaje - a.puntaje)[0];
  return r ? { ...r, dudosa: r.puntaje < 90 } : null;
}

// Dirección + nombre del sitio ("Cra 70 # 44-20 Éxito Laureles"): hay muchos sitios con la misma dirección,
// así que se busca el nombre cerca de la dirección y se queda el sitio que coincide.
async function ubicarConLugar({ direccion, lugar }) {
  const base = await ubicar(direccion);
  if (!base) {
    const solo = await buscarLugar(lugar, ciudadDe()).catch(() => null);
    return solo ? { ...solo, dudosa: true } : null;
  }
  const radio = base.dudosa ? 1200 : 700;
  const g = 0.012;
  const extra = { location: `${base.lng},${base.lat}`, searchExtent: `${base.lng - g},${base.lat - g},${base.lng + g},${base.lat + g}`, maxLocations: '8' };
  const cerca = (await buscarTodas(lugar, extra).catch(() => []))
    .filter((c) => TIPOS_LUGAR.includes(c.tipo) && c.puntaje >= 60 && NR.haversine(base, c) <= radio && NR.nombreCoincide(lugar, c.hallado, c.puntaje))
    .sort((a, b) => b.puntaje - a.puntaje)[0];
  if (!cerca) {
    // Solo se halló la calle y la línea nombra el barrio: se busca esa calle dentro del barrio.
    const enBarrio = base.tipo === 'StreetName' ? await calleEnBarrio(direccion, lugar, base).catch(() => null) : null;
    if (enBarrio) return enBarrio;
    // La dirección quedó aproximada: si el nombre aparece en la ciudad, es mejor pista que una esquina.
    const solo = base.dudosa ? await buscarLugar(lugar, ciudadDe()).catch(() => null) : null;
    const ciudad = NR.sinTildes(ciudadDe());
    const fueraDeCiudad = ciudad && !NR.sinTildes(base.hallado).includes(ciudad);
    return solo && (fueraDeCiudad || NR.haversine(base, solo) <= 3000) ? { ...solo, dudosa: true } : base;
  }
  return { ...cerca, hallado: `${cerca.hallado} · ${direccion}`, dudosa: false };
}

// La misma calle pasa por media ciudad: se toma el tramo más cercano al barrio nombrado.
async function calleEnBarrio(direccion, lugar, base) {
  const ciudad = ciudadDe();
  const barrio = (await buscarTodas(ciudad ? `${lugar}, ${ciudad}` : lugar, { maxLocations: '4' }))
    .find((c) => c.tipo === 'Locality' && NR.nombreCoincide(lugar, c.hallado, c.puntaje));
  if (!barrio || NR.haversine(base, barrio) <= 1200) return null;
  const g = 0.012;
  const extra = { location: `${barrio.lng},${barrio.lat}`, searchExtent: `${barrio.lng - g},${barrio.lat - g},${barrio.lng + g},${barrio.lat + g}`, maxLocations: '8' };
  const calle = (await buscarTodas(direccion, extra))
    .filter((c) => ['StreetName', 'StreetInt', 'StreetAddress', 'PointAddress'].includes(c.tipo) && NR.haversine(barrio, c) <= 1500)
    .sort((a, b) => NR.haversine(barrio, a) - NR.haversine(barrio, b))[0];
  return calle ? { ...calle, dudosa: true } : null;
}

async function ubicar(direccion) {
  const previa = ciudadLinea;
  ciudadLinea = NR.municipioEn(direccion) || previa;
  try {
    return await ubicarEn(direccion);
  } finally {
    ciudadLinea = previa;
  }
}

async function ubicarEn(direccion) {
  const mixta = NR.separarLugar(direccion);
  if (mixta) return ubicarConLugar(mixta);
  const directas = NR.coordenadas(direccion);
  if (directas) return { ...directas, hallado: 'Coordenadas', dudosa: false };

  const ciudad = ciudadDe();
  const conCiudad = (d) => (ciudad ? `${d}, ${ciudad}` : d);
  const enCiudad = (r) => !ciudad || NR.sinTildes(r.hallado).includes(NR.sinTildes(ciudad));

  // Sin números es el nombre de un sitio: se busca primero como lugar.
  if (!/\d/.test(direccion)) {
    const lugar = await buscarLugar(direccion, ciudad).catch(() => null);
    if (lugar) return lugar;
  }

  const directa = await buscar(conCiudad(direccion));
  const enDirecta = NR.elegir(directa ? [directa] : [], direccion, ciudad);
  if (enDirecta && !enDirecta.dudosa) return enDirecta;

  const zona = await zonaDe(ciudad);
  const vecina = zona && NR.elegir(await buscarTodas(direccion, zona), direccion, ciudad);
  const exacta = vecina || enDirecta;
  // La placa exacta en otro municipio ("Carrera 52 # 73-50" en Itagüí) no le gana a la esquina en la ciudad escrita.
  if (exacta && (!exacta.dudosa || enCiudad(exacta))) return exacta;

  const interseccion = NR.cruce(direccion);
  if (interseccion) {
    const r = await buscar(conCiudad(interseccion)).catch(() => null);
    if (r && r.tipo === 'StreetInt' && enCiudad(r) && /\d/.test(r.hallado.split(',')[0])) return { ...r, dudosa: true };
  }
  if (exacta) return exacta;
  // Un resultado que solo señala la ciudad o el barrio no sirve para repartir.
  const util = directa && !['Locality', 'Postal', 'PostalExt'].includes(directa.tipo) && enCiudad(directa);
  if (util) return { ...directa, dudosa: true };
  // Con números pero sin dirección exacta, puede ser un sitio con número en el nombre ("Éxito 80").
  const lugar = await buscarLugar(direccion, ciudad).catch(() => null);
  if (lugar) return { ...lugar, dudosa: true };
  return null;
}

// fin: punto donde hay que terminar cuando no es el mismo de partida.
async function matrizYOrden(salida, regresar, fin, modo) {
  const puntos = fin ? [...salida, fin] : salida;
  const coords = puntos.map((p) => `${p.lng},${p.lat}`).join(';');
  let matriz;
  let aproximada = false;
  try {
    const d = await pedirJson(`${OSRM}/table/v1/driving/${coords}?annotations=duration`);
    matriz = d.durations.map((fila) => fila.map((v) => (v === null ? 1e9 : v)));
  } catch {
    matriz = puntos.map((a) => puntos.map((b) => NR.haversine(a, b)));
    aproximada = true;
  }
  if (fin) matriz = NR.regresoA(matriz);
  return { orden: modo ? NR.ordenCercania(matriz, modo, regresar) : NR.optimizar(matriz, regresar), aproximada };
}

// Una parada sigue "por entregar" mientras no se entregue ni se deje como pendiente.
const sinResolver = (p) => !p.entregada && !p.pendiente;

// Desde dónde sigue la ruta: la dirección de la última entrega hecha; si no hay ninguna, la salida.
function origenActual() {
  const hechas = ruta.paradas.filter((p) => p.entregada).sort((a, b) => (a.entregadaEn || 0) - (b.entregadaEn || 0));
  return hechas[hechas.length - 1] || ruta.inicio;
}

// Trazado real por las calles; si el servicio falla, líneas rectas sin tiempos.
async function trazar() {
  // Se traza desde la última entrega hecha (o la salida, si aún no hay) y solo con lo pendiente.
  const pendientes = ruta.paradas.filter(sinResolver);
  const puntos = [origenActual(), ...pendientes];
  if (ruta.regresar) puntos.push(ruta.inicio);
  ruta.geometria = puntos.map((p) => [p.lat, p.lng]);
  ruta.segundos = null;
  ruta.metros = puntos.slice(1).reduce((t, p, i) => t + NR.haversine(puntos[i], p), 0);
  if (puntos.length < 2) return;
  try {
    const coords = puntos.map((p) => `${p.lng},${p.lat}`).join(';');
    const d = await pedirJson(`${OSRM}/route/v1/driving/${coords}?overview=full&geometries=geojson`);
    const r = d.routes[0];
    ruta.geometria = r.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
    ruta.segundos = r.duration;
    ruta.metros = r.distance;
  } catch {
    ruta.aproximada = true;
  }
}

async function crearRuta() {
  const lineas = NR.separarDirecciones($('direcciones').value);
  if (!lineas.length) return estado('Escribe al menos una dirección.', true);
  if (lineas.length > MAXIMO) return estado(`Máximo ${MAXIMO} direcciones por ruta y escribiste ${lineas.length}. Divídelas en dos rutas.`, true);

  const paradas = [];
  const fallidas = [];
  for (let i = 0; i < lineas.length; i++) {
    estado(`Ubicando ${i + 1} de ${lineas.length}…`);
    const enlace = NR.coordenadas(lineas[i]);
    const [texto, ...nota] = enlace ? [lineas[i]] : lineas[i].split('/');
    const punto = await ubicar(texto.trim()).catch(() => null);
    if (punto) {
      paradas.push({ ...punto, texto: texto.trim(), nota: nota.join('/').trim(), entregada: false });
    } else {
      fallidas.push(lineas[i]);
    }
  }

  // La ruta siempre sale de donde está el mensajero ahora (el punto A que ve también su administrador).
  estado('Buscando tu ubicación…');
  let inicio = await ubicacionActual().catch(() => null);
  const sinGps = !inicio && ROL === 'independiente';
  // Con la página anterior en la caché del navegador estos elementos pueden no estar.
  if ($('partida-manual')) $('partida-manual').hidden = !sinGps;
  if ($('salida-fija')) $('salida-fija').hidden = sinGps;
  if (sinGps) {
    const escrito = $('partida').value.trim();
    const punto = escrito ? await ubicar(escrito).catch(() => null) : null;
    if (punto) inicio = { ...punto, texto: escrito };
    else {
      return estado(escrito ? 'No encontré ese punto de partida. Escríbelo de otra forma.' : 'No pude obtener tu ubicación. Escribe desde dónde sales y toca Crear ruta.', true);
    }
  }
  if (!inicio) return estado('No pude obtener tu ubicación. Actívala en el celular para crear la ruta.', true);
  if (!paradas.length) return estado('No pude ubicar ninguna dirección. Revisa las direcciones y la conexión.', true);

  ruta = { inicio, paradas, regresar: $('regresar').checked, fallidas, aproximada: false, clave: crypto.randomUUID?.() || null };
  await ordenar();
  Historial.registrarRuta(ruta);
}

async function ordenar() {
  estado('Calculando el mejor orden…');
  const entregadas = ruta.paradas.filter((p) => p.entregada).sort((a, b) => (a.entregadaEn || 0) - (b.entregadaEn || 0));
  const aparte = ruta.paradas.filter((p) => p.pendiente && !p.entregada); // las que no se pudieron entregar
  let pendientes = ruta.paradas.filter(sinResolver);
  ruta.aproximada = false;
  if (pendientes.length > 1) {
    // Tras entregar, la ruta sigue desde la dirección de esa entrega.
    const origen = origenActual();
    const criterio = $('criterio').value;
    // 'cerca' y 'lejos' empiezan por el extremo elegido y siguen encadenando por cercanía; 'optima' solo busca el recorrido más corto.
    const modo = criterio === 'cerca' || criterio === 'lejos' ? criterio : null;
    const fin = ruta.regresar && origen !== ruta.inicio ? ruta.inicio : null;
    const { orden, aproximada } = await matrizYOrden([origen, ...pendientes], ruta.regresar, fin, modo);
    pendientes = orden.map((i) => pendientes[i - 1]);
    ruta.aproximada = aproximada;
  }
  ruta.paradas = [...entregadas, ...aparte, ...pendientes];
  await trazar();
  $('editor').open = ruta.fallidas.length > 0;
  pintar(true);
  estado(ruta.fallidas.length ? `No encontré: ${ruta.fallidas.join(' · ')}` : 'Ruta lista', ruta.fallidas.length > 0);
}

function crear(etiqueta, texto, clase) {
  const el = document.createElement(etiqueta);
  if (texto) el.textContent = texto;
  if (clase) el.className = clase;
  return el;
}

function enlace(texto, url, clase) {
  const a = crear('a', texto, clase);
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
}

function icono(nombre) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icono');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${nombre}`);
  svg.append(use);
  return svg;
}

// Con texto vacío queda un botón de solo icono y "nombreOculto" lo describe.
function boton(texto, accion, dibujo, clase, nombreOculto) {
  const b = crear('button', '', clase);
  b.type = 'button';
  b.onclick = accion;
  if (dibujo) b.append(icono(dibujo));
  if (texto) b.append(crear('span', texto));
  if (nombreOculto) b.setAttribute('aria-label', nombreOculto);
  return b;
}

// En celular el panel tapa parte del mapa: se deja ese margen al encuadrar.
function encuadrarEn(m, limites, opciones) {
  const panel = m.getContainer().parentElement.querySelector('.panel');
  const movil = matchMedia('(max-width: 800px)').matches;
  // El panel flota sobre el mapa: abajo en el celular, a la izquierda en el computador.
  m.fitBounds(limites, {
    ...opciones,
    paddingTopLeft: [movil ? 30 : panel.offsetWidth + 50, 40],
    paddingBottomRight: [30, 20], // en el celular el mapa va arriba, sin nada encima
  });
}

function marcador(punto, etiqueta, clase) {
  const m = L.marker([punto.lat, punto.lng], {
    draggable: false, // los pines no se mueven: el orden solo cambia con los números de la lista
    icon: L.divIcon({ className: `pin ${clase}`, html: etiqueta, iconSize: [30, 30] }),
  }).addTo(capa);
  const texto = crear('div', punto.texto || 'Punto de partida');
  m.bindPopup(texto);
}

function marcar(parada, entregada) {
  // Si estaba como pendiente y por fin se entrega, deja de ser pendiente en el historial.
  if (entregada && parada.pendiente) quitarPendiente(parada);
  parada.entregada = entregada;
  parada.entregadaEn = entregada ? Date.now() : null;
  Historial.registrar(parada);
  if (entregada) {
    // Campana en cada entrega; melodía larga cuando ya no queda ninguna por resolver.
    if (!ruta.paradas.some(sinResolver)) Sonido.final(); else Sonido.entrega();
    Animo.entrega();
  }
}

// El pedido no se pudo entregar: queda como pendiente con su motivo, en el historial del mensajero y de su empresa.
function marcarPendiente(parada, motivo) {
  parada.pendiente = true;
  parada.motivo = motivo;
  parada.pendienteEn = Date.now();
  Historial.registrarPendiente(parada);
  if (!ruta.paradas.some(sinResolver)) Sonido.final(); else Sonido.pendiente();
}

function quitarPendiente(parada) {
  parada.pendiente = false;
  parada.motivo = '';
  parada.pendienteEn = null;
  Historial.deshacerPendiente(parada);
}

// El independiente puede quitar de su ruta una entrega que ya no hará (la entregada se queda en su historial).
async function eliminarParada(p) {
  if (!confirm(`¿Eliminar de la ruta "${p.texto}"?`)) return;
  if (p.pendiente) quitarPendiente(p); // deja de figurar como pendiente en el historial
  ruta.paradas = ruta.paradas.filter((x) => x !== p);
  if (!ruta.paradas.length) {
    ruta = null;
    $('editor').open = true;
    pintar(false);
    return estado('Eliminaste la última entrega: la ruta quedó vacía.');
  }
  pintar(false);
  await trazar();
  pintar(false);
}

function mover(i, salto) {
  const j = i + salto;
  if (j < 0 || j >= ruta.paradas.length) return;
  [ruta.paradas[i], ruta.paradas[j]] = [ruta.paradas[j], ruta.paradas[i]];
  trazar().then(() => pintar(false));
}

function pintar(encuadrar) {
  guardar();
  RutaViva.publicar(); // el administrador ve la ruta en su mapa
  Salida.cerrar();
  $('resultado').hidden = !ruta;
  if (mapa) capa.clearLayers();
  if (!ruta) return;

  const pendientes = ruta.paradas.filter(sinResolver);
  const hechas = ruta.paradas.length - pendientes.length;
  const sinEntregar = ruta.paradas.filter((p) => p.pendiente && !p.entregada).length;
  const dato = (valor, nombre) => {
    const d = crear('div', '', 'dato');
    d.append(crear('b', valor), crear('span', nombre));
    return d;
  };
  const barra = crear('progress');
  barra.max = ruta.paradas.length || 1;
  barra.value = hechas;
  barra.setAttribute('aria-label', 'Avance de entregas');
  const cifras = crear('div', '', 'cifras');
  cifras.append(
    dato(`${pendientes.length}`, 'por entregar'),
    dato((ruta.metros / 1000).toFixed(1), 'km de ruta'),
    dato(ruta.segundos === null ? '—' : `${Math.round(ruta.segundos / 60)}`, 'min sin trancón'),
  );
  $('resumen').replaceChildren(cifras, barra);
  if (ruta.aproximada) $('resumen').append(crear('div', 'Distancia estimada en línea recta', 'nota'));
  if (sinEntregar) $('resumen').append(crear('div', `${sinEntregar} ${sinEntregar === 1 ? 'pedido quedó pendiente' : 'pedidos quedaron pendientes'}`, 'aviso'));

  const porTramo = /Android|iPhone|iPad/i.test(navigator.userAgent) ? 4 : 10;
  const destinos = ruta.regresar && pendientes.length ? [...pendientes, ruta.inicio] : pendientes;
  $('navegar').replaceChildren(
    ...(pendientes.length ? [boton('Iniciar ruta', () => Salida.abrir(), 'navegar', 'iniciar')] : []),
    ...NR.enlacesMaps(destinos, porTramo, $('vehiculo').value).map((t) => {
      const fin = Math.min(t.hasta, pendientes.length);
      const tramo = t.desde > pendientes.length ? 'regreso'
        : `paradas ${t.desde} a ${fin}${t.hasta > pendientes.length ? ' y regreso' : ''}`;
      const a = enlace('', t.url, 'boton secundario');
      a.append(icono('navegar'), `Google Maps: ${tramo}`);
      return a;
    })
  );

  const siguiente = pendientes[0];
  $('lista').replaceChildren(
    ...ruta.paradas.map((p, i) => {
      const esSiguiente = p === siguiente;
      const li = crear('li', '', p.entregada ? 'entregada' : p.pendiente ? 'pendiente' : esSiguiente ? 'siguiente' : '');
      const datos = crear('div', '', 'datos');
      if (esSiguiente) datos.append(crear('small', 'Siguiente entrega'));
      datos.append(crear('b', p.texto));
      if (p.nota) datos.append(crear('div', p.nota, 'nota'));
      datos.append(crear('div', p.hallado, 'hallado'));
      if (p.pendiente && !p.entregada) datos.append(crear('div', `Pendiente: ${p.motivo}`, 'aviso'));
      if (p.dudosa) {
        const otra = NR.otroMunicipio(p.municipio, $('ciudad').value);
        const motivo = otra ? `Quedó en ${otra}, no en ${$('ciudad').value.trim()}: revisa la dirección`
          : p.tipo === 'StreetName' ? 'Solo encontré la calle, no el número: el punto puede estar lejos'
          : 'Ubicación aproximada: revisa la dirección';
        datos.append(crear('div', motivo, 'aviso'));
      }
      const acciones = crear('div', '', 'acciones');
      const alternar = async () => {
        const entregando = !p.entregada;
        marcar(p, entregando);
        pintar(false);
        await trazar();
        pintar(false);
        // Al entregar, se ofrece de inmediato ir a la siguiente.
        if (entregando && ruta.paradas.some(sinResolver)) Salida.abrir();
      };
      const dejarPendiente = async () => {
        const motivo = await Pendientes.preguntar(p.texto);
        if (!motivo) return;
        marcarPendiente(p, motivo);
        pintar(false);
        await trazar();
        pintar(false);
        if (ruta.paradas.some(sinResolver)) Salida.abrir(); // sigue con la siguiente
      };
      const reintentar = async () => {
        quitarPendiente(p);
        pintar(false);
        await trazar();
        pintar(false);
      };
      const celular = NR.telefonoEn(p.nota);
      const llamar = celular && !p.entregada ? enlace('Llamar', `tel:${celular}`) : null;
      llamar?.removeAttribute('target');
      const waze = enlace('Waze', `https://waze.com/ul?ll=${p.lat},${p.lng}&navigate=yes`);
      const maps = enlace('Maps', `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`);
      acciones.append(
        p.entregada ? boton('Deshacer', alternar, 'deshacer') : boton('Entregada', alternar, 'check', 'entregar'),
        ...(p.entregada ? [] : p.pendiente
          ? [boton('Reintentar', reintentar, 'actualizar')]
          : [boton('Pendiente', dejarPendiente, 'aviso', 'dejar-pendiente'), boton('Guiar', () => Salida.abrir(p), 'navegar')]),
        ...(llamar ? [llamar] : []),
        waze,
        maps,
        ...(ROL === 'independiente' && !p.entregada ? [boton('Eliminar', () => eliminarParada(p), 'cerrar', 'eliminar')] : []),
        boton('', () => mover(i, -1), 'subir', 'orden', 'Subir'),
        boton('', () => mover(i, 1), 'bajar', 'orden', 'Bajar'),
      );
      datos.append(acciones);
      li.append(crear('span', String(i + 1), 'numero'), datos);
      return li;
    })
  );

  if (!mapa) return;
  marcador(ruta.inicio, 'S', 'inicio');
  ruta.paradas.forEach((p, i) =>
    marcador(p, String(i + 1), p.entregada ? 'entregada' : p.pendiente ? 'pendiente' : p.dudosa ? 'dudosa' : ''));
  lineaRuta = L.polyline(ruta.geometria, { color: '#1ec8f0', weight: 5, opacity: 0.95, className: 'trazo' }).addTo(capa);
  if (encuadrar) encuadrarEn(mapa, lineaRuta.getBounds(), { maxZoom: 16 });
}

// Vista global: toda la ruta (salida, paradas y trazado) dentro del mapa.
function centrarRuta() {
  if (!mapa || !ruta) return;
  const puntos = [ruta.inicio, ...ruta.paradas, ...(ruta.geometria || []).map(([lat, lng]) => ({ lat, lng }))];
  encuadrarEn(mapa, L.latLngBounds(puntos.map((p) => [p.lat, p.lng])), { maxZoom: 16 });
}
$('centrar-mapa').onclick = centrarRuta;

async function ocupado(tarea) {
  $('calcular').disabled = $('reoptimizar').disabled = true;
  try {
    await tarea();
  } catch (e) {
    estado(`Algo falló: ${e.message}`, true);
  } finally {
    $('calcular').disabled = $('reoptimizar').disabled = false;
  }
}

$('calcular').onclick = () => ocupado(crearRuta);
function contarDirecciones() {
  const n = NR.separarDirecciones($('direcciones').value).length;
  const el = $('contador');
  el.textContent = `${n} de ${MAXIMO} direcciones`;
  el.className = n > MAXIMO ? 'ayuda error' : 'ayuda';
}
$('direcciones').addEventListener('input', contarDirecciones);
$('reoptimizar').onclick = () => ocupado(ordenar);
$('vehiculo').onchange = () => pintar(false);
for (const c of CAMPOS) $(c).addEventListener('change', guardar);
function ubicacionActual() {
  return new Promise((listo, error) => {
    if (!navigator.geolocation) return error(new Error('Sin geolocalización'));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => listo({ lat: coords.latitude, lng: coords.longitude, texto: MI_UBICACION }),
      error,
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  });
}

$('limpiar').onclick = () => {
  if (!confirm('¿Borrar las direcciones y la ruta actual?')) return;
  ruta = null;
  $('direcciones').value = $('partida').value = '';
  contarDirecciones();
  $('editor').open = true;
  pintar(false);
  estado('');
};

// Se llama al iniciar sesión: cada usuario tiene su propia ruta guardada.
function cargarRuta(usuario) {
  CLAVE = `n-ruta:${usuario.id}`;
  ROL = usuario.rol;
  try {
    const datos = JSON.parse(localStorage.getItem(CLAVE)) || {};
    for (const c of CAMPOS) if (datos[c]) $(c).value = datos[c];
    contarDirecciones();
    if (!$('ciudad').value) $('ciudad').value = usuario.ciudad;
    $('regresar').checked = Boolean(datos.regresar);
    ruta = datos.ruta || null;
    $('editor').open = !ruta;
    if (ruta) pintar(true);
  } catch {
    /* datos dañados: se empieza de cero */
  }
}
