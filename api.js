// Rutas de la API: cuentas, equipo, ubicación en tiempo real y contratos.
const crypto = require('crypto');

const ZONAS = ['Norte', 'Sur', 'Oriente', 'Occidente'];
const VEHICULOS = ['Moto', 'Carro', 'Bicicleta'];
const DURACION = 1000 * 60 * 60 * 12; // una jornada

class Fallo extends Error {
  constructor(codigo, mensaje) {
    super(mensaje);
    this.codigo = codigo;
  }
}
const exigir = (condicion, mensaje, codigo = 400) => {
  if (!condicion) throw new Fallo(codigo, mensaje);
};

function texto(valor, nombre, { max = 100, opcional = false } = {}) {
  const t = typeof valor === 'string' ? valor.trim() : '';
  exigir(t || opcional, `Falta: ${nombre}.`);
  exigir(t.length <= max, `${nombre}: máximo ${max} caracteres.`);
  return t;
}

function clave(valor) {
  exigir(typeof valor === 'string' && valor.length >= 8 && valor.length <= 100, 'La contraseña debe tener mínimo 8 caracteres.');
  const sal = crypto.randomBytes(16);
  return `${sal.toString('hex')}:${crypto.scryptSync(valor, sal, 32).toString('hex')}`;
}

function claveCorrecta(valor, guardada) {
  const [sal, hash] = guardada.split(':');
  const prueba = crypto.scryptSync(String(valor), Buffer.from(sal, 'hex'), 32);
  return crypto.timingSafeEqual(prueba, Buffer.from(hash, 'hex'));
}

const resumen = (t) => crypto.createHash('sha256').update(t).digest('hex');

module.exports = function crearApi(db) {
  const uno = (sql, ...p) => db.prepare(sql).get(...p);
  const todos = (sql, ...p) => db.prepare(sql).all(...p);
  const hacer = (sql, ...p) => db.prepare(sql).run(...p);

  const oyentes = new Map(); // empresa_id -> conexiones abiertas del administrador
  const intentos = new Map(); // correo -> fallos recientes al entrar

  function avisar(empresaId, datos) {
    for (const o of oyentes.get(empresaId) || []) {
      if (!usuarioDe(o.req)) o.res.end();
      else o.res.write(`data: ${JSON.stringify(datos)}\n\n`);
    }
  }

  function tokenDe(req) {
    return /(?:^|;\s*)sesion=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
  }

  function usuarioDe(req) {
    const t = tokenDe(req);
    if (!t) return null;
    return uno(
      `SELECT u.*, e.nombre AS empresa, e.tipo AS tipo_empresa FROM sesiones s
       JOIN usuarios u ON u.id = s.usuario_id LEFT JOIN empresas e ON e.id = u.empresa_id
       WHERE s.token = ? AND s.expira > ? AND u.activo = 1`,
      resumen(t), Date.now()) || null;
  }

  function cookie(req, valor, segundos) {
    const segura = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    return `sesion=${valor}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${segundos}${segura}`;
  }

  function abrirSesion(req, res, usuarioId) {
    const t = crypto.randomBytes(32).toString('hex');
    hacer('DELETE FROM sesiones WHERE expira < ?', Date.now());
    hacer('INSERT INTO sesiones VALUES (?, ?, ?)', resumen(t), usuarioId, Date.now() + DURACION);
    res.setHeader('Set-Cookie', cookie(req, t, DURACION / 1000));
  }

  function nuevoUsuario(d, rol, empresaId, ciudad) {
    const correo = texto(d.correo, 'correo').toLowerCase();
    exigir(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo), 'El correo no es válido.');
    exigir(!uno('SELECT 1 FROM usuarios WHERE correo = ?', correo), 'Ese correo ya está registrado.', 409);
    const vehiculo = VEHICULOS.includes(d.vehiculo) ? d.vehiculo : '';
    const zona = ZONAS.includes(d.zona) ? d.zona : '';
    return Number(hacer(
      `INSERT INTO usuarios (nombre, correo, telefono, ciudad, vehiculo, clave, rol, empresa_id, zona)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      texto(d.nombre, 'nombre'), correo, texto(d.telefono, 'teléfono', { max: 30 }), ciudad,
      vehiculo, clave(d.clave), rol, empresaId, zona).lastInsertRowid);
  }

  const publico = (u) => ({
    id: u.id, nombre: u.nombre, correo: u.correo, rol: u.rol, ciudad: u.ciudad,
    zona: u.zona, empresa: u.empresa || '',
  });

  const rutas = [];
  const ruta = (metodo, patron, roles, accion) => rutas.push({ metodo, patron, roles, accion });

  // ---------- Cuentas ----------
  ruta('POST', /^\/api\/registro$/, null, ({ req, res, datos }) => {
    exigir(['independiente', 'empresa'].includes(datos.tipo), 'Elige el tipo de cuenta.');
    const ciudad = texto(datos.ciudad, 'ciudad');
    db.exec('BEGIN');
    try {
      let empresaId = null;
      if (datos.tipo === 'empresa') {
        const tipo = datos.tipoEmpresa === 'tienda' ? 'tienda' : 'mensajeria';
        empresaId = Number(hacer('INSERT INTO empresas (nombre, tipo, ciudad) VALUES (?, ?, ?)',
          texto(datos.empresa, 'nombre de la empresa'), tipo, ciudad).lastInsertRowid);
      }
      const id = nuevoUsuario(datos, empresaId ? 'admin' : 'independiente', empresaId, ciudad);
      db.exec('COMMIT');
      abrirSesion(req, res, id);
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  });

  ruta('POST', /^\/api\/entrar$/, null, ({ req, res, datos }) => {
    const correo = texto(datos.correo, 'correo').toLowerCase();
    const fallos = (intentos.get(correo) || []).filter((t) => t > Date.now() - 600000);
    exigir(fallos.length < 5, 'Demasiados intentos. Espera 10 minutos.', 429);
    const u = uno('SELECT * FROM usuarios WHERE correo = ? AND activo = 1', correo);
    if (!u || !claveCorrecta(datos.clave, u.clave)) {
      intentos.set(correo, [...fallos, Date.now()]);
      throw new Fallo(401, 'Correo o contraseña incorrectos.');
    }
    intentos.delete(correo);
    abrirSesion(req, res, u.id);
  });

  ruta('POST', /^\/api\/salir$/, null, ({ req, res }) => {
    const t = tokenDe(req);
    if (t) hacer('DELETE FROM sesiones WHERE token = ?', resumen(t));
    res.setHeader('Set-Cookie', cookie(req, '', 0));
  });

  ruta('GET', /^\/api\/yo$/, [], ({ yo }) => publico(yo));

  ruta('POST', /^\/api\/clave$/, [], ({ yo, datos }) => {
    exigir(claveCorrecta(datos.actual, yo.clave), 'La contraseña actual no es correcta.');
    hacer('UPDATE usuarios SET clave = ? WHERE id = ?', clave(datos.nueva), yo.id);
  });

  // ---------- Equipo ----------
  ruta('GET', /^\/api\/mensajeros$/, ['admin'], ({ yo }) => todos(
    `SELECT u.id, u.nombre, u.correo, u.telefono, u.vehiculo, u.zona, u.activo,
            p.lat, p.lng, p.total, p.entregadas, p.actualizado
     FROM usuarios u LEFT JOIN posiciones p ON p.usuario_id = u.id
     WHERE u.empresa_id = ? AND u.rol = 'mensajero' ORDER BY u.activo DESC, u.nombre`,
    yo.empresa_id));

  ruta('POST', /^\/api\/mensajeros$/, ['admin'], ({ yo, datos }) => {
    nuevoUsuario(datos, 'mensajero', yo.empresa_id, yo.ciudad);
    avisar(yo.empresa_id, { cambio: true });
  });

  ruta('PATCH', /^\/api\/mensajeros\/(\d+)$/, ['admin'], ({ yo, datos, id }) => {
    const m = uno("SELECT * FROM usuarios WHERE id = ? AND empresa_id = ? AND rol = 'mensajero'", id, yo.empresa_id);
    exigir(m, 'Mensajero no encontrado.', 404);
    if (datos.zona !== undefined) {
      exigir(datos.zona === '' || ZONAS.includes(datos.zona), 'Zona no válida.');
      hacer('UPDATE usuarios SET zona = ? WHERE id = ?', datos.zona, id);
    }
    if (datos.clave !== undefined) {
      hacer('UPDATE usuarios SET clave = ? WHERE id = ?', clave(datos.clave), id);
      hacer('DELETE FROM sesiones WHERE usuario_id = ?', id);
    }
    if (datos.activo !== undefined) {
      hacer('UPDATE usuarios SET activo = ? WHERE id = ?', datos.activo ? 1 : 0, id);
      if (!datos.activo) {
        hacer('DELETE FROM sesiones WHERE usuario_id = ?', id);
        hacer('DELETE FROM posiciones WHERE usuario_id = ?', id);
      }
    }
    avisar(yo.empresa_id, { cambio: true });
  });

  // ---------- Ubicación en tiempo real ----------
  ruta('POST', /^\/api\/posicion$/, ['mensajero'], ({ yo, datos }) => {
    const { lat, lng } = datos;
    exigir(Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lng) && Math.abs(lng) <= 180, 'Ubicación no válida.');
    const total = Number.isInteger(datos.total) ? Math.max(0, Math.min(datos.total, 500)) : 0;
    const entregadas = Number.isInteger(datos.entregadas) ? Math.max(0, Math.min(datos.entregadas, total)) : 0;
    const posicion = { lat, lng, total, entregadas, actualizado: Date.now() };
    hacer('INSERT OR REPLACE INTO posiciones VALUES (?, ?, ?, ?, ?, ?)',
      yo.id, lat, lng, total, entregadas, posicion.actualizado);
    avisar(yo.empresa_id, { id: yo.id, ...posicion });
  });

  ruta('DELETE', /^\/api\/posicion$/, ['mensajero'], ({ yo }) => {
    hacer('DELETE FROM posiciones WHERE usuario_id = ?', yo.id);
    avisar(yo.empresa_id, { cambio: true });
  });

  ruta('GET', /^\/api\/eventos$/, ['admin'], ({ req, res, yo }) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
    res.write('retry: 5000\n\n');
    const oyente = { req, res };
    if (!oyentes.has(yo.empresa_id)) oyentes.set(yo.empresa_id, new Set());
    oyentes.get(yo.empresa_id).add(oyente);
    const latido = setInterval(() => (usuarioDe(req) ? res.write(': ok\n\n') : res.end()), 25000);
    res.on('close', () => {
      clearInterval(latido);
      oyentes.get(yo.empresa_id).delete(oyente);
    });
  });

  // ---------- Contratos ----------
  // Los datos de contacto solo se comparten cuando hay acuerdo (postulación aceptada).
  ruta('GET', /^\/api\/ofertas$/, ['admin', 'independiente'], ({ yo }) => {
    if (yo.rol === 'admin') {
      return todos('SELECT * FROM ofertas WHERE empresa_id = ? ORDER BY id DESC', yo.empresa_id).map((o) => ({
        ...o,
        postulaciones: todos(
          `SELECT p.id, p.mensaje, p.estado, u.nombre, u.ciudad, u.vehiculo,
                  CASE WHEN p.estado = 'aceptada' THEN u.telefono END AS telefono,
                  CASE WHEN p.estado = 'aceptada' THEN u.correo END AS correo
           FROM postulaciones p JOIN usuarios u ON u.id = p.usuario_id
           WHERE p.oferta_id = ? AND p.estado <> 'retirada' ORDER BY p.id`, o.id),
      }));
    }
    return todos(
      `SELECT o.*, e.nombre AS empresa, e.tipo AS tipo_empresa, e.ciudad,
              p.id AS postulacion_id, p.estado AS mi_estado,
              CASE WHEN p.estado = 'aceptada' THEN a.nombre END AS contacto,
              CASE WHEN p.estado = 'aceptada' THEN a.telefono END AS telefono,
              CASE WHEN p.estado = 'aceptada' THEN a.correo END AS correo
       FROM ofertas o JOIN empresas e ON e.id = o.empresa_id
       JOIN usuarios a ON a.empresa_id = e.id AND a.rol = 'admin'
       LEFT JOIN postulaciones p ON p.oferta_id = o.id AND p.usuario_id = ?
       WHERE o.estado = 'abierta' OR p.id IS NOT NULL ORDER BY o.id DESC`, yo.id);
  });

  ruta('POST', /^\/api\/ofertas$/, ['admin'], ({ yo, datos }) => {
    const cupos = Number(datos.cupos);
    exigir(Number.isInteger(cupos) && cupos >= 1 && cupos <= 100, 'Cupos: entre 1 y 100.');
    const fecha = texto(datos.fecha, 'fecha', { max: 10 });
    exigir(/^\d{4}-\d{2}-\d{2}$/.test(fecha), 'Fecha no válida.');
    hacer(
      'INSERT INTO ofertas (empresa_id, titulo, descripcion, zona, fecha, pago, cupos) VALUES (?, ?, ?, ?, ?, ?, ?)',
      yo.empresa_id, texto(datos.titulo, 'título'), texto(datos.descripcion, 'descripción', { max: 1000 }),
      ZONAS.includes(datos.zona) ? datos.zona : '', fecha, texto(datos.pago, 'pago'), cupos);
  });

  ruta('PATCH', /^\/api\/ofertas\/(\d+)$/, ['admin'], ({ yo, id }) => {
    const r = hacer("UPDATE ofertas SET estado = 'cerrada' WHERE id = ? AND empresa_id = ?", id, yo.empresa_id);
    exigir(r.changes, 'Oferta no encontrada.', 404);
  });

  ruta('POST', /^\/api\/ofertas\/(\d+)\/postular$/, ['independiente'], ({ yo, datos, id }) => {
    exigir(uno("SELECT 1 FROM ofertas WHERE id = ? AND estado = 'abierta'", id), 'La oferta ya no está disponible.', 409);
    exigir(!uno('SELECT 1 FROM postulaciones WHERE oferta_id = ? AND usuario_id = ?', id, yo.id), 'Ya te postulaste a esta oferta.', 409);
    hacer('INSERT INTO postulaciones (oferta_id, usuario_id, mensaje) VALUES (?, ?, ?)',
      id, yo.id, texto(datos.mensaje, 'mensaje', { max: 500, opcional: true }));
  });

  ruta('PATCH', /^\/api\/postulaciones\/(\d+)$/, ['admin', 'independiente'], ({ yo, datos, id }) => {
    const p = uno(
      `SELECT p.*, o.empresa_id, o.cupos, o.estado AS estado_oferta FROM postulaciones p
       JOIN ofertas o ON o.id = p.oferta_id WHERE p.id = ?`, id);
    const propia = p && (yo.rol === 'admin' ? p.empresa_id === yo.empresa_id : p.usuario_id === yo.id);
    exigir(propia, 'Postulación no encontrada.', 404);
    exigir(p.estado === 'pendiente', 'Esta postulación ya fue respondida.', 409);
    const permitidos = yo.rol === 'admin' ? ['aceptada', 'rechazada'] : ['retirada'];
    exigir(permitidos.includes(datos.estado), 'Estado no válido.');
    if (datos.estado === 'aceptada') exigir(p.estado_oferta === 'abierta', 'La oferta ya no está abierta.', 409);
    hacer('UPDATE postulaciones SET estado = ? WHERE id = ?', datos.estado, id);
    const { n } = uno("SELECT COUNT(*) AS n FROM postulaciones WHERE oferta_id = ? AND estado = 'aceptada'", p.oferta_id);
    if (n >= p.cupos) hacer("UPDATE ofertas SET estado = 'completa' WHERE id = ? AND estado = 'abierta'", p.oferta_id);
  });

  async function leerJson(req) {
    exigir((req.headers['content-type'] || '').startsWith('application/json'), 'Se esperaba JSON.', 415);
    let cuerpo = '';
    for await (const trozo of req) {
      cuerpo += trozo;
      exigir(cuerpo.length <= 10000, 'Solicitud demasiado grande.', 413);
    }
    try {
      return JSON.parse(cuerpo || '{}') || {};
    } catch {
      throw new Fallo(400, 'JSON no válido.');
    }
  }

  return async function atender(req, res, url) {
    const responder = (codigo, datos) => {
      res.writeHead(codigo, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(datos));
    };
    try {
      const r = rutas.find((x) => x.metodo === req.method && x.patron.test(url));
      exigir(r, 'No encontrado.', 404);
      let yo = null;
      if (r.roles) {
        yo = usuarioDe(req);
        exigir(yo, 'Inicia sesión.', 401);
        exigir(!r.roles.length || r.roles.includes(yo.rol), 'No tienes permiso.', 403);
      }
      const datos = ['POST', 'PATCH', 'DELETE'].includes(req.method) ? await leerJson(req) : {};
      const salida = await r.accion({ req, res, yo, datos, id: Number(r.patron.exec(url)[1]) });
      if (!res.headersSent) responder(200, salida ?? { ok: true });
    } catch (e) {
      if (!(e instanceof Fallo)) console.error(e);
      responder(e.codigo || 500, { error: e instanceof Fallo ? e.message : 'Error del servidor.' });
    }
  };
};
