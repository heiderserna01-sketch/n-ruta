'use strict';
// Acceso, menú según el tipo de cuenta y envío de la ubicación del mensajero.

const ZONAS = ['Norte', 'Sur', 'Oriente', 'Occidente'];
const FORMULARIOS = ['form-entrar', 'form-registro', 'form-olvido', 'form-nueva'];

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
  let deseada = false; // hay turno abierto
  let ocupada = false;
  let llave = null; // para el servicio de Android; se reutiliza durante el turno
  let reintento = 0;
  let enFondo = false; // el servicio de Android está enviando

  // El aviso del turno dice la verdad sobre lo que pasa al salir de la app.
  const avisoWeb = $('turno-abierto-aviso').textContent;
  const avisar = (fondo) => {
    enFondo = fondo;
    $('turno-abierto-aviso').textContent = fondo
      ? `Puedes apagar la pantalla o usar Waze: la ubicación sigue activa mientras ${Nativo.ios ? 'no cierres N-ruta deslizándola' : 'veas el aviso de N-ruta en las notificaciones'}.`
      : avisoWeb;
  };

  const decir = (t) => { $('ubicacion-estado').textContent = t; };
  const avance = () => {
    const paradas = ruta?.paradas || [];
    return { total: paradas.length, entregadas: paradas.filter((p) => p.entregada).length };
  };

  async function enviar() {
    if (!ultima) return;
    try {
      await pedir('POST', '/api/posicion', { ...ultima, ...avance() });
      decir(`Ubicación activa. Último envío: ${new Date().toLocaleTimeString('es-CO', { timeZone: 'America/Bogota' })}`);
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
    deseada = false;
    llave = null;
    reintento = 0;
    avisar(false);
    Nativo.rastreo?.detener().catch(() => {});
    detenerWeb(mensaje);
  }

  function detenerWeb(mensaje) {
    if (vigia !== null) navigator.geolocation.clearWatch(vigia);
    clearInterval(reloj);
    pantalla?.release();
    vigia = reloj = ultima = pantalla = null;
    decir(mensaje || 'Fuera de turno tu empresa no ve dónde estás.');
  }

  // En la app: el envío nativo sigue enviando con la pantalla apagada o con Waze al frente.
  async function empezarEnApp() {
    if (ocupada) return;
    ocupada = true;
    try {
      let estado = await Nativo.rastreo.estado();
      if (!estado.activo) {
        // Si falló (sin permiso o sin servidor) se reintenta cada minuto, no cada 10 s.
        if (Date.now() < reintento) return;
        reintento = Date.now() + 60000;
        llave ||= await resultado(sb.rpc('crear_llave_rastreo'));
        if (!deseada) return;
        await Nativo.rastreo.iniciar({
          url: NR_CONFIG.supabaseUrl, apikey: NR_CONFIG.supabaseKey, llave, ...avance(),
        });
        estado = await Nativo.rastreo.estado();
      }
      if (!deseada) return Nativo.rastreo.detener();
      await Nativo.rastreo.actualizar(avance());
      avisar(true);
      detenerWeb(estado.error
        || (estado.ultimoEnvio
          ? `Ubicación activa. Último envío: ${new Date(estado.ultimoEnvio).toLocaleTimeString('es-CO', { timeZone: 'America/Bogota' })}`
          : 'Buscando tu ubicación…'));
    } catch (e) {
      // Sin servidor o sin permiso: al menos se envía mientras la app esté en pantalla.
      avisar(false);
      if (deseada) empezarWeb();
    } finally {
      ocupada = false;
    }
  }

  function empezar() {
    deseada = true;
    if (Nativo.app) empezarEnApp();
    else empezarWeb();
  }

  // El texto de la app se refresca más seguido que el turno.
  if (Nativo.app) setInterval(() => { if (deseada && !document.hidden) empezarEnApp(); }, 10000);

  function empezarWeb() {
    if (vigia !== null) return;
    if (!navigator.geolocation) return decir('Este navegador no permite ubicación: usa otro para trabajar.');
    decir('Buscando tu ubicación…');
    vigia = navigator.geolocation.watchPosition(
      recibir,
      (e) => (e.code === 1
        ? detener(`Permiso de ubicación denegado. Es obligatorio en tu turno: actívalo en los ajustes del ${Nativo.app ? 'celular' : 'navegador'}.`)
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

  return { empezar, detener, enSegundoPlano: () => enFondo };
})();

// Usuario con la sesión abierta (lo necesita el botón de cerrar sesión).
const Sesion = (() => {
  let actual = null;
  return { guardar: (u) => { actual = u; }, usuario: () => actual };
})();

const ICONOS = { todas: 'equipo', progreso: 'tablero', tablero: 'tablero', historial: 'tablero', ruta: 'ruta', equipo: 'equipo', contratos: 'contrato', cuenta: 'cuenta' };
const VISTAS = {
  tablero: { nombre: 'Dashboard', mostrar: () => Tablero.mostrar() },
  ruta: { nombre: 'Mi ruta', mostrar: () => mapa?.invalidateSize() },
  progreso: { nombre: 'Mi progreso', mostrar: () => Progreso.mostrar() },
  todas: { nombre: 'Plataforma', mostrar: () => Plataforma.mostrar() },
  equipo: { nombre: 'Mensajeros', mostrar: () => Equipo.mostrar() },
  contratos: { nombre: 'Contratos', mostrar: () => Contratos.mostrar() },
  historial: { nombre: 'Historial', mostrar: () => MiHistorial.mostrar() },
  cuenta: { nombre: 'Cuenta', mostrar: () => {} },
};
const MENU = {
  admin: ['tablero', 'equipo', 'contratos', 'cuenta'],
  independiente: ['ruta', 'progreso', 'contratos', 'cuenta'],
  mensajero: ['ruta', 'historial', 'cuenta'],
};

function irA(vista) {
  for (const v of Object.keys(VISTAS)) $(`vista-${v}`).hidden = v !== vista;
  for (const b of $('menu').querySelectorAll('[data-vista]')) b.className = b.dataset.vista === vista ? 'activa' : '';
  VISTAS[vista].mostrar();
}

async function cerrarSesion() {
  const usuario = Sesion.usuario();
  if (usuario?.rol === 'mensajero') {
    if (Turno.abierto()) return alert('Tienes un turno abierto. Marca tu salida o pide a tu empresa que lo cierre.');
    Ubicacion.detener();
    await pedir('DELETE', '/api/posicion').catch(() => {});
  }
  await pedir('POST', '/api/salir').catch(() => {});
  location.reload();
}

function entrar(usuario) {
  Sesion.guardar(usuario);
  $('acceso').hidden = true;
  const etiquetas = { admin: usuario.empresa, mensajero: `${usuario.empresa}${usuario.zona ? ` · Zona ${usuario.zona}` : ''}`, independiente: 'Independiente' };
  $('quien').textContent = usuario.rol === 'mensajero' ? `${usuario.nombre} - ${usuario.empresa}` : `${usuario.nombre} · ${etiquetas[usuario.rol]}`;
  $('menu').hidden = false;
  document.body.classList.add('dentro');
  // El super admin (permiso dado desde la base) ve además todas las cuentas, y empieza ahí.
  const vistas = usuario.superadmin ? ['todas', ...MENU[usuario.rol]] : MENU[usuario.rol];
  $('menu').replaceChildren(
    ...vistas.map((v) => {
      const b = boton(VISTAS[v].nombre, () => irA(v), ICONOS[v]);
      b.dataset.vista = v;
      return b;
    }),
    boton('Salir', cerrarSesion, 'salir'),
  );
  $('cerrar-sesion').onclick = cerrarSesion;
  $('cuenta-quien').textContent = $('quien').textContent;
  if ($('form-borrar')) $('form-borrar').hidden = usuario.rol !== 'independiente';
  RutaViva.iniciar(usuario);
  if (usuario.rol === 'mensajero') Turno.iniciar(usuario);
  if (usuario.rol !== 'admin') cargarRuta(usuario);
  if (usuario.rol === 'admin') { Equipo.iniciar(); Tablero.iniciar(); RutasVivas.iniciar(); }
  if (usuario.rol === 'independiente') Progreso.iniciar();
  Animo.iniciar(usuario);
  Historial.iniciar(usuario);
  if (usuario.rol !== 'mensajero') Contratos.iniciar(usuario);
  if (usuario.superadmin) Plataforma.iniciar();
  irA(vistas[0]);
}

for (const s of document.querySelectorAll('[data-zonas]')) {
  s.append(new Option(s.dataset.zonas, ''), ...ZONAS.map((z) => new Option(z, z)));
}
for (const b of document.querySelectorAll('[data-ver]')) {
  b.onclick = () => {
    for (const id of FORMULARIOS) $(id).hidden = id !== b.dataset.ver;
    for (const a of document.querySelectorAll('[role=alert]')) a.textContent = '';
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
  soloDelTipo(e.target.value);
});
// Los campos del otro tipo de cuenta se ocultan y dejan de ser obligatorios (si no, el formulario no se podría enviar).
function soloDelTipo(tipo) {
  for (const el of $('form-registro').querySelectorAll('[data-solo]')) {
    el.hidden = el.dataset.solo !== tipo;
    for (const campo of el.querySelectorAll('input, select')) campo.required = !el.hidden;
  }
}
soloDelTipo('independiente');

// Tema automático: claro de día y oscuro desde las 7 pm hasta las 6 am.
// Si la persona lo cambia a mano, se respeta hasta que llegue el siguiente cambio (7 pm o 6 am).
const periodoActual = () => { const h = NR.horaBogota(Date.now()); return h >= 19 || h < 6 ? 'noche' : 'dia'; };
const temaDelPeriodo = () => (periodoActual() === 'noche' ? 'oscuro' : 'claro');
const aplicarTema = (t) => {
  document.documentElement.dataset.tema = t;
  Nativo.barras(t === 'oscuro');
};
function temaInicial() {
  try {
    const manual = JSON.parse(localStorage.getItem('n-ruta:tema-manual'));
    if (manual && manual.periodo === periodoActual()) return manual.tema;
  } catch { /* sin elección guardada */ }
  return temaDelPeriodo();
}
aplicarTema(temaInicial());
$('tema').onclick = () => {
  const t = document.documentElement.dataset.tema === 'oscuro' ? 'claro' : 'oscuro';
  aplicarTema(t);
  try { localStorage.setItem('n-ruta:tema-manual', JSON.stringify({ tema: t, periodo: periodoActual() })); } catch { /* no se recuerda */ }
};
// Revisa cada minuto (y al volver a la app) para cambiar solo al llegar la noche o el día.
let periodoAplicado = periodoActual();
const revisarPeriodo = () => {
  if (periodoActual() === periodoAplicado) return;
  periodoAplicado = periodoActual();
  aplicarTema(temaDelPeriodo());
};
setInterval(revisarPeriodo, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) revisarPeriodo(); });

// En celular el mapa es una franja pequeña; este botón lo agranda para mirar la ruta y lo vuelve a reducir.
for (const b of document.querySelectorAll('.mapa-tam')) {
  b.onclick = () => {
    const grande = b.closest('.dos-columnas').classList.toggle('mapa-grande');
    b.textContent = grande ? 'Reducir mapa' : 'Agrandar mapa';
    b.setAttribute('aria-expanded', String(grande));
    setTimeout(() => window.dispatchEvent(new Event('resize')), 300); // Leaflet reajusta el mapa a su nuevo tamaño
  };
}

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
formulario('form-olvido', async (datos, form) => {
  await pedir('POST', '/api/recuperar', datos);
  form.querySelector('[role=alert]').textContent = 'Si ese correo está registrado, te enviamos un enlace. Revisa también el spam; el enlace vence en 1 hora.';
});
formulario('form-nueva', async (datos) => {
  await pedir('POST', '/api/nueva-clave', datos);
  history.replaceState(null, '', location.pathname + location.search);
  await iniciarSesion();
});
formulario('form-clave', async (datos, form) => {
  await pedir('POST', '/api/clave', datos);
  form.reset();
  form.querySelector('[role=alert]').textContent = 'Contraseña actualizada ✅';
});

// La página guardada por el navegador puede ser la anterior y no traer todavía este formulario.
if ($('form-borrar')) formulario('form-borrar', async (datos) => {
  if (!confirm('¿Borrar tu cuenta y todo tu historial? No se puede deshacer.')) return;
  const { id } = Sesion.usuario();
  await pedir('POST', '/api/eliminar-cuenta', datos);
  try { localStorage.removeItem(`n-ruta:${id}`); } catch { /* sin almacenamiento */ }
  location.reload();
});

// Con el enlace del correo no se entra directo: primero se elige la contraseña nueva.
function mostrarAcceso(formulario) {
  $('acceso').hidden = false;
  for (const id of FORMULARIOS) $(id).hidden = id !== formulario;
}
if (ENLACE_CLAVE.recuperando) {
  sb.auth.getSession().then(({ data }) => mostrarAcceso(data.session ? 'form-nueva' : 'form-olvido'));
} else {
  iniciarSesion().catch(() => {
    if (ENLACE_CLAVE.vencido) {
      mostrarAcceso('form-olvido');
      $('form-olvido').querySelector('[role=alert]').textContent = 'Ese enlace ya se usó o venció. Pide uno nuevo.';
      history.replaceState(null, '', location.pathname + location.search);
    } else $('acceso').hidden = false;
  });
}
