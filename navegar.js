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
  let camino = null; // { linea, pasos, largo, segundos }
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

  async function calcular() {
    if (calculando || !posicion) return;
    calculando = true;
    ultimoCalculo = Date.now();
    const destino = parada;
    try {
      const coords = `${posicion.lng},${posicion.lat};${destino.lng},${destino.lat}`;
      const d = await pedirJson(`${OSRM}/route/v1/driving/${coords}?steps=true&overview=false&geometries=geojson`);
      if (destino !== parada || !activa()) return;
      const linea = [];
      const pasos = [];
      let metros = 0;
      for (const s of d.routes[0].legs[0].steps) {
        pasos.push({ ...NR.instruccion(s), en: metros });
        for (const [lng, lat] of s.geometry.coordinates) {
          const p = { lat, lng };
          if (linea.length) metros += NR.haversine(linea[linea.length - 1], p);
          linea.push(p);
        }
      }
      camino = { linea, pasos, largo: metros, segundos: d.routes[0].duration };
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

  function iniciar(destino) {
    destino ||= pendientes()[0];
    if (!destino) return;
    if (!navigator.geolocation) return estado('Este navegador no permite ubicación.', true);
    parada = destino;
    posicion = null;
    $('navegacion').hidden = false;
    crearMapa();
    mapa?.invalidateSize();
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
  $('nav-saltar').onclick = () => {
    const lista = pendientes();
    parada = lista[(lista.indexOf(parada) + 1) % lista.length];
    mostrarParada();
  };
  $('nav-voz').onclick = () => {
    voz = !voz;
    if (!voz) { Nativo.callar(); window.speechSynthesis?.cancel(); }
    $('nav-voz').textContent = voz ? 'Voz: sí' : 'Voz: no';
    $('nav-voz').setAttribute('aria-pressed', String(voz));
  };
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
