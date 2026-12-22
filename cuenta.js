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

const Ubicacion = (() => {
  let vigia = null;
  let reloj = null;
  let ultima = null;
  let pantalla = null;

  const decir = (t) => { $('compartir-estado').textContent = t; };

  async function enviar() {
    if (!ultima) return;
    const paradas = ruta?.paradas || [];
    try {
      await pedir('POST', '/api/posicion', {
        ...ultima, total: paradas.length, entregadas: paradas.filter((p) => p.entregada).length,
      });
      decir(`Compartiendo. Último envío: ${new Date().toLocaleTimeString('es-CO')}. Deja esta pantalla abierta.`);
    } catch (e) {
      decir(`No se pudo enviar: ${e.message}`);
    }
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
    $('compartir-activo').checked = false;
    decir(mensaje || 'Apagado: tu empresa no puede ver dónde estás.');
  }

  function empezar() {
    if (!navigator.geolocation) return detener('Este navegador no permite ubicación.');
    decir('Buscando tu ubicación…');
    vigia = navigator.geolocation.watchPosition(
      ({ coords }) => {
        const primera = !ultima;
        ultima = { lat: coords.latitude, lng: coords.longitude };
        if (primera) enviar();
      },
      (e) => (e.code === 1 ? detener('Permiso de ubicación denegado.') : decir('Sin señal de GPS, reintentando…')),
      { enableHighAccuracy: true },
    );
    reloj = setInterval(enviar, 10000);
    mantenerPantalla();
  }

  $('compartir-activo').onchange = async (e) => {
    if (e.target.checked) return empezar();
    detener();
    await pedir('DELETE', '/api/posicion').catch(() => decir('Apagado. No se pudo avisar al servidor.'));
  };
  document.addEventListener('visibilitychange', () => {
    if (vigia !== null && document.visibilityState === 'visible') mantenerPantalla();
  });

  return { detener };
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
        Ubicacion.detener();
        await pedir('DELETE', '/api/posicion').catch(() => {});
      }
      await pedir('POST', '/api/salir').catch(() => {});
      location.reload();
    }, 'salir'),
  );
  $('compartir').hidden = usuario.rol !== 'mensajero';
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
