'use strict';

const GEOCODER = 'https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates';
const OSRM = 'https://router.project-osrm.org';
const MAXIMO = 80;
let CLAVE = null;
const $ = (id) => document.getElementById(id);
const CAMPOS = ['ciudad', 'vehiculo', 'partida', 'direcciones'];

// ruta = { inicio, paradas, regresar, metros, segundos, geometria, aproximada, fallidas }
let ruta = null;
let gps = null;

const mapa = window.L ? L.map('mapa').setView([4.6, -74.1], 6) : null;
let capa = null;
if (mapa) {
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© OpenStreetMap',
  }).addTo(mapa);
  capa = L.layerGroup().addTo(mapa);
}

function estado(texto, esError) {
  $('estado').textContent = texto;
  $('estado').className = esError ? 'error' : '';
}

function guardar() {
  const datos = { ruta, gps, regresar: $('regresar').checked };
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

async function buscar(consulta) {
  const q = new URLSearchParams({
    SingleLine: consulta, f: 'json', maxLocations: '1', countryCode: 'COL', outFields: 'Addr_type',
  });
  const c = (await pedirJson(`${GEOCODER}?${q}`)).candidates?.[0];
  if (!c) return null;
  return {
    lat: c.location.y, lng: c.location.x, hallado: c.address,
    tipo: c.attributes.Addr_type, puntaje: c.score,
  };
}

async function ubicar(direccion) {
  const directas = NR.coordenadas(direccion);
  if (directas) return { ...directas, hallado: 'Coordenadas', dudosa: false };

  const ciudad = $('ciudad').value.trim();
  const conCiudad = (d) => (ciudad ? `${d}, ${ciudad}` : d);
  const enCiudad = (r) => !ciudad || NR.sinTildes(r.hallado).includes(NR.sinTildes(ciudad));
  const exacta = (r) =>
    r && ['PointAddress', 'StreetAddress', 'Subaddress', 'POI'].includes(r.tipo) && r.puntaje >= 90 && enCiudad(r) &&
    NR.coincide(direccion, r.hallado);

  const directa = await buscar(conCiudad(direccion));
  if (exacta(directa)) return { ...directa, dudosa: false };

  const interseccion = NR.cruce(direccion);
  if (interseccion) {
    const r = await buscar(conCiudad(interseccion));
    if (r && r.tipo === 'StreetInt' && enCiudad(r)) return { ...r, dudosa: true };
  }
  // Un resultado que solo señala la ciudad o el barrio no sirve para repartir.
  const util = directa && !['Locality', 'Postal', 'PostalExt'].includes(directa.tipo) && enCiudad(directa);
  return util ? { ...directa, dudosa: true } : null;
}

async function matrizYOrden(puntos, regresar) {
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
  return { orden: NR.optimizar(matriz, regresar), aproximada };
}

// Trazado real por las calles; si el servicio falla, líneas rectas sin tiempos.
async function trazar() {
  const puntos = [ruta.inicio, ...ruta.paradas];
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
  if (lineas.length > MAXIMO) return estado(`Máximo ${MAXIMO} direcciones por ruta.`, true);
  if (!$('ciudad').value.trim() && lineas.some((l) => !NR.coordenadas(l))) {
    return estado('Escribe la ciudad para ubicar bien las direcciones.', true);
  }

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

  let inicio = gps;
  const partida = $('partida').value.trim();
  if (!inicio && partida) {
    const punto = await ubicar(partida).catch(() => null);
    if (!punto) return estado('No encontré el punto de partida. Revísalo o usa tu ubicación.', true);
    inicio = { ...punto, texto: partida };
  }
  if (!inicio && paradas.length) inicio = { ...paradas.shift() };
  if (!inicio) return estado('No pude ubicar ninguna dirección. Revisa la ciudad y la conexión.', true);

  ruta = { inicio, paradas, regresar: $('regresar').checked, fallidas, aproximada: false };
  await ordenar();
}

async function ordenar() {
  estado('Calculando el mejor orden…');
  const entregadas = ruta.paradas.filter((p) => p.entregada);
  let pendientes = ruta.paradas.filter((p) => !p.entregada);
  ruta.aproximada = false;
  if (pendientes.length > 1) {
    const origen = gps || entregadas[entregadas.length - 1] || ruta.inicio;
    const { orden, aproximada } = await matrizYOrden([origen, ...pendientes], ruta.regresar && origen === ruta.inicio);
    pendientes = orden.map((i) => pendientes[i - 1]);
    ruta.aproximada = aproximada;
  }
  ruta.paradas = [...entregadas, ...pendientes];
  await trazar();
  pintar(true);
  estado(ruta.fallidas.length ? `No encontré: ${ruta.fallidas.join(' · ')}` : 'Ruta lista ✅', ruta.fallidas.length > 0);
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

function boton(texto, accion) {
  const b = crear('button', texto);
  b.type = 'button';
  b.onclick = accion;
  return b;
}

function marcador(punto, etiqueta, clase) {
  const m = L.marker([punto.lat, punto.lng], {
    draggable: true,
    icon: L.divIcon({ className: `pin ${clase}`, html: etiqueta, iconSize: [30, 30] }),
  }).addTo(capa);
  const texto = crear('div', punto.texto || 'Punto de partida');
  m.bindPopup(texto);
  // Arrastrar el pin corrige la ubicación.
  m.on('dragend', async () => {
    const { lat, lng } = m.getLatLng();
    Object.assign(punto, { lat, lng, dudosa: false, hallado: 'Ajustada a mano' });
    await trazar();
    pintar(false);
    estado('Pin movido. Toca "Reordenar las pendientes" si cambió mucho.');
  });
}

function mover(i, salto) {
  const j = i + salto;
  if (j < 0 || j >= ruta.paradas.length) return;
  [ruta.paradas[i], ruta.paradas[j]] = [ruta.paradas[j], ruta.paradas[i]];
  trazar().then(() => pintar(false));
}

function pintar(encuadrar) {
  guardar();
  $('resultado').hidden = !ruta;
  if (mapa) capa.clearLayers();
  if (!ruta) return;

  const pendientes = ruta.paradas.filter((p) => !p.entregada);
  const km = (ruta.metros / 1000).toFixed(1);
  const min = ruta.segundos === null ? '' : ` · ${Math.round(ruta.segundos / 60)} min manejando sin trancón`;
  $('resumen').textContent =
    `${pendientes.length} de ${ruta.paradas.length} por entregar · recorrido total ${km} km${min}` +
    (ruta.aproximada ? ' (estimado en línea recta)' : '');

  const porTramo = /Android|iPhone|iPad/i.test(navigator.userAgent) ? 4 : 10;
  const destinos = ruta.regresar && pendientes.length ? [...pendientes, ruta.inicio] : pendientes;
  $('navegar').replaceChildren(
    ...NR.enlacesMaps(destinos, porTramo, $('vehiculo').value).map((t) => 
      {
      const fin = Math.min(t.hasta, pendientes.length);
      const tramo = t.desde > pendientes.length ? 'regreso'
        : `paradas ${t.desde} a ${fin}${t.hasta > pendientes.length ? ' y regreso' : ''}`;
      return enlace(`🧭 Google Maps: ${tramo}`, t.url, 'boton');
    })
  );

  $('lista').replaceChildren(
    ...ruta.paradas.map((p, i) => {
      const li = crear('li', '', p.entregada ? 'entregada' : '');
      const datos = crear('div', '', 'datos');
      datos.append(crear('b', p.texto));
      if (p.nota) datos.append(crear('div', p.nota, 'nota'));
      datos.append(crear('div', p.hallado, 'hallado'));
      if (p.dudosa) datos.append(crear('div', '⚠ Ubicación aproximada: revísala y arrastra el pin', 'aviso'));
      const acciones = crear('div', '', 'acciones');
      acciones.append(
        boton(p.entregada ? '↩ Deshacer' : '✔ Entregada', () => { p.entregada = !p.entregada; pintar(false); }),
        enlace('Waze', `https://waze.com/ul?ll=${p.lat},${p.lng}&navigate=yes`),
        enlace('Maps', `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`),
        boton('↑', () => mover(i, -1)),
        boton('↓', () => mover(i, 1)),
      );
      datos.append(acciones);
      li.append(crear('span', String(i + 1), 'numero'), datos);
      return li;
    })
  );

  if (!mapa) return;
  marcador(ruta.inicio, 'S', 'inicio');
  ruta.paradas.forEach((p, i) =>
    marcador(p, String(i + 1), p.entregada ? 'entregada' : p.dudosa ? 'dudosa' : ''));
  const linea = L.polyline(ruta.geometria, { color: '#1769aa', weight: 4, opacity: 0.8 }).addTo(capa);
  if (encuadrar) mapa.fitBounds(linea.getBounds().pad(0.15), { maxZoom: 16 });
}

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
$('reoptimizar').onclick = () => ocupado(ordenar);
$('vehiculo').onchange = () => pintar(false);
for (const c of CAMPOS) $(c).addEventListener('change', guardar);
$('partida').addEventListener('input', () => { gps = null; });

$('gps').onclick = () => {
  if (!navigator.geolocation) return estado('Este navegador no permite ubicación.', true);
  estado('Buscando tu ubicación…');
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      gps = { lat: coords.latitude, lng: coords.longitude, texto: 'Mi ubicación' };
      $('partida').value = 'Mi ubicación';
      guardar();
      estado('Ubicación lista.');
    },
    () => estado('No pude obtener tu ubicación. Escribe la dirección de salida.', true),
    { enableHighAccuracy: true, timeout: 15000 },
  );
};

$('limpiar').onclick = () => {
  if (!confirm('¿Borrar las direcciones y la ruta actual?')) return;
  ruta = gps = null;
  $('direcciones').value = $('partida').value = '';
  pintar(false);
  estado('');
};

// Se llama al iniciar sesión: cada usuario tiene su propia ruta guardada.
function cargarRuta(usuario) {
  CLAVE = `n-ruta:${usuario.id}`;
  try {
    const datos = JSON.parse(localStorage.getItem(CLAVE)) || {};
    for (const c of CAMPOS) if (datos[c]) $(c).value = datos[c];
    if (!$('ciudad').value) $('ciudad').value = usuario.ciudad;
    $('regresar').checked = Boolean(datos.regresar);
    ruta = datos.ruta || null;
    gps = datos.gps || null;
    if (ruta) pintar(true);
  } catch {
    /* datos dañados: se empieza de cero */
  }
}
