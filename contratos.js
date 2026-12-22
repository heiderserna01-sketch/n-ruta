'use strict';
// Contratos: las empresas y tiendas piden mensajeros; los independientes se postulan.

const Contratos = (() => {
  let rol = null;

  async function accion(metodo, url, datos) {
    try {
      await pedir(metodo, url, datos);
      await cargar();
    } catch (e) {
      await cargar();
      $('contratos-estado').textContent = e.message;
    }
  }

  function tarjeta(o) {
    const div = crear('div', '', 'tarjeta');
    const titulo = crear('h3', o.titulo);
    titulo.append(crear('span', o.estado, `etiqueta ${o.estado}`));
    div.append(titulo);
    if (o.empresa) div.append(crear('div', `${o.empresa} (${o.tipo_empresa === 'tienda' ? 'tienda' : 'mensajería'}) · ${o.ciudad}`, 'nota'));
    div.append(
      crear('p', o.descripcion),
      crear('div', o.pago, 'pago'),
      crear('div', `${o.fecha} · ${o.zona || 'Cualquier zona'} · ${o.cupos} cupo(s)`, 'nota'),
    );
    return div;
  }

  function paraIndependiente(o) {
    const div = tarjeta(o);
    if (!o.mi_estado) {
      const mensaje = crear('input');
      mensaje.placeholder = 'Mensaje para la empresa (opcional)';
      mensaje.maxLength = 500;
      const b = boton('Postularme', () => accion('POST', `/api/ofertas/${o.id}/postular`, { mensaje: mensaje.value }));
      div.append(mensaje, crear('div', '', 'acciones'), b);
    } else {
      div.append(crear('span', `Tu postulación: ${o.mi_estado}`, `etiqueta ${o.mi_estado}`));
      if (o.mi_estado === 'aceptada') {
        div.append(crear('p', `🤝 Acuerdo confirmado. Contacta a ${o.contacto}: ${o.telefono} · ${o.correo}`));
      }
      if (o.mi_estado === 'pendiente') {
        div.append(boton('Retirar postulación', () => accion('PATCH', `/api/postulaciones/${o.postulacion_id}`, { estado: 'retirada' })));
      }
    }
    return div;
  }

  function paraEmpresa(o) {
    const div = tarjeta(o);
    const lista = crear('ul', '', 'lista');
    for (const p of o.postulaciones) {
      const li = crear('li');
      li.append(crear('b', p.nombre), crear('span', p.estado, `etiqueta ${p.estado}`));
      li.append(crear('div', `${p.vehiculo} · ${p.ciudad}`, 'nota'));
      if (p.mensaje) li.append(crear('div', `“${p.mensaje}”`, 'nota'));
      if (p.estado === 'aceptada') li.append(crear('div', `🤝 ${p.telefono} · ${p.correo}`));
      if (p.estado === 'pendiente') {
        const botones = crear('div', '', 'acciones');
        const responder = (estado) => () => accion('PATCH', `/api/postulaciones/${p.id}`, { estado });
        if (o.estado === 'abierta') botones.append(boton('✔ Aceptar', responder('aceptada')));
        botones.append(boton('✖ Rechazar', responder('rechazada')));
        li.append(botones);
      }
      lista.append(li);
    }
    if (!o.postulaciones.length) lista.append(crear('li', 'Todavía no hay postulados.', 'nota'));
    div.append(lista);
    if (o.estado === 'abierta') div.append(boton('Cerrar oferta', () => accion('PATCH', `/api/ofertas/${o.id}`, {})));
    return div;
  }

  async function cargar() {
    try {
      const ofertas = await pedir('GET', '/api/ofertas');
      $('contratos-estado').textContent = '';
      $('ofertas').replaceChildren(...ofertas.map(rol === 'admin' ? paraEmpresa : paraIndependiente));
      if (!ofertas.length) {
        $('ofertas').append(crear('div', rol === 'admin' ? 'No has publicado solicitudes.' : 'No hay ofertas disponibles por ahora.', 'tarjeta'));
      }
    } catch (e) {
      $('contratos-estado').textContent = e.message;
    }
  }

  function iniciar(usuario) {
    rol = usuario.rol;
    $('nueva-oferta').hidden = rol !== 'admin';
    formulario('form-oferta', async (datos, form) => {
      await pedir('POST', '/api/ofertas', datos);
      form.reset();
      $('nueva-oferta').open = false;
      await cargar();
    });
  }

  return { iniciar, mostrar: cargar };
})();
