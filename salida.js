'use strict';
// "Antes de salir": se ofrece cada vez que se inicia una ruta. Muestra el tráfico en el mapa y con qué navegar.
// El tráfico de TomTom no se usa en el guiado de N-ruta: sus términos no lo permiten.

const Salida = (() => {
  const COLORES = ['#f59e0b', '#f59e0b', '#f97316', '#dc2626', '#7f1d1d']; // según la magnitud de la demora
  const PENDIENTE = 'Tráfico en este mapa: pendiente de conexión. Waze y Google Maps sí lo muestran.';
  let turno = 0;
  let capaTrafico = null;
  let sinConexion = false;

  function cerrar() {
    turno++;
    $('salida').hidden = true;
    $('salida').replaceChildren();
    if (!capaTrafico) return;
    capaTrafico.remove();
    capaTrafico = null;
    lineaRuta?.addTo(capa);
  }

  function dibujar(d) {
    if (!mapa) return;
    lineaRuta?.remove();
    const opciones = { weight: 6, opacity: 0.95, attribution: 'Tráfico © TomTom' };
    capaTrafico = L.layerGroup([L.polyline(d.linea, { ...opciones, color: '#1ec8f0' })]).addTo(mapa);
    for (const t of d.tramos) {
      L.polyline(d.linea.slice(t.desde, t.hasta + 1), { ...opciones, color: COLORES[t.magnitud] || COLORES[0] }).addTo(capaTrafico);
    }
    encuadrarEn(mapa, L.latLngBounds(d.linea), { maxZoom: 16 });
  }

  async function verTrafico(destino, todas, aviso) {
    const mio = turno;
    if ($('vehiculo').value === 'bicycling') return (aviso.textContent = 'El tráfico no aplica para bicicleta.');
    if (sinConexion) return (aviso.textContent = PENDIENTE);
    aviso.textContent = 'Consultando el tráfico…';

    const hechas = ruta.paradas.filter((p) => p.entregada).sort((a, b) => (a.entregadaEn || 0) - (b.entregadaEn || 0));
    // Se sale de la dirección de la última entrega; si aún no hay, de donde esté el mensajero.
    const origen = hechas[hechas.length - 1] || await ubicacionActual().catch(() => ruta.inicio);
    const resto = todas ? [...ruta.paradas.filter(sinResolver), ...(ruta.regresar ? [ruta.inicio] : [])] : [destino];
    if (mio !== turno) return;

    const { data: d } = await sb.functions.invoke('trafico', {
      body: { vehiculo: $('vehiculo').value, puntos: [origen, ...resto].map(({ lat, lng }) => ({ lat, lng })) },
    });
    if (mio !== turno) return; // se cerró o se abrió otra mientras tanto
    if (d?.pendiente) {
      sinConexion = true;
      return (aviso.textContent = PENDIENTE);
    }
    if (!d?.linea) return (aviso.textContent = 'No se pudo consultar el tráfico. Waze y Google Maps sí lo muestran.');

    dibujar(d);
    const demora = Math.round(d.demora / 60);
    aviso.textContent = `${todas ? 'Toda la ruta' : 'Hasta esta entrega'} con tráfico: ${Math.round(d.segundos / 60)} min, ` +
      `${(d.metros / 1000).toFixed(1)} km. ${demora ? `Demora por trancón: ${demora} min.` : 'Sin demoras importantes.'}`;
  }

  // Sin destino se inicia toda la ruta, empezando por la siguiente entrega.
  function abrir(destino) {
    const todas = !destino;
    destino ||= ruta?.paradas.find(sinResolver);
    if (!destino) return;
    cerrar();

    const aviso = crear('p', '', 'ayuda');
    aviso.setAttribute('role', 'status');
    const waze = enlace('Ir con Waze (tráfico en vivo)', `https://waze.com/ul?ll=${destino.lat},${destino.lng}&navigate=yes`, 'boton');
    const maps = enlace('Ir con Google Maps (tráfico en vivo)',
      `https://www.google.com/maps/dir/?api=1&destination=${destino.lat},${destino.lng}&travelmode=${$('vehiculo').value}&dir_action=navigate`,
      'boton secundario');
    $('salida').replaceChildren(
      crear('small', 'Antes de salir'),
      crear('b', destino.texto),
      aviso,
      ...(Turno.abierto() && !Ubicacion.enSegundoPlano() ? [crear('p', 'Con Waze o Google Maps en pantalla, tu ubicación se pausa hasta que vuelvas a N-ruta.', 'ayuda')] : []),
      waze,
      maps,
      boton('Guiado por N-ruta con voz (sin tráfico)', () => { cerrar(); Navegacion.iniciar(destino, true); }, 'navegar', 'secundario'),
      boton('Guiado por N-ruta en silencio (sin tráfico)', () => { cerrar(); Navegacion.iniciar(destino, false); }, 'navegar', 'secundario'),
      boton('Cancelar', cerrar, null, 'secundario'),
    );
    $('salida').hidden = false;
    $('salida').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    verTrafico(destino, todas, aviso).catch(() => { aviso.textContent = 'No se pudo consultar el tráfico.'; });
  }

  return { abrir, cerrar };
})();
