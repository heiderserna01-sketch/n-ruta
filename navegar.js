'use strict';
// Modo "Iniciar ruta": guía al mensajero entrega por entrega, con voz.

const Navegacion = (() => {
  let parada = null;
  let mapa = null;
  let capa = null;
  let yo = null;
  let vigia = null;
  let pantalla = null;
  let posicion = null;
  let camino = null; // { linea, pasos, largo, segundos, via } la que se está siguiendo
  let caminos = []; // la mejor y sus alternas
  let elegida = 0;
  let panel = null; // 'rutas' | 'pasos' | null
  let pasoMostrado = -1;
  let recorrido = 0;
  let calculando = false;
  let ultimoCalculo = 0;
  let reintento = null;
  let siguiendo = true;
  let voz = true;
  const dicho = new Set();

  const activa = () => !$('navegacion').hidden;
  const pendientes = () => (ruta?.paradas || []).filter(sinResolver);
  const distancia = (m) => (m < 1000 ? `${Math.max(0, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1)} km`);

  function decir(texto) {
    if (!voz) return;
    if (Nativo.app) return Nativo.hablar(texto);
    if (!window.speechSynthesis) return;
    speechSynthesis.cancel();
    const frase = new SpeechSynthesisUtterance(texto);
    frase.lang = 'es-CO';
    speechSynthesis.speak(frase);
  }

  function indicar(texto, metros, angulo) {
    $('nav-texto').textContent = texto;
    $('nav-distancia').textContent = metros === null ? '' : distancia(metros);
    $('nav-flecha').style.transform = `rotate(${angulo}deg)`;
  }

  function crearMapa() {
    if (mapa || !window.L) return;
    mapa = L.map('nav-mapa', { zoomControl: false, attributionControl: false }).setView([parada.lat, parada.lng], 16);
    L.control.attribution({ position: 'topright' }).addTo(mapa);
    L.tileLayer(NR_CONFIG.teselas, { maxZoom: 19, attribution: '© OpenStreetMap · Rutas: OSRM' }).addTo(mapa);
    capa = L.layerGroup().addTo(mapa);
    // Si la persona mueve el mapa, se deja de centrar hasta que toque "Centrar".
    mapa.on('dragstart', () => { siguiendo = false; $('nav-centrar').hidden = false; });
  }

  function dibujar() {
    if (!mapa) return;
    capa.clearLayers();
    yo = null;
    caminos.forEach((c, i) => {
      if (i === elegida) return;
      const alterna = L.polyline(c.linea.map((p) => [p.lat, p.lng]), { color: '#8a94a8', weight: 6, opacity: 0.8, dashArray: '2 9', lineCap: 'round' }).addTo(capa);
      alterna.on('click', () => elegir(i)); // tocar una alterna en el mapa la elige
    });
    if (camino) L.polyline(camino.linea.map((p) => [p.lat, p.lng]), { color: '#1ec8f0', weight: 7, opacity: 0.95, className: 'trazo' }).addTo(capa);
    L.marker([parada.lat, parada.lng], {
      icon: L.divIcon({ className: 'pin inicio', html: '<svg class="icono"><use href="#i-check"/></svg>', iconSize: [34, 34] }),
    }).addTo(capa);
    moverme();
  }

  function moverme() {
    if (!mapa || !posicion) return;
    if (!yo) {
      yo = L.marker([posicion.lat, posicion.lng], {
        icon: L.divIcon({ className: 'yo', html: '<svg viewBox="0 0 24 24"><path d="M12 2 20 21l-8-4-8 4Z"/></svg>', iconSize: [34, 34] }),
        zIndexOffset: 1000,
      }).addTo(capa);
    }
    yo.setLatLng([posicion.lat, posicion.lng]);
    const flecha = yo.getElement()?.querySelector('svg');
    if (flecha && posicion.rumbo !== null) flecha.style.transform = `rotate(${posicion.rumbo}deg)`;
    if (siguiendo) mapa.setView([posicion.lat, posicion.lng], 17, { animate: true });
  }

  // Una ruta de OSRM: su línea, sus pasos con la distancia donde ocurren y la calle principal.
  function construir(r) {
    const linea = [];
    const pasos = [];
    let metros = 0;
    let via = '';
    let mayor = 0;
    for (const s of r.legs[0].steps) {
      pasos.push({ ...NR.instruccion(s), en: metros });
      if (s.name && s.distance > mayor) { mayor = s.distance; via = s.name; }
      for (const [lng, lat] of s.geometry.coordinates) {
        const p = { lat, lng };
        if (linea.length) metros += NR.haversine(linea[linea.length - 1], p);
        linea.push(p);
      }
    }
    return { linea, pasos, largo: metros, segundos: r.duration, via };
  }

  // Cambia a otra ruta alterna: se sigue desde donde esté el mensajero y el administrador la ve.
  function elegir(i) {
    if (!caminos[i] || i === elegida) return;
    elegida = i;
    camino = caminos[i];
    recorrido = posicion ? NR.progreso(camino.linea, posicion, 0).recorrido : 0;
    dicho.clear();
    pasoMostrado = -1;
    RutaViva.fijarTramo(camino.linea);
    dibujar();
    avanzar();
    mostrarPanel();
  }

  const minutosDe = (c) => Math.max(1, Math.round(c.segundos / 60));

  function mostrarPanel() {
    $('nav-rutas').setAttribute('aria-expanded', String(panel === 'rutas'));
    $('nav-pasos').setAttribute('aria-expanded', String(panel === 'pasos'));
    $('nav-panel').hidden = !panel;
    if (!panel) return;
    if (!camino) return $('nav-panel').replaceChildren(crear('p', 'Calculando la ruta…', 'ayuda'));
    if (panel === 'rutas') {
      $('nav-panel').replaceChildren(...caminos.map((c, i) => {
        const b = boton('', () => elegir(i), null, `opcion${i === elegida ? ' elegida' : ''}`);
        b.append(
          crear('b', `${i === 0 ? 'Más rápida' : `Alterna ${i}`} · ${minutosDe(c)} min · ${distancia(c.largo)}`),
          crear('span', c.via ? `por ${c.via}` : 'por calles locales'),
        );
        return b;
      }));
      if (caminos.length < 2) $('nav-panel').append(crear('p', 'No hay otra ruta distinta para este trayecto.', 'ayuda'));
      return;
    }
    // Indicaciones: lo que falta del recorrido, paso por paso.
    const actual = camino.pasos.findIndex((p) => p.en > recorrido + 8);
    const desde = actual === -1 ? camino.pasos.length - 1 : actual;
    $('nav-panel').replaceChildren(...camino.pasos.slice(desde).map((p, k) => {
      const fila = crear('div', '', `paso${k === 0 ? ' actual' : ''}`);
      fila.append(crear('span', p.texto), crear('b', distancia(Math.max(0, p.en - recorrido))));
      return fila;
    }));
  }

  function alternarPanel(cual) {
    panel = panel === cual ? null : cual;
    pasoMostrado = -1;
    mostrarPanel();
  }

  async function calcular() {
    if (calculando || !posicion) return;
    calculando = true;
    ultimoCalculo = Date.now();
    const destino = parada;
    try {
      const coords = `${posicion.lng},${posicion.lat};${destino.lng},${destino.lat}`;
      const d = await pedirJson(`${OSRM}/route/v1/driving/${coords}?steps=true&overview=full&alternatives=true&geometries=geojson`);
      if (destino !== parada || !activa()) return;
      caminos = d.routes.slice(0, 3).map(construir);
      elegida = 0;
      camino = caminos[0];
      RutaViva.fijarTramo(camino.linea);
      recorrido = 0;
      dicho.clear();
      dibujar();
      avanzar();
    } catch {
      indicar('Sin conexión para calcular la ruta. Reintentando…', null, 0);
      // Si el mensajero está quieto no llegan posiciones nuevas: se reintenta por tiempo.
      clearTimeout(reintento);
      reintento = setTimeout(() => { if (activa() && !camino) calcular(); }, 8000);
    } finally {
      calculando = false;
      // Se cambió de entrega mientras se calculaba la anterior.
      if (destino !== parada && activa()) calcular();
    }
  }

  function llegar() {
    indicar('Llegaste a la entrega', null, 0);
    $('nav-resto').textContent = '';
    $('navegacion').classList.add('llegaste');
    if (!dicho.has('llegada')) {
      dicho.add('llegada');
      decir(`Llegaste. ${parada.texto}. ${parada.nota || ''}`);
      navigator.vibrate?.(300);
    }
  }

  function avanzar() {
    if (!posicion) return;
    moverme();
    if (NR.haversine(posicion, parada) < 35) return llegar();
    if (!camino) {
      // Si falló, no insistir con cada posición del GPS.
      if (Date.now() - ultimoCalculo > 8000) calcular();
      return;
    }

    const p = NR.progreso(camino.linea, posicion, recorrido);
    // Fuera de la ruta: recalcular, sin insistir más de una vez cada 10 segundos.
    if (p.desvio > 50 && posicion.precision < 60 && Date.now() - ultimoCalculo > 10000) {
      indicar('Recalculando…', null, 0);
      return calcular();
    }
    recorrido = p.recorrido;
    const falta = camino.largo - recorrido;
    if (falta < 20) return llegar();
    $('navegacion').classList.remove('llegaste');

    const i = camino.pasos.findIndex((s) => s.en > recorrido + 8);
    const paso = camino.pasos[i === -1 ? camino.pasos.length - 1 : i];
    const metros = Math.max(0, paso.en - recorrido);
    indicar(paso.texto, metros, paso.angulo);
    if (panel === 'pasos' && i !== pasoMostrado) { pasoMostrado = i; mostrarPanel(); }
    const minutos = Math.max(1, Math.round((camino.segundos * (falta / (camino.largo || 1))) / 60));
    $('nav-resto').textContent = `${distancia(falta)} · ${minutos} min sin trancón`;

    const aviso = metros < 45 ? 'ya' : metros < 220 ? 'pronto' : '';
    if (aviso && !dicho.has(`${i}-${aviso}`)) {
      dicho.add(`${i}-${aviso}`);
      decir(aviso === 'ya' ? paso.texto : `En ${distancia(metros)}, ${paso.texto}`);
    }
  }

  function mostrarParada() {
    camino = null;
    caminos = [];
    elegida = 0;
    panel = null;
    mostrarPanel();
    RutaViva.fijarTramo(null);
    recorrido = 0;
    ultimoCalculo = 0;
    dicho.clear();
    $('navegacion').classList.remove('llegaste');
    const orden = ruta.paradas.indexOf(parada) + 1;
    $('nav-numero').textContent = `Entrega ${orden} de ${ruta.paradas.length}`;
    $('nav-direccion').textContent = parada.texto;
    $('nav-nota').textContent = [parada.nota, parada.dudosa ? 'Ubicación aproximada: confirma la dirección al llegar' : '']
      .filter(Boolean).join(' · ');
    $('nav-resto').textContent = '';
    $('nav-saltar').hidden = pendientes().length < 2;
    indicar(posicion ? 'Calculando la ruta…' : 'Buscando tu ubicación…', null, 0);
    siguiendo = true;
    $('nav-centrar').hidden = true;
    dibujar();
    if (mapa && !posicion) mapa.setView([parada.lat, parada.lng], 16);
    calcular();
  }

  async function mantenerPantalla() {
    Nativo.pantalla(true);
    try {
      pantalla = await navigator.wakeLock?.request('screen');
    } catch {
      /* el navegador no lo permite */
    }
  }

  // conVoz: true con voz, false en silencio; sin indicar, queda como estaba.
  function iniciar(destino, conVoz) {
    destino ||= pendientes()[0];
    if (!destino) return;
    if (!navigator.geolocation) return estado('Este navegador no permite ubicación.', true);
    parada = destino;
    posicion = null;
    $('navegacion').hidden = false;
    crearMapa();
    mapa?.invalidateSize();
    if (typeof conVoz === 'boolean') ponerVoz(conVoz);
    decir('Iniciando ruta');
    mostrarParada();
    mantenerPantalla();
    vigia = navigator.geolocation.watchPosition(
      ({ coords }) => {
        const anterior = posicion;
        // Sin dato de rumbo (parado), se conserva el último.
        const rumbo = Number.isFinite(coords.heading) ? coords.heading : anterior?.rumbo ?? null;
        posicion = { lat: coords.latitude, lng: coords.longitude, precision: coords.accuracy, rumbo };
        avanzar();
      },
      (e) => indicar(e.code === 1 ? 'Activa el permiso de ubicación para guiarte.' : 'Sin señal de GPS…', null, 0),
      { enableHighAccuracy: true, maximumAge: 1000 },
    );
  }

  function ponerVoz(activa) {
    voz = activa;
    if (!voz) { Nativo.callar(); window.speechSynthesis?.cancel(); }
    $('nav-voz').textContent = voz ? 'Voz: sí' : 'Voz: no';
    $('nav-voz').setAttribute('aria-pressed', String(voz));
  }

  function salir() {
    if (vigia !== null) navigator.geolocation.clearWatch(vigia);
    vigia = null;
    clearTimeout(reintento);
    pantalla?.release();
    pantalla = null;
    Nativo.pantalla(false);
    Nativo.callar();
    window.speechSynthesis?.cancel();
    $('navegacion').hidden = true;
    RutaViva.fijarTramo(null);
  }

  // Pasa a la siguiente parada por resolver; si no queda ninguna, termina la guía.
  function seguir() {
    pintar(false);
    trazar().then(() => pintar(false));
    const siguiente = pendientes()[0];
    if (!siguiente) {
      const sin = ruta.paradas.filter((p) => p.pendiente && !p.entregada).length;
      decir('Terminaste todas las entregas');
      salir();
      return estado(sin ? `Terminaste. Quedaron ${sin} ${sin === 1 ? 'pedido pendiente' : 'pedidos pendientes'}.` : '¡Terminaste todas las entregas!');
    }
    parada = siguiente;
    mostrarParada();
  }

  function entregar() {
    marcar(parada, true);
    seguir();
  }

  async function dejarPendiente() {
    const actual = parada;
    const motivo = await Pendientes.preguntar(actual.texto);
    if (!motivo || parada !== actual) return;
    marcarPendiente(actual, motivo);
    seguir();
  }

  $('nav-entregar').onclick = entregar;
  $('nav-pendiente').onclick = dejarPendiente;
  $('nav-salir').onclick = salir;
  $('nav-rutas').onclick = () => alternarPanel('rutas');
  $('nav-pasos').onclick = () => alternarPanel('pasos');
  $('nav-saltar').onclick = () => {
    const lista = pendientes();
    parada = lista[(lista.indexOf(parada) + 1) % lista.length];
    mostrarParada();
  };
  $('nav-voz').onclick = () => ponerVoz(!voz);
  $('nav-centrar').onclick = () => {
    siguiendo = true;
    $('nav-centrar').hidden = true;
    moverme();
  };
  document.addEventListener('visibilitychange', () => {
    if (activa() && document.visibilityState === 'visible') mantenerPantalla();
  });

  return { iniciar, salir };
})();
