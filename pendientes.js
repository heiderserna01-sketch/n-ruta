'use strict';
// Pendientes: pedidos que el mensajero no pudo entregar. Se marcan con su motivo y quedan en su historial
// y, si trabaja para una empresa, en el panel de su administrador.

const Pendientes = (() => {
  const MOTIVOS = ['No estaba', 'No contestó', 'Dirección incorrecta', 'Rechazó el pedido', 'Otro'];

  // Pregunta por qué no se pudo entregar. Devuelve el motivo, o null si se cancela.
  function preguntar(direccion) {
    return new Promise((listo) => {
      const dialogo = crear('dialog', '', 'dialogo-pendiente');
      const detalle = crear('input');
      detalle.placeholder = 'Detalle (opcional)';
      detalle.maxLength = 120;
      detalle.autocomplete = 'off';
      const cerrar = (motivo) => { dialogo.close(); dialogo.remove(); listo(motivo); };
      const botones = MOTIVOS.map((m) => boton(m, () => {
        const extra = detalle.value.trim();
        cerrar(extra ? `${m}: ${extra}` : m);
      }, null, 'secundario'));
      dialogo.append(
        crear('h3', 'No se pudo entregar'),
        crear('p', direccion, 'ayuda'),
        crear('p', '¿Por qué queda pendiente?', 'nota'),
        ...botones,
        detalle,
        boton('Cancelar', () => cerrar(null), null, 'secundario'),
      );
      dialogo.addEventListener('cancel', () => cerrar(null));
      document.body.append(dialogo);
      dialogo.showModal();
    });
  }

  const hora = (t) => new Date(t).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' });

  // Lista de pendientes; con "nombres" (id -> nombre) muestra de qué mensajero es cada uno.
  function lista(items, nombres) {
    if (!items.length) return crear('p', 'Sin pendientes.', 'nota');
    const ul = crear('ul', '', 'lista');
    for (const p of items) {
      const li = crear('li', '', 'entrega pendiente-item');
      const datos = crear('div');
      datos.append(crear('b', p.direccion));
      if (nombres) datos.append(crear('div', nombres.get(p.usuario_id) || 'Mensajero', 'nota'));
      datos.append(crear('div', `Motivo: ${p.motivo}`, 'aviso'));
      if (p.nota) datos.append(crear('div', p.nota, 'nota'));
      datos.append(enlace('Ver en el mapa', `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`, 'nota'));
      li.append(crear('time', hora(p.creada_en)), datos);
      ul.append(li);
    }
    return ul;
  }

  // Si falla (por ejemplo, sin conexión), el resto del panel sigue funcionando sin los pendientes.
  const cargar = (desde) => pedir('GET', '/api/pendientes', { desde: desde.toISOString() }).catch(() => []);

  return { preguntar, lista, cargar };
})();
