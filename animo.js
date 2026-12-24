'use strict';
// Mensajes de ánimo para quien está en la calle: al avanzar en la ruta y, de vez en cuando, mientras trabaja.

const Animo = (() => {
  const CADA = 40 * 60000; // aviso periódico, si hace rato que no sale otro mensaje
  const VISIBLE = 9000;
  let usuario = null;
  let ultimo = 0;
  let reloj = null;

  const avance = () => {
    const paradas = ruta?.paradas || [];
    return { total: paradas.length, hechas: paradas.filter((p) => p.entregada).length };
  };

  function mostrar(texto) {
    const caja = $('animo');
    ultimo = Date.now();
    caja.replaceChildren(crear('span', texto), boton('', () => { caja.hidden = true; }, 'cerrar', 'cerrar-animo', 'Cerrar mensaje'));
    // Durante el guiado sale debajo de la indicación de giro, para no taparla.
    const guia = $('navegacion').hidden ? null : document.querySelector('.nav-guia');
    caja.style.top = guia ? `${guia.getBoundingClientRect().bottom + 8}px` : '';
    caja.hidden = false;
    clearTimeout(reloj);
    reloj = setTimeout(() => { caja.hidden = true; }, VISIBLE);
  }

  function decir(evento) {
    if (!usuario) return;
    const texto = NR.mensajeAnimo(evento, { nombre: usuario.nombre, ...avance() });
    if (texto) mostrar(texto);
  }

  function iniciar(u) {
    if (u.rol === 'admin') return;
    usuario = u;
    // Aviso periódico solo si está trabajando: con la app en pantalla, en su ruta y con entregas por hacer.
    setInterval(() => {
      const trabajando = !document.hidden && !$('vista-ruta').hidden && (u.rol !== 'mensajero' || Turno.abierto());
      if (trabajando && Date.now() - ultimo >= CADA) decir('tiempo');
    }, 60000);
  }

  return { iniciar, entrega: () => decir('entrega') };
})();
