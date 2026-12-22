'use strict';
// Super admin: todas las cuentas de la plataforma (empresas con su equipo e independientes). Solo lectura.

const Plataforma = (() => {
  let datos = null;

  const ROLES = { admin: 'Administrador', mensajero: 'Mensajero', independiente: 'Independiente' };
  const fecha = (t) => (t ? new Date(t).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }) : 'sin entregas');
  const sinTildes = (t) => NR.sinTildes(String(t || '')).toLowerCase();

  function persona(p, empresa) {
    const li = crear('li', '', 'cuenta-fila');
    const quien = crear('div');
    const titulo = crear('b', p.nombre);
    quien.append(
      titulo,
      crear('small', ` ${ROLES[p.rol]}${p.superadmin ? ' · Super admin' : ''}${p.activo ? '' : ' · Desactivada'}`, p.activo ? '' : 'baja'),
      crear('div', [p.correo, p.telefono, p.ciudad, p.rol === 'mensajero' && p.zona && `Zona ${p.zona}`, p.vehiculo].filter(Boolean).join(' · '), 'nota'),
    );
    const cifras = crear('div', '', 'cuenta-cifras');
    cifras.append(
      crear('b', `${p.entregas} ${p.entregas === 1 ? 'entrega' : 'entregas'}`),
      crear('small', `${p.semana} en 7 días · última: ${fecha(p.ultima)}`),
    );
    li.append(quien, cifras);
    li.dataset.busca = sinTildes(`${p.nombre} ${p.correo} ${p.telefono} ${p.ciudad} ${empresa || ''}`);
    return li;
  }

  function pintar() {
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

  async function cargar() {
    try {
      datos = await pedir('GET', '/api/cuentas');
      $('plataforma-estado').textContent = '';
      pintar();
    } catch (error) {
      $('plataforma-estado').textContent = error.message;
    }
  }

  function iniciar() {
    $('plataforma-busca').oninput = filtrar;
    $('plataforma-actualizar').onclick = cargar;
  }

  return { iniciar, mostrar: cargar };
})();
