'use strict';
// Dashboard de la empresa e histórico por mensajero.

const Tablero = (() => {
  let dias = 7;
  let modo = 'resumen';
  let elegido = '';
  let entregas = [];
  let equipo = [];
  let ofertas = [];

  const dia = (f) => `${f.getFullYear()}-${f.getMonth()}-${f.getDate()}`;
  const desde = () => {
    const f = new Date();
    f.setHours(0, 0, 0, 0);
    f.setDate(f.getDate() - (dias - 1));
    return f;
  };
  const hora = (t) => new Date(t).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' });
  const plural = (n) => `${n} ${n === 1 ? 'entrega' : 'entregas'}`;

  function indicador(valor, nombre) {
    const d = crear('div', '', 'indicador');
    d.append(crear('b', String(valor)), crear('span', nombre));
    return d;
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
      const horas = entregas.map((e) => new Date(e.entregada_en).getHours());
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
    const enLinea = activos.filter((m) => m.actualizado && Date.now() - m.actualizado < 60000).length;
    const pendientes = ofertas.flatMap((o) => o.postulaciones).filter((p) => p.estado === 'pendiente').length;

    const cifras = crear('div', '', 'indicadores');
    cifras.append(
      indicador(entregas.length, dias === 1 ? 'entregas hoy' : `entregas en ${dias} días`),
      indicador(activos.length ? (entregas.length / activos.length).toFixed(1) : '0', 'promedio por mensajero'),
      indicador(`${enLinea} de ${activos.length}`, 'en línea ahora'),
      indicador(pendientes, 'postulaciones por responder'),
    );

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

    return [
      cifras,
      seccion(dias === 1 ? 'Entregas por hora' : 'Entregas por día', ...columnas(porTiempo())),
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
      const fecha = new Date(grupo[0].entregada_en).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
      return seccion(`${fecha} · ${plural(grupo.length)}`, lista);
    });

    return [
      selector,
      cifras,
      ...(jornadas.length ? jornadas : [seccion('Sin registros', crear('p', 'No hay entregas en este periodo.', 'nota'))]),
    ];
  }

  function pintarTablero() {
    for (const b of document.querySelectorAll('[data-modo]')) b.classList.toggle('activa', b.dataset.modo === modo);
    for (const b of document.querySelectorAll('[data-dias]')) b.classList.toggle('activa', Number(b.dataset.dias) === dias);
    // No redibujar mientras se está eligiendo un mensajero.
    if (document.activeElement?.matches('#tablero select')) document.activeElement.blur();
    $('tablero').replaceChildren(...(modo === 'resumen' ? resumen() : historico()));
  }

  async function cargar() {
    const pedido = dias;
    try {
      const [e, m, o] = await Promise.all([
        pedir('GET', '/api/entregas', { desde: desde().toISOString() }),
        pedir('GET', '/api/mensajeros'),
        pedir('GET', '/api/ofertas'),
      ]);
      if (pedido !== dias) return;
      [entregas, equipo, ofertas] = [e, m, o];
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
    sb.channel('entregas')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'entregas' }, () => { if (visible()) cargar(); })
      .subscribe();
    setInterval(() => { if (visible()) cargar(); }, 10000);
  }

  return {
    iniciar,
    mostrar: cargar,
    abrirHistorial(id) {
      elegido = id;
      modo = 'historico';
      irA('tablero');
    },
  };
})();
