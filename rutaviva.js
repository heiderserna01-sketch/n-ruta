'use strict';
// Del lado del mensajero: publica su ruta activa (salida, paradas y trazado) para que el administrador
// de su empresa la vea en el mapa en tiempo real. Al terminar la ruta se retira sola.

const RutaViva = (() => {
  const MAX_PUNTOS = 120; // el trazado se aligera para que viaje poco
  let usuario = null;
  let espera = null;
  let publicado = ''; // lo último que se envió, para no repetir
  let tramo = null; // la ruta que sigue ahora hacia la siguiente entrega (la que eligió el mensajero)
  let sinTramo = false; // la base aún no tiene la columna del tramo

  const redondear = ([lat, lng]) => [Math.round(lat * 1e5) / 1e5, Math.round(lng * 1e5) / 1e5];
  const estadoDe = (p) => (p.entregada ? 'entregada' : p.pendiente ? 'sin_entregar' : 'pendiente');

  function aligerar(geometria) {
    if (!geometria?.length) return null;
    if (geometria.length <= MAX_PUNTOS) return geometria.map(redondear);
    const paso = (geometria.length - 1) / (MAX_PUNTOS - 1);
    return Array.from({ length: MAX_PUNTOS }, (_, i) => redondear(geometria[Math.round(i * paso)]));
  }

  // La guía por calles avisa aquí qué tramo sigue (o null al terminar).
  function fijarTramo(linea) {
    tramo = linea ? linea.map((p) => [p.lat, p.lng]) : null;
    publicar();
  }

  // null cuando no hay ruta en curso (nada por entregar).
  function contenido() {
    if (!ruta || !ruta.paradas.some(sinResolver)) return null;
    const datos = {
      inicio: { lat: ruta.inicio.lat, lng: ruta.inicio.lng, texto: (ruta.inicio.texto || '').slice(0, 120) },
      paradas: ruta.paradas.map((p) => ({ lat: p.lat, lng: p.lng, texto: p.texto.slice(0, 120), estado: estadoDe(p) })),
      geometria: aligerar(ruta.geometria),
    };
    if (!sinTramo) datos.tramo = tramo ? aligerar(tramo) : null; // null borra el tramo anterior
    return datos;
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
    } catch (e) {
      // Si la base aún no tiene la columna del tramo, se publica la ruta sin ella.
      if (datos && 'tramo' in datos && !sinTramo && /tramo/.test(e.message || '')) { sinTramo = true; publicar(); }
      /* sin señal: se reintenta con el siguiente cambio o a los 30 segundos */
    }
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

  return { iniciar, publicar, fijarTramo };
})();
