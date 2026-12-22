'use strict';
// Acceso, menú según el tipo de cuenta y envío de la ubicación del mensajero.

const ZONAS = ['Norte', 'Sur', 'Oriente', 'Occidente'];

async function pedir(metodo, url, datos) {
  const conCuerpo = metodo !== 'GET';
  const r = await fetch(url, {
    method: metodo,
    headers: conCuerpo ? { 'Content-Type': 'application/json' } : {},
    body: conCuerpo ? JSON.stringify(datos || {}) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const salida = await r.json();
  if (!r.ok) throw new Error(salida.error || `HTTP ${r.status}`);
  return salida;
}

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

const VISTAS = {
  ruta: { nombre: 'Mi ruta', mostrar: () => mapa?.invalidateSize() },
  equipo: { nombre: 'Mis mensajeros', mostrar: () => Equipo.mostrar() },
  contratos: { nombre: 'Contratos', mostrar: () => Contratos.mostrar() },
  cuenta: { nombre: 'Mi cuenta', mostrar: () => {} },
};
const MENU = {
  admin: ['equipo', 'contratos', 'cuenta'],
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
  $('menu').replaceChildren(
    ...MENU[usuario.rol].map((v) => {
      const b = boton(VISTAS[v].nombre, () => irA(v));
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
    }),
  );
  $('compartir').hidden = usuario.rol !== 'mensajero';
  if (usuario.rol !== 'admin') cargarRuta(usuario);
  if (usuario.rol === 'admin') Equipo.iniciar();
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
const tipo = $('form-registro').elements.tipo;
tipo.onchange = () => {
  for (const el of $('form-registro').querySelectorAll('[data-solo]')) el.hidden = el.dataset.solo !== tipo.value;
  $('form-registro').elements.empresa.required = tipo.value === 'empresa';
};

const iniciarSesion = async () => entrar(await pedir('GET', '/api/yo'));
formulario('form-entrar', async (datos) => { await pedir('POST', '/api/entrar', datos); await iniciarSesion(); });
formulario('form-registro', async (datos) => { await pedir('POST', '/api/registro', datos); await iniciarSesion(); });
formulario('form-clave', async (datos, form) => {
  await pedir('POST', '/api/clave', datos);
  form.reset();
  form.querySelector('[role=alert]').textContent = 'Contraseña actualizada ✅';
});

iniciarSesion().catch(() => { $('acceso').hidden = false; });
