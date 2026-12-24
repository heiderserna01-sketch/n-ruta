// Registro y administración de mensajeros. Usa la clave secreta, que nunca llega al navegador.
import { createClient } from 'npm:@supabase/supabase-js@2.121.0';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
// El correo se envía con Resend (secretos RESEND_API_KEY y CORREO_REMITENTE). SITIO_URL es la página pública de N-ruta.
const SITIO = (Deno.env.get('SITIO_URL') ?? 'https://heiderserna01-sketch.github.io/n-ruta/').replace(/\/?$/, '/');
// Las cuentas de la prueba automática (prueba-supabase.js) usan este dominio, que no existe: no se verifica ni recibe correos.
const DOMINIO_PRUEBAS = 'prueba-nruta.co';
// Versión (fecha) de privacidad.html: se guarda con cada autorización como prueba.
const POLITICA = '2026-12-24.2';
const ZONAS = ['Norte', 'Sur', 'Oriente', 'Occidente'];
const VEHICULOS = ['Moto', 'Carro', 'Bicicleta'];

class Fallo extends Error {
  constructor(public codigo: number, mensaje: string) {
    super(mensaje);
  }
}
function exigir(condicion: unknown, mensaje: string, codigo = 400): asserts condicion {
  if (!condicion) throw new Fallo(codigo, mensaje);
}
function texto(valor: unknown, nombre: string, max = 100) {
  const t = typeof valor === 'string' ? valor.trim() : '';
  exigir(t, `Falta: ${nombre}.`);
  exigir(t.length <= max, `${nombre}: máximo ${max} caracteres.`);
  return t;
}
// Números seguidos (12345, 98765): misma regla que errorClave en logic.js.
function consecutivos(c: string) {
  let corrida = 1;
  let sentido = 0;
  for (let i = 1; i < c.length; i++) {
    const paso = /\d/.test(c[i]) && /\d/.test(c[i - 1]) ? c.charCodeAt(i) - c.charCodeAt(i - 1) : 0;
    corrida = Math.abs(paso) === 1 && (paso === sentido || corrida === 1) ? corrida + 1 : 1;
    sentido = Math.abs(paso) === 1 ? paso : 0;
    if (corrida >= 5) return true;
  }
  return false;
}
function clave(valor: unknown) {
  exigir(typeof valor === 'string' && valor.length >= 8 && valor.length <= 72, 'La contraseña debe tener mínimo 8 caracteres.');
  exigir(!consecutivos(valor), 'La contraseña no puede tener números consecutivos como 12345 o 98765.');
  return valor;
}

async function correoLibre(correo: string) {
  const { data } = await admin.from('perfiles').select('id').eq('correo', correo).maybeSingle();
  exigir(!data, 'Ese correo ya está registrado.', 409);
}

// Verifica que el dominio del correo exista y pueda recibir mensajes. Si no se puede consultar, no bloquea el registro.
async function dominioRecibeCorreo(correo: string) {
  const dominio = correo.split('@')[1] ?? '';
  if (dominio === DOMINIO_PRUEBAS) return true;
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(dominio)) return false;
  try {
    const mx = await Deno.resolveDns(dominio, 'MX');
    // Un MX vacío (".") es la forma de declarar que el dominio no recibe correo.
    return mx.some((r) => r.exchange.replace(/\.$/, '') !== '');
  } catch (e) {
    if (!(e instanceof Deno.errors.NotFound)) return true;
  }
  try {
    return (await Deno.resolveDns(dominio, 'A')).length > 0; // sin MX, el correo va al servidor del dominio
  } catch (e) {
    return !(e instanceof Deno.errors.NotFound);
  }
}

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

async function enviarCorreo(para: string, asunto: string, titulo: string, cuerpo: string, boton: { texto: string; url: string }) {
  const llave = Deno.env.get('RESEND_API_KEY');
  const de = Deno.env.get('CORREO_REMITENTE');
  if (!llave || !de) return console.error('Correo sin configurar: faltan RESEND_API_KEY y CORREO_REMITENTE.');
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#10243f">
    <h2 style="color:#0b5fff">${esc(titulo)}</h2><p style="line-height:1.5">${esc(cuerpo)}</p>
    <p><a href="${esc(boton.url)}" style="display:inline-block;background:#0b5fff;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">${esc(boton.texto)}</a></p>
    <p style="color:#6b7a90;font-size:12px">N-ruta · Rutas para mensajeros</p></div>`;
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${llave}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: de, to: [para], subject: asunto, html }),
  });
  if (!r.ok) console.error('No se pudo enviar el correo:', r.status, await r.text());
}

// Un fallo del correo no debe deshacer una cuenta ya creada.
async function darBienvenida(correo: string, nombre: string) {
  if (correo.endsWith(`@${DOMINIO_PRUEBAS}`)) return;
  try {
    await enviarCorreo(correo, 'Bienvenido a N-ruta', `¡Hola, ${nombre}!`,
      'Tu cuenta en N-ruta está lista. Ya puedes organizar tus entregas, trazar la ruta más corta y llevar el control de tu día.',
      { texto: 'Abrir N-ruta', url: SITIO });
  } catch (e) {
    console.error(e);
  }
}

// Responde siempre lo mismo, exista o no la cuenta, para no revelar quién está registrado.
async function recuperar(d: Record<string, unknown>) {
  const correo = texto(d.correo, 'correo').toLowerCase();
  const { data: perfil } = await admin.from('perfiles').select('id, nombre, activo').eq('correo', correo).maybeSingle();
  if (!perfil?.activo || correo.endsWith(`@${DOMINIO_PRUEBAS}`)) return;
  // Un correo por minuto por cuenta: evita usarlo para llenar la bandeja de otra persona.
  const { data: u } = await admin.auth.admin.getUserById(perfil.id);
  const ultimo = u.user?.recovery_sent_at ? Date.parse(u.user.recovery_sent_at) : 0;
  if (Date.now() - ultimo < 60_000) return;
  const { data, error } = await admin.auth.admin.generateLink({ type: 'recovery', email: correo, options: { redirectTo: SITIO } });
  if (error || !data.properties?.action_link) return console.error(error);
  await enviarCorreo(correo, 'Restablece tu contraseña de N-ruta', 'Restablece tu contraseña',
    `Hola, ${perfil.nombre}. Recibimos una solicitud para cambiar tu contraseña. El enlace funciona una sola vez y vence en 1 hora. Si no fuiste tú, ignora este mensaje: tu contraseña no cambia.`,
    { texto: 'Elegir nueva contraseña', url: data.properties.action_link });
}

async function crearUsuario(d: Record<string, unknown>, rol: string, empresaId: number | null, ciudad: string) {
  const correo = texto(d.correo, 'correo').toLowerCase();
  exigir(/^[^\s@]+@[^\s@]+$/.test(correo), 'Escribe un correo válido.');
  await correoLibre(correo);
  exigir(await dominioRecibeCorreo(correo), 'Ese correo no existe o no puede recibir mensajes. Revísalo.');
  clave(d.clave);
  exigir(rol !== 'independiente' || VEHICULOS.includes(d.vehiculo as string), 'Falta: vehículo.');
  const perfil = {
    nombre: texto(d.nombre, 'nombre'),
    correo,
    telefono: texto(d.telefono, 'teléfono', 30),
    ciudad,
    vehiculo: VEHICULOS.includes(d.vehiculo as string) ? d.vehiculo : '',
    zona: ZONAS.includes(d.zona as string) ? d.zona : '',
    rol,
    empresa_id: empresaId,
  };
  // La autorización la marca la persona al registrarse; la app de Android anterior aún no la envía.
  const autorizo = rol !== 'mensajero' && d.autoriza === 'on';
  const { data, error } = await admin.auth.admin.createUser({
    email: correo, password: clave(d.clave), email_confirm: true,
    ...(autorizo ? { app_metadata: { politica: { version: POLITICA, fecha: new Date().toISOString() } } } : {}),
  });
  if (error) {
    exigir(error.code !== 'email_exists', 'Ese correo ya está registrado.', 409);
    throw new Fallo(400, 'No se pudo crear la cuenta. Revisa el correo y la contraseña.');
  }
  const r = await admin.from('perfiles').insert({ id: data.user.id, ...perfil });
  if (r.error) {
    await admin.auth.admin.deleteUser(data.user.id);
    throw r.error;
  }
  await darBienvenida(correo, perfil.nombre);
}

async function registrar(d: Record<string, unknown>) {
  exigir(['independiente', 'empresa'].includes(d.tipo as string), 'Elige el tipo de cuenta.');
  const ciudad = texto(d.ciudad, 'ciudad');
  if (d.tipo === 'independiente') return await crearUsuario(d, 'independiente', null, ciudad);
  // Todo se valida antes de crear la empresa, para no dejar una empresa sin dueño.
  const correo = texto(d.correo, 'correo').toLowerCase();
  await correoLibre(correo);
  exigir(['mensajeria', 'tienda'].includes(d.tipoEmpresa as string), 'Falta: tipo de negocio.');
  clave(d.clave);

  const { data, error } = await admin.from('empresas')
    .insert({ nombre: texto(d.empresa, 'nombre de la empresa'), tipo: d.tipoEmpresa, ciudad })
    .select('id').single();
  if (error) throw error;
  try {
    await crearUsuario(d, 'admin', data.id, ciudad);
  } catch (e) {
    await admin.from('empresas').delete().eq('id', data.id);
    throw e;
  }
}

async function jefeDe(req: Request) {
  const token = req.headers.get('Authorization')?.replace('Bearer ', '') ?? '';
  const { data } = await admin.auth.getUser(token);
  exigir(data.user, 'Inicia sesión.', 401);
  const { data: yo } = await admin.from('perfiles').select('*').eq('id', data.user.id).single();
  exigir(yo?.activo && yo.rol === 'admin', 'No tienes permiso.', 403);
  return yo;
}

// Solo el independiente borra su propia cuenta: la de un mensajero es de su empresa y la de una empresa arrastra a su equipo.
// Las tablas borran en cascada el perfil, las rutas, las entregas, los pendientes y las postulaciones.
async function eliminarCuenta(req: Request, d: Record<string, unknown>) {
  const token = req.headers.get('Authorization')?.replace('Bearer ', '') ?? '';
  const { data } = await admin.auth.getUser(token);
  exigir(data.user, 'Inicia sesión.', 401);
  const { data: yo } = await admin.from('perfiles').select('rol').eq('id', data.user.id).single();
  exigir(yo?.rol === 'independiente', 'Esta cuenta no se puede borrar desde la app.', 403);
  exigir(typeof d.clave === 'string' && d.clave, 'Escribe tu contraseña.');
  // Cliente aparte: iniciar sesión cambiaría las credenciales del cliente de administración.
  const verificador = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await verificador.auth.signInWithPassword({ email: data.user.email!, password: d.clave });
  exigir(!error, 'La contraseña no es correcta.', 403);
  const r = await admin.auth.admin.deleteUser(data.user.id);
  if (r.error) throw r.error;
}

async function editar(yo: { empresa_id: number }, d: Record<string, unknown>) {
  const { data: m } = await admin.from('perfiles').select('id')
    .eq('id', texto(d.id, 'mensajero')).eq('empresa_id', yo.empresa_id).eq('rol', 'mensajero').maybeSingle();
  exigir(m, 'Mensajero no encontrado.', 404);
  const cambios: Record<string, unknown> = {};
  if (d.zona !== undefined) {
    exigir(d.zona === '' || ZONAS.includes(d.zona as string), 'Zona no válida.');
    cambios.zona = d.zona;
  }
  if (d.activo !== undefined) cambios.activo = Boolean(d.activo);
  if (Object.keys(cambios).length) {
    const r = await admin.from('perfiles').update(cambios).eq('id', m.id);
    if (r.error) throw r.error;
  }
  const acceso: Record<string, unknown> = {};
  if (d.clave !== undefined) acceso.password = clave(d.clave);
  if (d.activo !== undefined) acceso.ban_duration = d.activo ? 'none' : '876000h';
  if (Object.keys(acceso).length) {
    const r = await admin.auth.admin.updateUserById(m.id, acceso);
    if (r.error) throw r.error;
  }
  if (d.activo === false) await admin.from('posiciones').delete().eq('usuario_id', m.id);
}

// ---- Super admin: gestión de cuentas de toda la plataforma ----
async function superDe(req: Request) {
  const token = req.headers.get('Authorization')?.replace('Bearer ', '') ?? '';
  const { data } = await admin.auth.getUser(token);
  exigir(data.user, 'Inicia sesión.', 401);
  const { data: yo } = await admin.from('perfiles').select('id, correo, activo').eq('id', data.user.id).single();
  const { data: permiso } = await admin.from('superadmins').select('usuario_id').eq('usuario_id', data.user.id).maybeSingle();
  exigir(yo?.activo && permiso, 'No tienes permiso.', 403);
  return yo;
}

// Ninguna acción recae sobre un super admin (ni sobre uno mismo): ese permiso solo se maneja desde la base.
async function cuentaAjena(id: unknown) {
  const uid = texto(id, 'cuenta');
  const { data: p } = await admin.from('perfiles').select('id, correo, rol').eq('id', uid).maybeSingle();
  exigir(p, 'Cuenta no encontrada.', 404);
  const { data: permiso } = await admin.from('superadmins').select('usuario_id').eq('usuario_id', uid).maybeSingle();
  exigir(!permiso, 'Las cuentas de super admin no se modifican desde la app.', 403);
  return p;
}

// Borrar no tiene vuelta atrás: se pide de nuevo la contraseña del super admin.
async function confirmarClave(correo: string, valor: unknown) {
  exigir(typeof valor === 'string' && valor, 'Escribe tu contraseña.');
  const verificador = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await verificador.auth.signInWithPassword({ email: correo, password: valor });
  exigir(!error, 'La contraseña no es correcta.', 403);
}

async function registrarAccion(actor: string, accion: string, objetivo: string) {
  const r = await admin.from('auditoria_plataforma').insert({ actor, accion, objetivo });
  if (r.error) console.error(r.error);
}

async function plataforma(req: Request, d: Record<string, unknown>) {
  const yo = await superDe(req);

  if (d.accion === 'plataforma-eliminar-empresa') {
    const id = Number(d.empresa);
    exigir(Number.isInteger(id), 'Empresa no válida.');
    const { data: e } = await admin.from('empresas').select('nombre').eq('id', id).maybeSingle();
    exigir(e, 'Empresa no encontrada.', 404);
    await confirmarClave(yo.correo, d.miClave);
    const r = await admin.rpc('eliminar_empresa', { p_empresa: id });
    if (r.error) throw r.error;
    return await registrarAccion(yo.correo, 'Eliminó la empresa', e.nombre);
  }

  const p = await cuentaAjena(d.id);

  if (d.accion === 'plataforma-eliminar') {
    exigir(p.rol !== 'admin', 'Para quitar a un administrador elimina su empresa.');
    await confirmarClave(yo.correo, d.miClave);
    const r = await admin.auth.admin.deleteUser(p.id);
    if (r.error) throw r.error;
    return await registrarAccion(yo.correo, 'Eliminó la cuenta', p.correo);
  }

  exigir(d.accion === 'plataforma-editar', 'No encontrado.', 404);
  // Todo se valida antes de cambiar algo.
  const cambios: Record<string, unknown> = {};
  if (d.nombre !== undefined) cambios.nombre = texto(d.nombre, 'nombre');
  if (d.telefono !== undefined) cambios.telefono = texto(d.telefono, 'teléfono', 30);
  if (d.ciudad !== undefined) cambios.ciudad = texto(d.ciudad, 'ciudad');
  if (d.activo !== undefined) cambios.activo = Boolean(d.activo);
  const acceso: Record<string, unknown> = {};
  if (d.clave !== undefined) acceso.password = clave(d.clave);
  if (d.activo !== undefined) acceso.ban_duration = d.activo ? 'none' : '876000h';
  if (Object.keys(acceso).length) {
    const r = await admin.auth.admin.updateUserById(p.id, acceso);
    if (r.error) throw r.error;
  }
  if (Object.keys(cambios).length) {
    const r = await admin.from('perfiles').update(cambios).eq('id', p.id);
    if (r.error) throw r.error;
  }
  if (d.activo === false) await admin.from('posiciones').delete().eq('usuario_id', p.id);
  const hecho = d.clave !== undefined ? 'Cambió la contraseña'
    : d.activo !== undefined ? (d.activo ? 'Reactivó la cuenta' : 'Desactivó la cuenta')
    : 'Editó los datos';
  await registrarAccion(yo.correo, hecho, p.correo);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const responder = (cuerpo: unknown, status = 200) => Response.json(cuerpo, { status, headers: CORS });
  try {
    exigir(req.method === 'POST', 'No encontrado.', 404);
    const d = await req.json();
    if (d.accion === 'registro') await registrar(d);
    else if (d.accion === 'recuperar') await recuperar(d);
    else if (d.accion === 'eliminar-cuenta') await eliminarCuenta(req, d);
    else if (d.accion === 'crear-mensajero') {
      const yo = await jefeDe(req);
      await crearUsuario(d, 'mensajero', yo.empresa_id, yo.ciudad);
    } else if (d.accion === 'editar-mensajero') await editar(await jefeDe(req), d);
    else if (String(d.accion).startsWith('plataforma-')) await plataforma(req, d);
    else throw new Fallo(404, 'No encontrado.');
    return responder({ ok: true });
  } catch (e) {
    if (!(e instanceof Fallo)) console.error(e);
    return responder({ error: e instanceof Fallo ? e.message : 'Error del servidor.' }, e instanceof Fallo ? e.codigo : 500);
  }
});
