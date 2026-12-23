'use strict';
// Panel del administrador: mensajeros, zonas y mapa en tiempo real.

const Equipo = (() => {
  const SIN_SENAL = 60000;
  let lista = [];
  let mapa = null;
  let capa = null;
  let encuadrado = false;

  const turnoDe = (m) => NR.estadoTurno(m.turno, Date.now());
  const enLinea = (m) => turnoDe(m).abierto && m.actualizado && Date.now() - m.actualizado < SIN_SENAL;
  const hora = (ms) => new Date(ms).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' });
  const borradores = new Map(); // horario a medio escribir, para no perderlo al redibujar

  function senal(m) {
    if (!m.activo) return 'Desactivado';
    if (!turnoDe(m).abierto) return 'Fuera de turno';
    if (!m.actualizado) return 'En turno, sin ubicación';
    const min = Math.floor((Date.now() - m.actualizado) / 60000);
    return enLinea(m) ? 'En línea' : `Sin señal hace ${min} min`;
  }

  async function hacer(tarea) {
    try {
      await tarea();
      $('equipo-estado').textContent = '';
    } catch (e) {
      $('equipo-estado').textContent = e.message;
    }
    await cargar();
  }
  const cambiar = (id, datos) => hacer(() => pedir('PATCH', `/api/mensajeros/${id}`, datos));

  function turnoLaboral(m) {
    const caja = crear('div', '', 'horario');
    const campo = (nombre, texto) => {
      const etiqueta = crear('label', texto);
      const entrada = crear('input');
      entrada.type = 'time';
      entrada.value = borradores.get(m.id)?.[nombre] ?? (m[`turno_${nombre}`] || '').slice(0, 5);
      entrada.oninput = () => borradores.set(m.id, { ...borradores.get(m.id), [nombre]: entrada.value });
      etiqueta.append(entrada);
      return etiqueta;
    };
    const desde = campo('entrada', 'Entrada');
    const hasta = campo('salida', 'Salida');
    caja.append(desde, hasta, boton('Guardar turno', () => hacer(async () => {
      const entrada = desde.control.value;
      const salida = hasta.control.value;
      if (Boolean(entrada) !== Boolean(salida)) throw new Error('Completa la hora de entrada y la de salida.');
      await pedir('PATCH', `/api/horarios/${m.id}`, { entrada, salida });
      borradores.delete(m.id);
    }), null, 'secundario'));
    return caja;
  }

  function fila(m) {
    const li = crear('li');
    li.className = 'persona';
    const nombre = crear('b', m.nombre);
    li.append(nombre, crear('span', senal(m), `etiqueta${enLinea(m) ? ' en-linea' : ''}`));
    li.append(crear('div', `${m.vehiculo} · ${m.telefono} · ${m.correo}`, 'nota'));
    if (m.total) li.append(crear('div', `Entregas: ${m.entregadas} de ${m.total}`, 'nota'));
    const t = turnoDe(m);
    if (t.abierto) li.append(crear('div', `En turno desde las ${hora(t.inicio)} · lo cumple a las ${hora(t.cumple)}`, 'nota'));
    if (m.activo) {
      const accion = t.abierto ? 'salida' : 'ingreso';
      li.append(turnoLaboral(m), boton(`Marcar ${accion}`, () => {
        if (confirm(`¿Marcar ${accion} a ${m.nombre}?`)) hacer(() => pedir('POST', '/api/turno', { accion, mensajero: m.id }));
      }, 'check', 'marcar-turno'));
    }

    const acciones = crear('div', '', 'acciones');
    const zona = crear('select');
    zona.setAttribute('aria-label', `Zona de ${m.nombre}`);
    zona.append(new Option('Sin asignar', ''), ...ZONAS.map((z) => new Option(z, z)));
    zona.value = m.zona;
    zona.onchange = () => cambiar(m.id, { zona: zona.value });
    acciones.append(zona);
    acciones.append(boton('Historial', () => Tablero.abrirHistorial(m.id), 'tablero'));
    if (m.actualizado && mapa) acciones.append(boton('Ver', () => mapa.setView([m.lat, m.lng], 16), 'gps'));
    acciones.append(
      boton('Nueva clave', () => {
        const nueva = prompt(`Contraseña nueva para ${m.nombre} (mínimo 8):`);
        if (nueva) cambiar(m.id, { clave: nueva });
      }, 'llave'),
      boton(m.activo ? 'Desactivar' : 'Activar', () => cambiar(m.id, { activo: !m.activo }), 'apagar'),
    );
    li.append(acciones);
    return li;
  }

  function pintarEquipo() {
    const filtro = $('filtro-zona').value;
    const visibles = lista.filter((m) => !filtro || m.zona === filtro);
    $('conteo').textContent = `${visibles.length} mensajero(s) · ${visibles.filter(enLinea).length} en línea`;
    if (!lista.length) $('conteo').textContent = 'Aún no tienes mensajeros. Crea el primero arriba.';
    // No redibujar mientras el administrador elige una zona o escribe un horario.
    const enfocado = document.activeElement;
    if (!$('mensajeros').contains(enfocado) || !['SELECT', 'INPUT'].includes(enfocado.tagName)) {
      $('mensajeros').replaceChildren(...visibles.map(fila));
    }
    if (!mapa) return;
    capa.clearLayers();
    const puntos = [];
    for (const m of visibles) {
      if (!m.actualizado || !m.activo || !turnoDe(m).abierto) continue;
      const nombre = crear('span', `${m.nombre}${m.zona ? ` · ${m.zona}` : ''}`);
      L.marker([m.lat, m.lng], {
        icon: L.divIcon({ className: `pin ${enLinea(m) ? 'entregada' : 'dudosa'}`, html: '<svg class="icono"><use href="#i-moto"/></svg>', iconSize: [38, 38] }),
      }).bindTooltip(nombre, { permanent: true, direction: 'top', offset: [0, -16] }).addTo(capa);
      puntos.push([m.lat, m.lng]);
    }
    RutasVivas.dibujar(capa, visibles, puntos); // salida (A), paradas y siguiente entrega (B) de cada uno
    if (puntos.length && !encuadrado) {
      encuadrarEn(mapa, L.latLngBounds(puntos), { maxZoom: 15 });
      encuadrado = true;
    }
  }

  async function cargar() {
    try {
      lista = await pedir('GET', '/api/mensajeros');
      pintarEquipo();
    } catch (e) {
      $('equipo-estado').textContent = e.message;
    }
  }

  function mostrar() {
    if (window.L && !mapa) {
      mapa = L.map('mapa-equipo', { attributionControl: false }).setView([4.6, -74.1], 6);
      L.control.attribution({ position: matchMedia('(max-width: 800px)').matches ? 'topright' : 'bottomright' }).addTo(mapa);
      L.tileLayer(NR_CONFIG.teselas, { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(mapa);
      capa = L.layerGroup().addTo(mapa);
    }
    mapa?.invalidateSize();
    cargar();
  }

  function iniciar() {
    // Cada cambio de posición llega al instante (las reglas RLS limitan a la propia empresa).
    sb.channel('posiciones')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'posiciones' }, ({ new: p }) => {
        const m = lista.find((x) => x.id === p.usuario_id);
        if (!m) return cargar();
        Object.assign(m, p, { actualizado: Date.parse(p.actualizado) });
        pintarEquipo();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'turnos' }, cargar)
      .subscribe();
    // Respaldo por si se corta el tiempo real; también actualiza los "sin señal".
    setInterval(() => { if (!$('vista-equipo').hidden && !document.hidden) cargar(); }, 15000);
    $('filtro-zona').onchange = () => { encuadrado = false; pintarEquipo(); };
    RutasVivas.alCambiar(() => { if (!$('vista-equipo').hidden) pintarEquipo(); });
    formulario('form-mensajero', async (datos, form) => {
      await pedir('POST', '/api/mensajeros', datos);
      form.reset();
      await cargar();
    });
  }

  return { iniciar, mostrar, senal, enLinea, turnoDe };
})();
