'use strict';
// Historial del mensajero: sus entregas y los pedidos que quedaron pendientes en los últimos 7 días.

const MiHistorial = (() => {
  const DIAS = 7;
  const hora = (t) => new Date(t).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' });

  function listaEntregas(entregas) {
    if (!entregas.length) return crear('p', 'Todavía no tienes entregas en estos días.', 'nota');
    const ul = crear('ul', '', 'lista');
    for (const e of entregas) {
      const li = crear('li', '', 'entrega');
      const datos = crear('div');
      datos.append(crear('b', e.direccion));
      if (e.nota) datos.append(crear('div', e.nota, 'nota'));
      li.append(crear('time', `${new Date(e.entregada_en).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', timeZone: 'America/Bogota' })} ${hora(e.entregada_en)}`), datos);
      ul.append(li);
    }
    return ul;
  }

  function seccion(titulo, contenido) {
    const s = crear('section', '', 'tarjeta');
    s.append(crear('h3', titulo), contenido);
    return s;
  }

  async function mostrar() {
    const desde = new Date(Date.now() - DIAS * 86400000);
    try {
      const [entregas, pendientes] = await Promise.all([
        pedir('GET', '/api/entregas', { desde: desde.toISOString() }),
        Pendientes.cargar(desde),
      ]);
      $('historial-estado').textContent = '';
      $('historial').replaceChildren(
        seccion(`Pendientes (${pendientes.length})`, Pendientes.lista(pendientes)),
        seccion(`Entregas (${entregas.length})`, listaEntregas(entregas)),
      );
    } catch (error) {
      $('historial-estado').textContent = error.message;
    }
  }

  return { mostrar };
})();
