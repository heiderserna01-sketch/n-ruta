'use strict';
// Dashboard del independiente: cómo van sus entregas, tiempos, efectividad y rendimiento.

const Progreso = (() => {
  let dias = 7;
  let datos = null; // { actual, previo, rutas }
  let cargando = 0;

  const desde = (atras = 0) => {
    const f = new Date();
    f.setHours(0, 0, 0, 0);
    f.setDate(f.getDate() - (dias - 1) - atras * dias);
    return f;
  };
  const minutos = (m) => {
    if (m === null) return '—';
    if (m < 60) return `${Math.round(m)} min`;
    return `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, '0')} min`;
  };
  const porcentaje = (x) => (x === null ? '—' : `${Math.round(x * 100)} %`);
  const fechaCorta = (t) => new Date(t).toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short' });

  function comparar(actual, previo) {
    if (dias === 1) return { texto: `Ayer: ${previo}`, clase: 'neutro' };
    if (!previo) return null;
    const cambio = Math.round(((actual - previo) / previo) * 100);
    return { texto: `${cambio >= 0 ? '+' : ''}${cambio} % vs. periodo anterior`, clase: cambio >= 0 ? 'sube' : 'baja' };
  }

  // Una frase que resume cómo va, con las propias cifras.
  function titular(a, p) {
    if (!a.total) return 'Cuando marques tu primera entrega, aquí verás cómo va tu trabajo.';
    const partes = [`Hiciste ${a.total} ${a.total === 1 ? 'entrega' : 'entregas'}`];
    if (a.efectividad !== null) partes.push(`cumpliste el ${porcentaje(a.efectividad)} de las paradas que planeaste`);
    let frase = `${partes.join(' y ')}.`;
    if (dias > 1 && p.total) {
      const cambio = Math.round(((a.total - p.total) / p.total) * 100);
      if (cambio > 0) frase += ` Subiste ${cambio} % frente al periodo anterior. ¡Buen trabajo!`;
      else if (cambio < 0) frase += ` Bajaste ${-cambio} % frente al periodo anterior: un buen día lo recupera.`;
      else frase += ' Igual que el periodo anterior: vas constante.';
    }
    return frase;
  }

  function porTiempo(a) {
    if (dias === 1) {
      const inicio = Math.min(7, ...a.porHora.map((n, h) => (n ? h : 24)));
      const fin = Math.max(19, ...a.porHora.map((n, h) => (n ? h : -1)));
      return Array.from({ length: fin - inicio + 1 }, (_, i) => ({
        etiqueta: `${inicio + i}h`, detalle: `${inicio + i}:00`, valor: a.porHora[inicio + i],
      }));
    }
    return Array.from({ length: dias }, (_, i) => {
      const f = desde();
      f.setDate(f.getDate() + i);
      const clave = f.getFullYear() * 10000 + (f.getMonth() + 1) * 100 + f.getDate();
      return {
        etiqueta: `${f.getDate()}/${f.getMonth() + 1}`,
        detalle: f.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' }),
        valor: a.porDia.get(clave) || 0,
      };
    });
  }

  function listaRutas(a) {
    if (!a.listaRutas.length) return crear('p', 'Aún no hay rutas terminadas en este periodo.', 'nota');
    const ul = crear('ul', '', 'lista');
    for (const r of a.listaRutas.slice(0, 8)) {
      const li = crear('li', '', 'ruta-resumen');
      const barra = crear('progress');
      barra.max = r.paradas;
      barra.value = r.hechas;
      barra.setAttribute('aria-label', `${r.hechas} de ${r.paradas} entregas`);
      const texto = crear('div');
      texto.append(
        crear('b', `${fechaCorta(r.creada_en)} · ${r.hechas} de ${r.paradas}`),
        crear('div', r.minutos === null ? 'Sin tiempo medido' : `Duró ${minutos(r.minutos)}`, 'nota'),
      );
      li.append(texto, barra);
      ul.append(li);
    }
    return ul;
  }

  function pintar() {
    if (!datos) return;
    for (const b of document.querySelectorAll('[data-lapso]')) b.classList.toggle('activa', Number(b.dataset.lapso) === dias);
    const { actual: a, previo: p } = datos;
    $('progreso-titular').textContent = titular(a, p);

    const cifras = crear('div', '', 'indicadores');
    cifras.append(
      Tablero.indicador(a.total, dias === 1 ? 'entregas hoy' : `entregas en ${dias} días`, 'check', comparar(a.total, p.total)),
      Tablero.indicador(porcentaje(a.efectividad), 'efectividad', 'tablero',
        a.planeadas ? { texto: `${a.hechas} de ${a.planeadas} paradas planeadas`, clase: 'neutro' } : null),
      Tablero.indicador(minutos(a.minEntreEntregas), 'entre una entrega y otra', 'actualizar'),
      Tablero.indicador(a.entregasPorHora === null ? '—' : a.entregasPorHora.toFixed(1), 'entregas por hora de trabajo', 'moto'),
      Tablero.indicador(a.km ? a.km.toFixed(1) : '0', 'km recorridos en entregas', 'ruta'),
      Tablero.indicador(a.racha, a.racha === 1 ? 'día seguido entregando' : 'días seguidos entregando', 'gps'),
    );

    const momentos = crear('ul', '', 'lista');
    const dato = (nombre, valor) => {
      const li = crear('li', '', 'dato-fila');
      li.append(crear('span', nombre), crear('b', valor));
      momentos.append(li);
    };
    dato('Tu mejor día', a.mejorDia
      ? `${new Date(Math.floor(a.mejorDia.dia / 10000), Math.floor((a.mejorDia.dia % 10000) / 100) - 1, a.mejorDia.dia % 100)
        .toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'short' })} · ${a.mejorDia.valor}`
      : '—');
    dato('Hora con más entregas', a.horaPico === null ? '—' : `${a.horaPico}:00`);
    dato('Duración media de una ruta', minutos(a.minutosPorRuta));
    dato('Rutas completas', a.rutas ? `${a.completas} de ${a.rutas}` : '—');
    dato('Días con entregas', `${a.diasActivos} de ${dias}`);
    dato('Promedio por día trabajado', a.diasActivos ? (a.total / a.diasActivos).toFixed(1) : '—');

    $('progreso').replaceChildren(
      cifras,
      Tablero.seccion(dias === 1 ? 'Entregas por hora' : 'Entregas por día', ...Tablero.columnas(porTiempo(a))),
      Tablero.seccion('Tus mejores momentos', momentos),
      Tablero.seccion('Tus últimas rutas', listaRutas(a)),
      Tablero.seccion(`Pedidos pendientes (${datos.pendientes.length})`, Pendientes.lista(datos.pendientes)),
    );
  }

  async function cargar() {
    const pedido = ++cargando;
    try {
      const inicio = desde(0);
      const antes = desde(1);
      const [e, r, pe] = await Promise.all([
        pedir('GET', '/api/entregas', { desde: antes.toISOString() }),
        pedir('GET', '/api/rutas', { desde: antes.toISOString() }),
        Pendientes.cargar(antes),
      ]);
      if (pedido !== cargando) return;
      const enActual = (campo) => (x) => new Date(x[campo]) >= inicio;
      const ahora = Date.now();
      datos = {
        actual: NR.desempeno(e.filter(enActual('entregada_en')), r.filter(enActual('creada_en')), ahora, pe),
        pendientes: pe.filter(enActual('creada_en')),
        previo: NR.desempeno(e.filter((x) => !enActual('entregada_en')(x)), r.filter((x) => !enActual('creada_en')(x)), ahora, pe),
      };
      $('progreso-estado').textContent = '';
      pintar();
    } catch (error) {
      $('progreso-estado').textContent = error.message;
    }
  }

  function iniciar() {
    for (const b of document.querySelectorAll('[data-lapso]')) {
      b.onclick = () => { dias = Number(b.dataset.lapso); datos = null; $('progreso').replaceChildren(); cargar(); };
    }
  }

  return { iniciar, mostrar: cargar };
})();
