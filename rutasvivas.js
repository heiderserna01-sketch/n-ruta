'use strict';
// Del lado del administrador: dibuja en el mapa la ruta activa de cada mensajero, de su punto de partida (A)
// a la siguiente entrega (B), con las demás paradas, y se actualiza en tiempo real.

const RutasVivas = (() => {
  const PALETA = ['#1570e0', '#d946ef', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#0ea5e9', '#84cc16'];
  const VIGENCIA = 12 * 3600 * 1000; // una ruta sin cambios en 12 horas se da por abandonada
  let rutas = new Map();
  const oyentes = [];

  const avisar = () => oyentes.forEach((f) => f());
  const color = (id) => PALETA[[...id].reduce((t, c) => t + c.charCodeAt(0), 0) % PALETA.length];
  const vigente = (r) => r && Date.now() - Date.parse(r.actualizada) < VIGENCIA;

  async function cargar() {
    try {
      const filas = await pedir('GET', '/api/ruta-activa');
      rutas = new Map(filas.map((f) => [f.usuario_id, f]));
      avisar();
    } catch { /* sin la tabla o sin señal: el mapa sigue mostrando los mensajeros */ }
  }

  function iniciar() {
    sb.channel('ruta_activa')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ruta_activa' }, ({ eventType, new: nueva, old }) => {
        if (eventType === 'DELETE') rutas.delete(old.usuario_id);
        else rutas.set(nueva.usuario_id, nueva);
        avisar();
      })
      .subscribe();
    setInterval(cargar, 30000); // respaldo por si se corta el tiempo real
    cargar();
  }

  // Una ficha redonda; el color se pone por CSSOM (la política de seguridad no admite estilos dentro del HTML).
  function ficha(texto, fondo, tam, clase = '') {
    const el = document.createElement('div');
    el.className = `pin-ruta ${clase}`;
    el.textContent = texto;
    el.style.background = fondo;
    return L.divIcon({ html: el, className: 'pin-ruta-caja', iconSize: [tam, tam] });
  }

  // Dibuja las rutas de los mensajeros dados y agrega sus puntos a "puntos" (para encuadrar el mapa).
  function dibujar(capa, mensajeros, puntos) {
    for (const m of mensajeros) {
      const r = rutas.get(m.id);
      if (!vigente(r) || !m.activo) continue;
      const c = color(m.id);
      if (r.geometria?.length > 1) L.polyline(r.geometria, { color: c, weight: 4, opacity: 0.75, dashArray: '2 8', lineCap: 'round' }).addTo(capa);

      // La ruta que sigue ahora hacia su siguiente entrega (la elegida por el mensajero), en trazo continuo.
      if (r.tramo?.length > 1) L.polyline(r.tramo, { color: c, weight: 6, opacity: 0.95, lineCap: 'round' }).addTo(capa);

      const punto = (p, icono, texto) => {
        L.marker([p.lat, p.lng], { icon: icono, zIndexOffset: 200 }).bindTooltip(texto, { direction: 'top' }).addTo(capa);
        puntos.push([p.lat, p.lng]);
      };
      punto(r.inicio, ficha('A', c, 26), `${m.nombre} · salida: ${r.inicio.texto || 'su ubicación'}`);
      let hayB = false;
      r.paradas.forEach((p, i) => {
        if (p.estado === 'entregada') return punto(p, ficha('✓', '#12a366', 18), `${i + 1}. ${p.texto} · entregada`);
        if (p.estado === 'sin_entregar') return punto(p, ficha('!', '#dc2626', 18), `${i + 1}. ${p.texto} · pendiente`);
        if (!hayB) {
          hayB = true; // la siguiente entrega es el punto B de la ruta
          return punto(p, ficha('B', c, 30, 'siguiente'), `Siguiente de ${m.nombre}: ${p.texto}`);
        }
        punto(p, ficha(String(i + 1), '#64748b', 20), `${i + 1}. ${p.texto}`);
      });
    }
  }

  return { iniciar, cargar, dibujar, alCambiar: (f) => oyentes.push(f) };
})();
