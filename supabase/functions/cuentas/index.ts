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
function clave(valor: unknown) {
  exigir(typeof valor === 'string' && valor.length >= 8 && valor.length <= 72, 'La contraseña debe tener mínimo 8 caracteres.');
  return valor;
}

async function crearUsuario(d: Record<string, unknown>, rol: string, empresaId: number | null, ciudad: string) {
  const correo = texto(d.correo, 'correo').toLowerCase();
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
  const { data, error } = await admin.auth.admin.createUser({ email: correo, password: clave(d.clave), email_confirm: true });
  if (error) {
    exigir(error.code !== 'email_exists', 'Ese correo ya está registrado.', 409);
    throw new Fallo(400, 'No se pudo crear la cuenta. Revisa el correo y la contraseña.');
  }
  const r = await admin.from('perfiles').insert({ id: data.user.id, ...perfil });
  if (r.error) {
    await admin.auth.admin.deleteUser(data.user.id);
    throw r.error;
  }
}

async function registrar(d: Record<string, unknown>) {
  exigir(['independiente', 'empresa'].includes(d.tipo as string), 'Elige el tipo de cuenta.');
  const ciudad = texto(d.ciudad, 'ciudad');
  if (d.tipo === 'independiente') return await crearUsuario(d, 'independiente', null, ciudad);

  const { data, error } = await admin.from('empresas')
    .insert({ nombre: texto(d.empresa, 'nombre de la empresa'), tipo: d.tipoEmpresa === 'tienda' ? 'tienda' : 'mensajeria', ciudad })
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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const responder = (cuerpo: unknown, status = 200) => Response.json(cuerpo, { status, headers: CORS });
  try {
    exigir(req.method === 'POST', 'No encontrado.', 404);
    const d = await req.json();
    if (d.accion === 'registro') await registrar(d);
    else if (d.accion === 'crear-mensajero') {
      const yo = await jefeDe(req);
      await crearUsuario(d, 'mensajero', yo.empresa_id, yo.ciudad);
    } else if (d.accion === 'editar-mensajero') await editar(await jefeDe(req), d);
    else throw new Fallo(404, 'No encontrado.');
    return responder({ ok: true });
  } catch (e) {
    if (!(e instanceof Fallo)) console.error(e);
    return responder({ error: e instanceof Fallo ? e.message : 'Error del servidor.' }, e instanceof Fallo ? e.codigo : 500);
  }
});
