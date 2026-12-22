'use strict';
// Acceso, menú según el tipo de cuenta y envío de la ubicación del mensajero.

const ZONAS = ['Norte', 'Sur', 'Oriente', 'Occidente'];

function formulario(id, enviar) {
  const form = $(id);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const aviso = form.querySelector('[role=alert]');
    const b = e.submitter;
    aviso.textContent = '';
    if (b) b.disabled = true;
    try {
      await enviar(Object.fromEntries(new FormData(form)), form);
    } catch (error) {
      aviso.textContent = error.message;
    } finally {
      if (b) b.disabled = false;
    }
  };
}

// Se enciende y apaga con el turno (turno.js): el mensajero no tiene interruptor.
const Ubicacion = (() => {
  let vigia = null;
  let reloj = null;
  let ultima = null;
  let pantalla = null;

  const decir = (t) => { $('ubicacion-estado').textContent = t; };

  async function enviar() {
    if (!ultima) return;
    const paradas = ruta?.paradas || [];
    try {
      await pedir('POST', '/api/posicion', {
        ...ultima, total: paradas.length, entregadas: paradas.filter((p) => p.entregada).length,
      });
      decir(`Ubicación activa. Último envío: ${new Date().toLocaleTimeString('es-CO')}`);
    } catch (e) {
      decir(`No se pudo enviar la ubicación: ${e.message}`);
    }
  }

  function recibir({ coords }) {
    const primera = !ultima;
    ultima = { lat: coords.latitude, lng: coords.longitude };
    if (primera) enviar();
  }

  async function mantenerPantalla() {
    try {
      pantalla = await navigator.wakeLock?.request('screen');
    } catch {
      /* el navegador no lo permite */
    }
  }

  function detener(mensaje) {
    if (vigia !== null) navigator.geolocation.clearWatch(vigia);
    clearInterval(reloj);
    pantalla?.release();
    vigia = reloj = ultima = pantalla = null;
    decir(mensaje || 'Fuera de turno tu empresa no ve dónde estás.');
  }

  function empezar() {
    if (vigia !== null) return;
    if (!navigator.geolocation) return decir('Este navegador no permite ubicación: usa otro para trabajar.');
    decir('Buscando tu ubicación…');
    vigia = navigator.geolocation.watchPosition(
      recibir,
      (e) => (e.code === 1
        ? detener('Permiso de ubicación denegado. Es obligatorio en tu turno: actívalo en los ajustes del navegador.')
        : decir('Sin señal de GPS, reintentando…')),
      { enableHighAccuracy: true },
    );
    reloj = setInterval(enviar, 10000);
    mantenerPantalla();
  }

  document.addEventListener('visibilitychange', () => {
    if (vigia === null) return;
    // Fuera de pantalla el GPS puede congelarse: no se reenvía una posición vieja como actual.
    if (document.hidden) return (ultima = null);
    mantenerPantalla();
    navigator.geolocation.getCurrentPosition(recibir, () => {}, { enableHighAccuracy: true });
  });

  return { empezar, detener };
})();

const ICONOS = { tablero: 'tablero', ruta: 'ruta', equipo: 'equipo', contratos: 'contrato', cuenta: 'cuenta' };
const VISTAS = {
  tablero: { nombre: 'Dashboard', mostrar: () => Tablero.mostrar() },
  ruta: { nombre: 'Mi ruta', mostrar: () => mapa?.invalidateSize() },
  equipo: { nombre: 'Mensajeros', mostrar: () => Equipo.mostrar() },
  contratos: { nombre: 'Contratos', mostrar: () => Contratos.mostrar() },
  cuenta: { nombre: 'Cuenta', mostrar: () => {} },
};
const MENU = {
  admin: ['tablero', 'equipo', 'contratos', 'cuenta'],
  independiente: ['ruta', 'contratos', 'cuenta'],
  mensajero: ['ruta', 'cuenta'],
};

function irA(vista) {
  for (const v of Object.keys(VISTAS)) $(`vista-${v}`).hidden = v !== vista;
  for (const b of $('menu').querySelectorAll('[data-vista]')) b.className = b.dataset.vista === vista ? 'activa' : '';
  VISTAS[vista].mostrar();
}

function entrar(usuario) {
  $('acceso').hidden = true;
  const etiquetas = { admin: usuario.empresa, mensajero: `${usuario.empresa}${usuario.zona ? ` · Zona ${usuario.zona}` : ''}`, independiente: 'Independiente' };
  $('quien').textContent = `${usuario.nombre} · ${etiquetas[usuario.rol]}`;
  $('menu').hidden = false;
  document.body.classList.add('dentro');
  $('menu').replaceChildren(
    ...MENU[usuario.rol].map((v) => {
      const b = boton(VISTAS[v].nombre, () => irA(v), ICONOS[v]);
      b.dataset.vista = v;
      return b;
    }),
    boton('Salir', async () => {
      if (usuario.rol === 'mensajero') {
        if (Turno.abierto()) return alert('Tienes un turno abierto. Marca la salida al cumplirlo o pide a tu empresa que lo cierre.');
        Ubicacion.detener();
        await pedir('DELETE', '/api/posicion').catch(() => {});
      }
      await pedir('POST', '/api/salir').catch(() => {});
      location.reload();
    }, 'salir'),
  );
  if (usuario.rol === 'mensajero') Turno.iniciar(usuario);
  if (usuario.rol !== 'admin') cargarRuta(usuario);
  if (usuario.rol === 'admin') { Equipo.iniciar(); Tablero.iniciar(); }
  Historial.iniciar(usuario);
  if (usuario.rol !== 'mensajero') Contratos.iniciar(usuario);
  irA(MENU[usuario.rol][0]);
}

for (const s of document.querySelectorAll('[data-zonas]')) {
  s.append(new Option(s.dataset.zonas, ''), ...ZONAS.map((z) => new Option(z, z)));
}
for (const b of document.querySelectorAll('[data-ver]')) {
  b.onclick = () => {
    for (const id of ['form-entrar', 'form-registro']) $(id).hidden = id !== b.dataset.ver;
  };
}
// Botón de ojo para ver la contraseña que se está escribiendo.
for (const campo of document.querySelectorAll('input[type="password"]')) {
  const caja = crear('span', '', 'clave');
  const mostrar = (si) => {
    campo.type = si ? 'text' : 'password';
    ver.replaceChildren(icono(si ? 'ojo-no' : 'ojo'));
    ver.setAttribute('aria-label', si ? 'Ocultar contraseña' : 'Ver contraseña');
  };
  const ver = boton('', () => mostrar(campo.type === 'password'), 'ojo', 'ver-clave', 'Ver contraseña');
  campo.replaceWith(caja);
  caja.append(campo, ver);
  // Al enviar o limpiar vuelve a quedar oculta.
  campo.form.addEventListener('submit', () => mostrar(false));
  campo.form.addEventListener('reset', () => mostrar(false));
}
$('form-registro').addEventListener('change', (e) => {
  if (e.target.name !== 'tipo') return;
  for (const el of $('form-registro').querySelectorAll('[data-solo]')) el.hidden = el.dataset.solo !== e.target.value;
  $('form-registro').elements.empresa.required = e.target.value === 'empresa';
});

// Modo claro u oscuro: sigue al sistema hasta que la persona elija.
const oscuroDelSistema = matchMedia('(prefers-color-scheme: dark)');
const temaGuardado = () => { try { return localStorage.getItem('n-ruta:tema'); } catch { return null; } };
const aplicarTema = (t) => { document.documentElement.dataset.tema = t; };
aplicarTema(temaGuardado() || (oscuroDelSistema.matches ? 'oscuro' : 'claro'));
$('tema').onclick = () => {
  const t = document.documentElement.dataset.tema === 'oscuro' ? 'claro' : 'oscuro';
  aplicarTema(t);
  try { localStorage.setItem('n-ruta:tema', t); } catch { /* no se recuerda */ }
};

// En celular el panel se agranda o reduce tocando o arrastrando su borde superior.
for (const asa of document.querySelectorAll('.asa')) {
  const panel = asa.parentElement;
  const alturas = ['bajo', 'medio', 'alto'];
  let inicio = null;
  let arrastrado = false;
  const cambiarAltura = (paso) => {
    const i = alturas.indexOf(panel.dataset.alto || 'medio') + paso;
    panel.dataset.alto = alturas[Math.max(0, Math.min(2, i))];
  };
  asa.onpointerdown = (e) => { inicio = e.clientY; arrastrado = false; asa.setPointerCapture(e.pointerId); };
  asa.onpointerup = (e) => {
    const d = inicio - e.clientY;
    if (inicio !== null && Math.abs(d) > 30) { arrastrado = true; cambiarAltura(Math.sign(d)); }
    inicio = null;
  };
  asa.onclick = () => {
    if (!arrastrado) panel.dataset.alto = panel.dataset.alto === 'alto' ? 'bajo' : 'alto';
    arrastrado = false;
  };
}

const iniciarSesion = async () => entrar(await pedir('GET', '/api/yo'));
formulario('form-entrar', async (datos) => { await pedir('POST', '/api/entrar', datos); await iniciarSesion(); });
formulario('form-registro', async (datos) => { await pedir('POST', '/api/registro', datos); await iniciarSesion(); });
formulario('form-clave', async (datos, form) => {
  await pedir('POST', '/api/clave', datos);
  form.reset();
  form.querySelector('[role=alert]').textContent = 'Contraseña actualizada ✅';
});

iniciarSesion().catch(() => { $('acceso').hidden = false; });
