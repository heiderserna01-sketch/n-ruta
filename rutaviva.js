'use strict';
// Del lado del mensajero: publica su ruta activa (salida, paradas y trazado) para que el administrador
// de su empresa la vea en el mapa en tiempo real. Al terminar la ruta se retira sola.

const RutaViva = (() => {
  const MAX_PUNTOS = 120; // el trazado se aligera para que viaje poco
  let usuario = null;
  let espera = null;
  let publicado = ''; // lo último que se envió, para no repetir

  const redondear = ([lat, lng]) => [Math.round(lat * 1e5) / 1e5, Math.round(lng * 1e5) / 1e5];
  const estadoDe = (p) => (p.entregada ? 'entregada' : p.pendiente ? 'sin_entregar' : 'pendiente');

  function aligerar(geometria) {
    if (!geometria?.length) return null;
    if (geometria.length <= MAX_PUNTOS) return geometria.map(redondear);
    const paso = (geometria.length - 1) / (MAX_PUNTOS - 1);
    return Array.from({ length: MAX_PUNTOS }, (_, i) => redondear(geometria[Math.round(i * paso)]));
  }

  // null cuando no hay ruta en curso (nada por entregar).
  function contenido() {
    if (!ruta || !ruta.paradas.some(sinResolver)) return null;
    return {
      inicio: { lat: ruta.inicio.lat, lng: ruta.inicio.lng, texto: (ruta.inicio.texto || '').slice(0, 120) },
      paradas: ruta.paradas.map((p) => ({ lat: p.lat, lng: p.lng, texto: p.texto.slice(0, 120), estado: estadoDe(p) })),
      geometria: aligerar(ruta.geometria),
    };
  }

  async function enviar() {
    if (usuario?.rol !== 'mensajero') return;
    const datos = contenido();
    const huella = JSON.stringify(datos);
    if (huella === publicado) return;
    try {
      if (datos) await pedir('PUT', '/api/ruta-activa', datos);
      else await pedir('DELETE', '/api/ruta-activa');
      publicado = huella;
    } catch { /* sin señal: se reintenta con el siguiente cambio o a los 30 segundos */ }
  }

  // Se llama cada vez que la ruta cambia; espera un momento para juntar cambios seguidos.
  function publicar() {
    if (usuario?.rol !== 'mensajero') return;
    clearTimeout(espera);
    espera = setTimeout(enviar, 1200);
  }

  function iniciar(u) {
    usuario = u;
    if (u.rol !== 'mensajero') return;
    addEventListener('online', enviar);
    setInterval(enviar, 30000);
  }

  return { iniciar, publicar };
})();
