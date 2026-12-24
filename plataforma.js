'use strict';
// Super admin: todas las cuentas de la plataforma (con sus acciones), estadísticas, mensajeros en turno y registro.

const Plataforma = (() => {
  let datos = null;
  let seccionActual = 'cuentas';
  let mapa = null;
  let capa = null;
  let encuadrado = false;

  const ROLES = { admin: 'Administrador', mensajero: 'Mensajero', independiente: 'Independiente' };
  const fecha = (t) => (t ? new Date(t).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }) : 'sin entregas');
  const sinTildes = (t) => NR.sinTildes(String(t || '')).toLowerCase();
  const avisar = (texto) => { $('plataforma-estado').textContent = texto; };

  // ---- Ventana para editar, cambiar la contraseña o confirmar un borrado ----
  let alAceptar = null;
  function campo({ nombre, etiqueta, tipo = 'text', valor = '', auto = 'off' }) {
    const l = crear('label', etiqueta);
    const i = crear('input');
    Object.assign(i, { name: nombre, type: tipo, value: valor, required: true, autocomplete: auto });
    l.append(i);
    return l;
  }
  function preguntar({ titulo, mensaje = '', campos = [], aceptar, peligro }, accion) {
    const form = $('form-plataforma');
    $('plataforma-titulo').textContent = titulo;
    $('plataforma-mensaje').textContent = mensaje;
    $('plataforma-campos').replaceChildren(...campos.map(campo));
    const b = $('plataforma-aceptar');
    b.textContent = aceptar;
    b.className = peligro ? 'peligro' : '';
    form.querySelector('[role=alert]').textContent = '';
    alAceptar = accion;
    $('plataforma-dialogo').showModal();
  }

  const confirmarClave = { nombre: 'miClave', etiqueta: 'Tu contraseña de super admin', tipo: 'password', auto: 'current-password' };

  async function cambiar(p, cuerpo) {
    await pedir('PATCH', `/api/cuentas/${p.id}`, cuerpo);
    await cargar();
  }

  function acciones(p) {
    const caja = crear('div', '', 'cuenta-acciones');
    const accion = (texto, f, clase = 'secundario') => caja.append(boton(texto, f, null, clase));
    accion('Editar', () => preguntar({
      titulo: `Editar a ${p.nombre}`, aceptar: 'Guardar',
      campos: [
        { nombre: 'nombre', etiqueta: 'Nombre', valor: p.nombre },
        { nombre: 'telefono', etiqueta: 'Teléfono', tipo: 'tel', valor: p.telefono },
        { nombre: 'ciudad', etiqueta: 'Ciudad', valor: p.ciudad },
      ],
    }, (v) => cambiar(p, v)));
    accion('Contraseña', () => preguntar({
      titulo: `Nueva contraseña para ${p.nombre}`, aceptar: 'Cambiar contraseña',
      mensaje: 'Entrégasela por un medio seguro y pídele que la cambie en Cuenta.',
      campos: [{ nombre: 'clave', etiqueta: 'Contraseña nueva (mínimo 8)', auto: 'new-password' }],
    }, (v) => cambiar(p, v)));
    accion(p.activo ? 'Desactivar' : 'Reactivar', () => preguntar({
      titulo: `${p.activo ? 'Desactivar' : 'Reactivar'} a ${p.nombre}`,
      mensaje: p.activo ? 'No podrá entrar hasta que la reactives. Sus datos se conservan.' : 'Volverá a poder entrar.',
      aceptar: p.activo ? 'Desactivar' : 'Reactivar',
    }, () => cambiar(p, { activo: !p.activo })));
    // Un administrador se elimina junto con su empresa.
    if (p.rol !== 'admin') {
      accion('Eliminar', () => preguntar({
        titulo: `Eliminar a ${p.nombre}`, aceptar: 'Eliminar para siempre', peligro: true,
        mensaje: `Se borran la cuenta ${p.correo} y todos sus datos. No se puede deshacer.`,
        campos: [confirmarClave],
      }, async (v) => { await pedir('DELETE', `/api/cuentas/${p.id}`, v); await cargar(); }), 'peligro');
    }
    return caja;
  }

  function persona(p, empresa) {
    const li = crear('li', '', 'cuenta-fila');
    const quien = crear('div');
    quien.append(
      crear('b', p.nombre),
      crear('small', ` ${ROLES[p.rol]}${p.superadmin ? ' · Super admin' : ''}${p.activo ? '' : ' · Desactivada'}`, p.activo ? '' : 'baja'),
      crear('div', [p.correo, p.telefono, p.ciudad, p.rol === 'mensajero' && p.zona && `Zona ${p.zona}`, p.vehiculo].filter(Boolean).join(' · '), 'nota'),
    );
    const cifras = crear('div', '', 'cuenta-cifras');
    cifras.append(
      crear('b', `${p.entregas} ${p.entregas === 1 ? 'entrega' : 'entregas'}`),
      crear('small', `${p.semana} en 7 días · última: ${fecha(p.ultima)}`),
    );
    li.append(quien, cifras);
    if (!p.superadmin) li.append(acciones(p));
    li.dataset.busca = sinTildes(`${p.nombre} ${p.correo} ${p.telefono} ${p.ciudad} ${empresa || ''}`);
    return li;
  }

  function pintarCuentas() {
    if (!datos) return;
    const { empresas, independientes } = datos;
    const equipos = empresas.flatMap((e) => e.equipo);
    const cifras = crear('div', '', 'indicadores');
    cifras.append(
      Tablero.indicador(empresas.length, empresas.length === 1 ? 'empresa' : 'empresas', 'equipo'),
      Tablero.indicador(equipos.filter((p) => p.rol === 'mensajero').length, 'mensajeros en empresas', 'moto'),
      Tablero.indicador(independientes.length, independientes.length === 1 ? 'independiente' : 'independientes', 'cuenta'),
      Tablero.indicador([...equipos, ...independientes].reduce((t, p) => t + p.semana, 0), 'entregas en 7 días', 'check'),
    );

    const listaEmpresas = empresas.map((e) => {
      const d = crear('details', '', 'tarjeta empresa-cuenta');
      const resumen = crear('summary');
      resumen.append(crear('b', e.nombre), crear('small', ` ${e.tipo === 'tienda' ? 'Tienda' : 'Mensajería'} · ${e.ciudad} · ${e.equipo.length} ${e.equipo.length === 1 ? 'persona' : 'personas'}`));
      const ul = crear('ul', '', 'lista');
      ul.append(...e.equipo.map((p) => persona(p, e.nombre)));
      d.append(resumen, ul);
      if (!e.equipo.some((p) => p.superadmin)) {
        d.append(boton('Eliminar empresa', () => preguntar({
          titulo: `Eliminar ${e.nombre}`, aceptar: 'Eliminar para siempre', peligro: true,
          mensaje: `Se borran la empresa, sus ofertas y las ${e.equipo.length} cuentas de su equipo con todos sus datos. No se puede deshacer.`,
          campos: [confirmarClave],
        }, async (v) => { await pedir('DELETE', `/api/empresas/${e.id}`, v); await cargar(); }), null, 'peligro'));
      }
      d.dataset.busca = sinTildes(e.nombre);
      return d;
    });
    const ul = crear('ul', '', 'lista');
    ul.append(...independientes.map((p) => persona(p)));
    const sec = (titulo, ...contenido) => Tablero.seccion(titulo, ...contenido);

    $('plataforma').replaceChildren(
      cifras,
      sec(`Empresas (${empresas.length})`, ...(listaEmpresas.length ? listaEmpresas : [crear('p', 'Aún no hay empresas.', 'nota')])),
      sec(`Independientes (${independientes.length})`, independientes.length ? ul : crear('p', 'Aún no hay independientes.', 'nota')),
    );
    filtrar();
  }

  // Buscar por nombre, correo, teléfono, ciudad o empresa; una empresa se muestra si coincide ella o alguien de su equipo.
  function filtrar() {
    const q = sinTildes($('plataforma-busca').value.trim());
    for (const d of $('plataforma').querySelectorAll('details')) {
      const filas = [...d.querySelectorAll('li')];
      const propia = !q || d.dataset.busca.includes(q);
      let alguna = false;
      for (const li of filas) {
        li.hidden = Boolean(q) && !propia && !li.dataset.busca.includes(q);
        alguna ||= !li.hidden;
      }
      d.hidden = !alguna;
      if (q && alguna) d.open = true;
    }
    for (const li of $('plataforma').querySelectorAll(':scope > .tarjeta > ul > li')) {
      li.hidden = Boolean(q) && !li.dataset.busca.includes(q);
    }
  }

  // ---- Estadísticas y registro de acciones ----
  function lista(filas, vacio) {
    if (!filas.length) return crear('p', vacio, 'nota');
    const ul = crear('ul', '', 'lista');
    ul.append(...filas.map(([titulo, detalle]) => {
      const li = crear('li', '', 'cuenta-fila');
      const d = crear('div');
      d.append(crear('b', titulo), crear('div', detalle, 'nota'));
      li.append(d);
      return li;
    }));
    return ul;
  }

  function pintarEstadisticas(e) {
    const dia = (t) => new Date(`${t}T12:00:00`).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' });
    const serie = (clave) => e.dias.map((d) => ({ etiqueta: dia(d.dia), detalle: dia(d.dia), valor: d[clave] }));
    const suma = (clave, n) => e.dias.slice(-n).reduce((t, d) => t + d[clave], 0);
    const cifras = crear('div', '', 'indicadores');
    cifras.append(
      Tablero.indicador(suma('entregas', 1), 'entregas hoy', 'check'),
      Tablero.indicador(suma('entregas', 30), 'entregas en 30 días', 'tablero'),
      Tablero.indicador(suma('registros', 30), 'registros en 30 días', 'cuenta'),
      Tablero.indicador(e.turnos_abiertos, 'turnos abiertos', 'moto'),
    );
    // La gráfica de registros usa la misma forma, sin la palabra "entregas".
    const registros = Tablero.columnas(serie('registros'));
    const rotular = () => {
      for (const col of registros[1].children) {
        const texto = col.title.replace(/entregas?$/, (p) => (p === 'entrega' ? 'registro' : 'registros'));
        col.title = texto;
        col.setAttribute('aria-label', texto);
      }
      registros[0].textContent = `Máximo: ${Math.max(0, ...e.dias.map((d) => d.registros))} registros`;
    };
    rotular();
    $('plataforma-estadisticas').replaceChildren(
      cifras,
      Tablero.seccion('Entregas por día (30 días)', ...Tablero.columnas(serie('entregas'))),
      Tablero.seccion('Registros nuevos por día (30 días)', ...registros),
      Tablero.seccion('Empresas más activas (30 días)', e.empresas.length
        ? Tablero.barras(e.empresas.map((x) => ({ nombre: x.nombre, valor: x.entregas })))
        : crear('p', 'Ninguna empresa registró entregas.', 'nota')),
      Tablero.seccion(`Sin entregas en 30 días (${e.inactivas.length})`,
        lista(e.inactivas.map((p) => [p.nombre, `${ROLES[p.rol]} · ${p.correo}`]), 'Todas las cuentas tienen actividad.')),
    );
    $('plataforma-registro').replaceChildren(Tablero.seccion('Últimas acciones de super admin', lista(
      e.acciones.map((a) => [`${a.accion}: ${a.objetivo}`, `${new Date(a.creada_en).toLocaleString('es-CO')} · ${a.actor}`]),
      'Aún no hay acciones registradas.')));
  }

  // ---- Mensajeros en turno ----
  function pintarVivo(filas) {
    if (!mapa) {
      mapa = L.map('plataforma-mapa', { attributionControl: false }).setView([4.6, -74.1], 6);
      L.control.attribution().addTo(mapa);
      L.tileLayer(NR_CONFIG.teselas, { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(mapa);
      capa = L.layerGroup().addTo(mapa);
    }
    mapa.invalidateSize();
    capa.clearLayers();
    const hace = (t) => {
      const min = Math.max(0, Math.round((Date.now() - Date.parse(t)) / 60000));
      return min < 1 ? 'ahora' : `hace ${min} min`;
    };
    const detalle = (m) => `${m.empresa} · ${m.entregadas}/${m.total} entregas · ${hace(m.actualizado)}`;
    for (const m of filas) {
      // Se arma como elemento: el nombre lo escribe el usuario y no debe interpretarse como HTML.
      const aviso = crear('div');
      aviso.append(crear('b', m.nombre), crear('div', detalle(m)));
      L.circleMarker([m.lat, m.lng], { radius: 9, weight: 3, color: '#fff', fillColor: '#1570e0', fillOpacity: 1 })
        .bindTooltip(aviso, { direction: 'top' }).addTo(capa);
    }
    if (filas.length && !encuadrado) {
      mapa.fitBounds(filas.map((m) => [m.lat, m.lng]), { padding: [40, 40], maxZoom: 14 });
      encuadrado = true;
    }
    $('plataforma-vivos').replaceChildren(Tablero.seccion(`En turno con ubicación (${filas.length})`,
      lista(filas.map((m) => [m.nombre, detalle(m)]), 'No hay mensajeros en turno en este momento.')));
  }

  async function cargar() {
    const cual = seccionActual;
    try {
      if (cual === 'cuentas') {
        datos = await pedir('GET', '/api/cuentas');
        pintarCuentas();
      } else if (cual === 'vivo') pintarVivo(await pedir('GET', '/api/en-vivo'));
      else pintarEstadisticas(await pedir('GET', '/api/estadisticas'));
      avisar('');
    } catch (error) {
      avisar(error.message);
    }
  }

  function elegir(cual) {
    seccionActual = cual;
    for (const b of $('plataforma-secciones').children) b.className = b.dataset.seccion === cual ? 'activa' : '';
    for (const el of $('vista-todas').querySelectorAll('[data-panel]')) el.hidden = el.dataset.panel !== cual;
    $('plataforma-busca').hidden = cual !== 'cuentas';
    avisar('');
    cargar();
  }

  function iniciar() {
    $('plataforma-busca').oninput = filtrar;
    $('plataforma-actualizar').onclick = cargar;
    for (const b of $('plataforma-secciones').children) b.onclick = () => elegir(b.dataset.seccion);
    $('plataforma-cancelar').onclick = () => $('plataforma-dialogo').close();
    formulario('form-plataforma', async (valores) => {
      await alAceptar(valores);
      $('plataforma-dialogo').close();
    });
    setInterval(() => {
      if (seccionActual === 'vivo' && !$('vista-todas').hidden && !document.hidden) cargar();
    }, 15000);
  }

  return { iniciar, mostrar: () => elegir(seccionActual) };
})();
