'use strict';
// Dashboard de la empresa e histórico por mensajero.

const Tablero = (() => {
  let dias = 7;
  let modo = 'resumen';
  let elegido = '';
  let entregas = [];
  let ultimosEnTurno = [];
  let sinEntregar = []; // pedidos que los mensajeros dejaron como pendientes en el periodo
  let equipo = [];
  let ofertas = [];
  let previas = 0; // entregas del periodo anterior, para comparar
  let mapa = null;
  let capa = null;
  let encuadrado = false;

  const dia = (f) => `${f.getFullYear()}-${f.getMonth()}-${f.getDate()}`;
  const desde = () => {
    const f = new Date();
    f.setHours(0, 0, 0, 0);
    f.setDate(f.getDate() - (dias - 1));
    return f;
  };
  const hora = (t) => new Date(t).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' });
  const plural = (n) => `${n} ${n === 1 ? 'entrega' : 'entregas'}`;

  function indicador(valor, nombre, dibujo, comparacion) {
    const d = crear('div', '', 'indicador');
    if (dibujo) d.append(icono(dibujo));
    d.append(crear('b', String(valor)), crear('span', nombre));
    if (comparacion) d.append(crear('small', comparacion.texto, comparacion.clase));
    return d;
  }

  function comparar() {
    if (dias === 1) return { texto: `Ayer: ${previas}`, clase: 'neutro' };
    if (!previas) return null;
    const cambio = Math.round(((entregas.length - previas) / previas) * 100);
    return { texto: `${cambio >= 0 ? '+' : ''}${cambio} % vs. periodo anterior`, clase: cambio >= 0 ? 'sube' : 'baja' };
  }

  // Avance de las rutas de los mensajeros en turno (lo que cada celular va reportando).
  function estadoEntregas(enTurno) {
    const total = enTurno.reduce((t, m) => t + (m.total || 0), 0);
    const hechas = enTurno.reduce((t, m) => t + (m.entregadas || 0), 0);
    if (!total) return seccion('Rutas en curso', crear('p', 'Ningún mensajero en turno tiene una ruta ahora.', 'nota'));
    const ns = 'http://www.w3.org/2000/svg';
    const anillo = document.createElementNS(ns, 'svg');
    anillo.setAttribute('viewBox', '0 0 120 120');
    anillo.setAttribute('class', 'anillo');
    anillo.setAttribute('role', 'img');
    anillo.setAttribute('aria-label', `${hechas} de ${total} entregas hechas`);
    const largo = 2 * Math.PI * 50;
    const parte = (clase, desdeValor, valor) => {
      if (!valor) return;
      const c = document.createElementNS(ns, 'circle');
      const hueco = valor === total ? 0 : 3; // separación entre tramos
      for (const [k, v] of Object.entries({ cx: 60, cy: 60, r: 50, class: clase })) c.setAttribute(k, v);
      c.style.strokeDasharray = `${Math.max(1, (valor / total) * largo - hueco)} ${largo}`;
      c.style.strokeDashoffset = String(-(desdeValor / total) * largo);
      anillo.append(c);
    };
    parte('hechas', 0, hechas);
    parte('faltan', hechas, total - hechas);
    const centro = crear('div', '', 'anillo-centro');
    centro.append(crear('b', String(total)), crear('span', 'en total'));
    const caja = crear('div', '', 'anillo-caja');
    caja.append(anillo, centro);
    const leyenda = crear('ul', '', 'leyenda');
    for (const [clase, nombre, valor] of [['hechas', 'Entregadas', hechas], ['faltan', 'Pendientes', total - hechas]]) {
      const li = crear('li');
      li.append(crear('i', '', clase), crear('span', nombre), crear('b', String(valor)));
      leyenda.append(li);
    }
    const fila = crear('div', '', 'estado-rutas');
    fila.append(leyenda, caja);
    return seccion('Rutas en curso', fila);
  }

  function seguimiento(activos) {
    const orden = [...activos].sort((a, b) => Equipo.enLinea(b) - Equipo.enLinea(a) || Equipo.turnoDe(b).abierto - Equipo.turnoDe(a).abierto);
    const lista = crear('ul', '', 'seguimiento');
    for (const m of orden) {
      const li = crear('li');
      const b = crear('button', '', 'persona-fila');
      b.type = 'button';
      b.onclick = () => verHistorial(m.id);
      const nombre = crear('span', '', 'quien');
      nombre.append(crear('b', m.nombre), crear('small', Equipo.senal(m)));
      const avance = crear('span', '', 'avance');
      avance.append(crear('b', m.total && Equipo.turnoDe(m).abierto ? `${m.entregadas}/${m.total}` : '—'), crear('small', 'entregas'));
      b.append(crear('i', '', `punto${Equipo.enLinea(m) ? ' en-linea' : Equipo.turnoDe(m).abierto ? ' sin-senal' : ''}`), nombre, avance);
      li.append(b);
      lista.append(li);
    }
    return seccion('Seguimiento de mensajeros', activos.length ? lista : crear('p', 'Crea tu primer mensajero en la pestaña Mensajeros.', 'nota'));
  }

  function pintarMapa(enTurno) {
    if (!window.L) return;
    ultimosEnTurno = enTurno;
    if (!mapa) {
      mapa = L.map('mapa-mando', { attributionControl: false }).setView([4.6, -74.1], 6);
      L.control.attribution({ position: 'bottomright' }).addTo(mapa);
      L.tileLayer(NR_CONFIG.teselas, { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(mapa);
      capa = L.layerGroup().addTo(mapa);
    }
    mapa.invalidateSize();
    capa.clearLayers();
    const puntos = [];
    for (const m of enTurno) {
      if (!m.actualizado) continue;
      L.marker([m.lat, m.lng], {
        icon: L.divIcon({ className: `pin ${Equipo.enLinea(m) ? 'entregada' : 'dudosa'}`, html: '<svg class="icono"><use href="#i-moto"/></svg>', iconSize: [38, 38] }),
      }).bindTooltip(crear('span', m.nombre), { permanent: true, direction: 'top', offset: [0, -16] }).addTo(capa);
      puntos.push([m.lat, m.lng]);
    }
    RutasVivas.dibujar(capa, equipo, puntos); // salida (A), paradas y siguiente entrega (B) de cada mensajero
    if (puntos.length && !encuadrado) {
      mapa.fitBounds(puntos, { maxZoom: 15, padding: [50, 50] });
      encuadrado = true;
    }
  }

  function seccion(titulo, ...contenido) {
    const s = crear('div', '', 'tarjeta');
    s.append(crear('h3', titulo), ...contenido);
    return s;
  }

  // Columnas de una sola serie; el valor exacto aparece al pasar el cursor o tocar.
  function columnas(datos) {
    const max = Math.max(1, ...datos.map((d) => d.valor));
    const lectura = crear('div', `Máximo: ${plural(Math.max(0, ...datos.map((d) => d.valor)))}`, 'nota');
    const grafica = crear('div', '', 'columnas');
    const cada = Math.ceil(datos.length / 8);
    datos.forEach((d, i) => {
      const col = crear('button', '', 'columna');
      col.type = 'button';
      col.title = `${d.detalle}: ${plural(d.valor)}`;
      col.setAttribute('aria-label', col.title);
      col.onmouseenter = col.onfocus = col.onclick = () => { lectura.textContent = col.title; };
      const barra = crear('i');
      barra.style.height = `${(d.valor / max) * 100}%`;
      const marco = crear('span', '', 'marco');
      marco.append(barra);
      col.append(marco, crear('small', i % cada === 0 ? d.etiqueta : ''));
      grafica.append(col);
    });
    return [lectura, grafica];
  }

  function barras(datos, alElegir) {
    const max = Math.max(1, ...datos.map((d) => d.valor));
    const lista = crear('div', '', 'barras');
    for (const d of datos) {
      const fila = crear(alElegir ? 'button' : 'div', '', 'barra-fila');
      if (alElegir) {
        fila.type = 'button';
        fila.onclick = () => alElegir(d.id);
      }
      const pista = crear('span', '', 'pista');
      const barra = crear('i');
      barra.style.width = `${(d.valor / max) * 100}%`;
      pista.append(barra);
      fila.append(crear('span', d.nombre, 'nombre'), pista, crear('b', String(d.valor)));
      lista.append(fila);
    }
    return lista;
  }

  function porTiempo() {
    if (dias === 1) {
      const horas = entregas.map((e) => NR.horaBogota(e.entregada_en));
      const inicio = Math.min(7, ...horas);
      const fin = Math.max(19, ...horas);
      return Array.from({ length: fin - inicio + 1 }, (_, i) => {
        const h = inicio + i;
        return { etiqueta: `${h}h`, detalle: `${h}:00`, valor: horas.filter((x) => x === h).length };
      });
    }
    const cuenta = new Map();
    for (const e of entregas) {
      const k = dia(new Date(e.entregada_en));
      cuenta.set(k, (cuenta.get(k) || 0) + 1);
    }
    return Array.from({ length: dias }, (_, i) => {
      const f = desde();
      f.setDate(f.getDate() + i);
      return {
        etiqueta: `${f.getDate()}/${f.getMonth() + 1}`,
        detalle: f.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' }),
        valor: cuenta.get(dia(f)) || 0,
      };
    });
  }

  function verHistorial(id) {
    elegido = id;
    modo = 'historico';
    pintarTablero();
  }

  function resumen() {
    const activos = equipo.filter((m) => m.activo);
    const enTurno = activos.filter((m) => Equipo.turnoDe(m).abierto);
    const enLinea = activos.filter(Equipo.enLinea).length;
    const pendientes = ofertas.flatMap((o) => o.postulaciones).filter((p) => p.estado === 'pendiente').length;

    const cifras = crear('div', '', 'indicadores');
    cifras.append(
      indicador(entregas.length, dias === 1 ? 'entregas hoy' : `entregas en ${dias} días`, 'check', comparar()),
      indicador(`${enTurno.length} de ${activos.length}`, 'en turno', 'equipo'),
      indicador(`${enLinea} de ${activos.length}`, 'en línea ahora', 'gps'),
      indicador(activos.length ? (entregas.length / activos.length).toFixed(1) : '0', 'promedio por mensajero', 'moto'),
      indicador(pendientes, 'postulaciones por responder', 'contrato'),
      indicador(sinEntregar.length, dias === 1 ? 'pedidos pendientes hoy' : `pedidos pendientes en ${dias} días`, 'aviso'),
    );
    $('mando-izq').replaceChildren(cifras, estadoEntregas(enTurno));
    $('mando-der').replaceChildren(
      seguimiento(activos),
      seccion(dias === 1 ? 'Entregas por hora' : 'Entregas por día', ...columnas(porTiempo())),
    );
    pintarMapa(enTurno);

    const cuentas = new Map();
    for (const e of entregas) cuentas.set(e.usuario_id, (cuentas.get(e.usuario_id) || 0) + 1);
    const ranking = equipo
      .map((m) => ({ id: m.id, nombre: m.nombre, valor: cuentas.get(m.id) || 0, zona: m.zona, activo: m.activo }))
      .filter((m) => m.activo || m.valor)
      .sort((a, b) => b.valor - a.valor);
    const zonas = [...ZONAS, ''].map((z) => ({
      nombre: z || 'Sin zona',
      valor: ranking.filter((m) => m.zona === z).reduce((t, m) => t + m.valor, 0),
    })).filter((z) => z.valor || z.nombre !== 'Sin zona');

    const nombres = new Map(equipo.map((m) => [m.id, m.nombre]));
    return [
      seccion(`Pedidos pendientes (${sinEntregar.length})`, Pendientes.lista(sinEntregar, nombres)),
      seccion('Por mensajero', ranking.length
        ? barras(ranking, verHistorial)
        : crear('p', 'Crea tu primer mensajero en la pestaña Mensajeros.', 'nota')),
      seccion('Por zona actual del mensajero', barras(zonas)),
    ];
  }

  function historico() {
    const selector = crear('select');
    selector.setAttribute('aria-label', 'Mensajero');
    selector.append(...equipo.map((m) => new Option(m.activo ? m.nombre : `${m.nombre} (desactivado)`, m.id)));
    if (!equipo.some((m) => m.id === elegido)) elegido = equipo[0]?.id || '';
    selector.value = elegido;
    selector.onchange = () => verHistorial(selector.value);
    if (!elegido) return [seccion('Histórico', crear('p', 'Todavía no tienes mensajeros.', 'nota'))];

    const suyas = entregas.filter((e) => e.usuario_id === elegido);
    const suyosPendientes = sinEntregar.filter((p) => p.usuario_id === elegido);
    const porDia = new Map();
    for (const e of suyas) {
      const k = dia(new Date(e.entregada_en));
      if (!porDia.has(k)) porDia.set(k, []);
      porDia.get(k).push(e);
    }

    const cifras = crear('div', '', 'indicadores');
    cifras.append(
      indicador(suyas.length, 'entregas'),
      indicador(porDia.size, 'días con entregas'),
      indicador(porDia.size ? (suyas.length / porDia.size).toFixed(1) : '0', 'promedio por día'),
      indicador(suyosPendientes.length, 'pedidos pendientes', 'aviso'),
    );

    const jornadas = [...porDia.values()].map((grupo) => {
      const lista = crear('ul', '', 'lista');
      for (const e of grupo) {
        const li = crear('li', '', 'entrega');
        const datos = crear('div');
        datos.append(crear('b', e.direccion));
        if (e.nota) datos.append(crear('div', e.nota, 'nota'));
        datos.append(enlace('Ver en el mapa', `https://www.google.com/maps/search/?api=1&query=${e.lat},${e.lng}`, 'nota'));
        li.append(crear('time', hora(e.entregada_en)), datos);
        lista.append(li);
      }
      const fecha = new Date(grupo[0].entregada_en).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Bogota' });
      return seccion(`${fecha} · ${plural(grupo.length)}`, lista);
    });

    return [
      selector,
      cifras,
      ...(suyosPendientes.length ? [seccion('Pedidos pendientes de este mensajero', Pendientes.lista(suyosPendientes))] : []),
      ...(jornadas.length ? jornadas : [seccion('Sin registros', crear('p', 'No hay entregas en este periodo.', 'nota'))]),
    ];
  }

  function pintarTablero() {
    for (const b of document.querySelectorAll('[data-modo]')) b.classList.toggle('activa', b.dataset.modo === modo);
    for (const b of document.querySelectorAll('[data-dias]')) b.classList.toggle('activa', Number(b.dataset.dias) === dias);
    // No redibujar mientras se está eligiendo un mensajero.
    if (document.activeElement?.matches('#tablero select')) document.activeElement.blur();
    $('mando-cuerpo').hidden = modo !== 'resumen';
    $('tablero').className = modo === 'resumen' ? 'mando-abajo' : 'mando-historico';
    $('tablero').replaceChildren(...(modo === 'resumen' ? resumen() : historico()));
  }

  async function cargar() {
    const pedido = dias;
    try {
      // Se piden dos periodos: el actual y el anterior, para compararlos.
      const antes = desde();
      antes.setDate(antes.getDate() - dias);
      const [e, m, o, pe] = await Promise.all([
        pedir('GET', '/api/entregas', { desde: antes.toISOString() }),
        pedir('GET', '/api/mensajeros'),
        pedir('GET', '/api/ofertas'),
        Pendientes.cargar(antes),
      ]);
      if (pedido !== dias) return;
      const corte = desde();
      entregas = e.filter((x) => new Date(x.entregada_en) >= corte);
      previas = e.length - entregas.length;
      sinEntregar = pe.filter((x) => new Date(x.creada_en) >= corte);
      [equipo, ofertas] = [m, o];
      $('tablero-estado').textContent = '';
      if (!document.activeElement?.matches('#tablero select')) pintarTablero();
    } catch (error) {
      $('tablero-estado').textContent = error.message;
    }
  }

  function iniciar() {
    for (const b of document.querySelectorAll('[data-modo]')) {
      b.onclick = () => { modo = b.dataset.modo; pintarTablero(); };
    }
    for (const b of document.querySelectorAll('[data-dias]')) {
      b.onclick = () => { dias = Number(b.dataset.dias); pintarTablero(); cargar(); };
    }
    const visible = () => !$('vista-tablero').hidden && !document.hidden;
    RutasVivas.alCambiar(() => { if (visible() && modo === 'resumen') pintarMapa(ultimosEnTurno); });
    sb.channel('entregas')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'entregas' }, () => { if (visible()) cargar(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pendientes' }, () => { if (visible()) cargar(); })
      .subscribe();
    setInterval(() => { if (visible()) cargar(); }, 10000);
  }

  return {
    iniciar,
    indicador, columnas, seccion, // también los usa el dashboard del independiente (progreso.js)
    mostrar: cargar,
    abrirHistorial(id) {
      elegido = id;
      modo = 'historico';
      irA('tablero');
    },
  };
})();
