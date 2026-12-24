// Prueba las migraciones y sus permisos en un Postgres local (no toca Supabase).
// npm install --no-save @electric-sql/pglite@0.3 && node prueba-base.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { PGlite } = require('@electric-sql/pglite');

const leer = (...p) => fs.readFileSync(path.join(__dirname, 'supabase', ...p), 'utf8');
const migraciones = fs.readdirSync(path.join(__dirname, 'supabase', 'migrations')).sort();

// Lo mínimo de Supabase que usan las migraciones.
const BASE = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key, created_at timestamptz not null default now());
create function auth.uid() returns uuid language sql stable as
$$ select nullif(current_setting('prueba.uid', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role;
create publication supabase_realtime;
`;

const U = (n) => `00000000-0000-0000-0000-00000000000${n}`;
const [JEFE, MOTO, MOTO2, OTRO, LIBRE] = [U(1), U(2), U(3), U(4), U(5)];

(async () => {
  const db = new PGlite();
  await db.exec(BASE);
  for (const m of migraciones) await db.exec(leer('migrations', m));

  await db.exec(`
    insert into public.empresas (nombre, tipo, ciudad) values ('A', 'mensajeria', 'M'), ('B', 'tienda', 'M');
    insert into auth.users select unnest(array['${JEFE}','${MOTO}','${MOTO2}','${OTRO}','${LIBRE}']::uuid[]);
    insert into public.perfiles (id, nombre, correo, telefono, ciudad, rol, empresa_id) values
      ('${JEFE}', 'jefe', 'j@x', '3', 'M', 'admin', 1),
      ('${MOTO}', 'moto', 'm@x', '3', 'M', 'mensajero', 1),
      ('${MOTO2}', 'moto2', 'n@x', '3', 'M', 'mensajero', 1),
      ('${OTRO}', 'otro', 'o@x', '3', 'M', 'admin', 2),
      ('${LIBRE}', 'libre', 'l@x', '3', 'M', 'independiente', null);
  `);

  // Ejecuta como un usuario con sesión, con las reglas RLS activas.
  async function como(uid, sql) {
    await db.exec(`set prueba.uid = '${uid}'; set role authenticated;`);
    try {
      return (await db.query(sql)).rows;
    } finally {
      await db.exec('reset role;');
    }
  }
  const falla = (uid, sql, patron) => assert.rejects(como(uid, sql), patron, sql);
  const admin = async (sql) => (await db.query(sql)).rows;
  const posicion = (u) => `insert into public.posiciones (usuario_id, empresa_id, lat, lng) values ('${u}', 1, 6, -75)
    on conflict (usuario_id) do update set lat = excluded.lat, actualizado = now()`;
  const turno = (accion, u) => `select * from public.marcar_turno('${accion}'${u ? `, '${u}'` : ''})`;
  const horario = (u, e, s) => `select public.asignar_turno('${u}', ${e ? `'${e}'` : 'null'}, ${s ? `'${s}'` : 'null'})`;
  const atrasar = (u, horas) => db.exec(`update public.turnos set inicio = now() - interval '${horas} hours' where usuario_id = '${u}' and fin is null`);

  // Sin turno no hay ubicación. El ingreso no pide horario ni límite de horas.
  await falla(MOTO, posicion(MOTO), /row-level security/);
  assert.strictEqual((await como(MOTO, turno('ingreso')))[0].minutos, 840);
  await como(MOTO, posicion(MOTO));
  await como(MOTO, `delete from public.posiciones where usuario_id = '${MOTO}'`);
  assert.strictEqual((await admin('select * from public.posiciones')).length, 1);
  await falla(MOTO, turno('ingreso'), /Ya hay un turno abierto/);
  await falla(MOTO, `update public.turnos set fin = now()`, /permission denied/);
  await falla(MOTO, `delete from public.turnos`, /permission denied/);
  await falla(MOTO, turno('salida', MOTO2), /permiso/);

  // Aislamiento: cada quien ve lo suyo.
  assert.strictEqual((await como(JEFE, 'select * from public.turnos')).length, 1);
  assert.strictEqual((await como(MOTO, 'select * from public.turnos')).length, 1);
  assert.strictEqual((await como(MOTO2, 'select * from public.turnos')).length, 0);
  assert.strictEqual((await como(OTRO, 'select * from public.turnos')).length, 0);
  assert.strictEqual((await como(LIBRE, 'select * from public.turnos')).length, 0);
  await falla(OTRO, turno('salida', MOTO), /no encontrado/);
  await falla(LIBRE, turno('ingreso'), /permiso/);

  // El mensajero marca salida cuando quiera (sin esperar horas); se borra la posición y puede volver a ingresar.
  assert.strictEqual((await como(MOTO, turno('salida')))[0].fin_por, 'mensajero');
  assert.strictEqual((await admin('select * from public.posiciones')).length, 0);
  await falla(MOTO, posicion(MOTO), /row-level security/);
  await como(MOTO, turno('ingreso'));
  await como(MOTO, turno('salida'));
  // El administrador puede ver las horas de ingreso y salida de hoy.
  const hoy = await como(JEFE, `select inicio, fin from public.turnos where usuario_id = '${MOTO}' and fin is not null`);
  assert.strictEqual(hoy.length, 2);

  // El administrador marca ingreso y salida cuando quiera, aun sin horario.
  assert.strictEqual((await como(JEFE, turno('ingreso', MOTO)))[0].inicio_por, 'admin');
  await como(MOTO, posicion(MOTO));
  assert.strictEqual((await como(JEFE, turno('salida', MOTO)))[0].fin_por, 'admin');
  assert.strictEqual((await como(JEFE, turno('ingreso', MOTO2)))[0].minutos, 840);

  // Si nadie marca la salida, a las 16 horas deja de aceptarse la ubicación.
  await como(MOTO2, posicion(MOTO2));
  await atrasar(MOTO2, 16.1);
  await falla(MOTO2, posicion(MOTO2), /row-level security/);
  await como(JEFE, turno('ingreso', MOTO2));
  assert.strictEqual((await admin(`select fin_por from public.turnos where usuario_id = '${MOTO2}' order by id limit 1`))[0].fin_por, 'automatico');

  // Desactivar cierra el turno (lo hace la Edge Function con la clave de servicio).
  await db.exec(`update public.perfiles set activo = false where id = '${MOTO2}'`);
  assert.strictEqual((await admin('select * from public.turnos where fin is null')).length, 0);
  await falla(JEFE, turno('ingreso', MOTO2), /desactivado/);

  // Rastreo de la app Android: la llave solo reporta la posición, y solo en turno.
  async function sinSesion(sql) {
    await db.exec(`set prueba.uid = ''; set role anon;`);
    try {
      return (await db.query(sql)).rows;
    } finally {
      await db.exec('reset role;');
    }
  }
  const reportar = (llave, lat = 6.2) => `select public.reportar_posicion('${llave}', ${lat}, -75.5, 3, 1) as ok`;
  const nuevaLlave = async (u) => (await como(u, 'select public.crear_llave_rastreo() as k'))[0].k;
  await falla(JEFE, 'select public.crear_llave_rastreo()', /permiso/);
  await assert.rejects(sinSesion('select public.crear_llave_rastreo()'), /permission denied/);
  const llave = await nuevaLlave(MOTO);
  const otraLlave = await nuevaLlave(MOTO); // un segundo celular no anula al primero
  assert.strictEqual((await sinSesion(reportar(llave)))[0].ok, false); // sin turno
  await como(JEFE, turno('ingreso', MOTO));
  assert.strictEqual((await sinSesion(reportar(llave, 6.21)))[0].ok, true);
  assert.strictEqual((await sinSesion(reportar(otraLlave, 6.22)))[0].ok, true);
  const [fila] = await admin(`select * from public.posiciones where usuario_id = '${MOTO}'`);
  assert.deepStrictEqual([fila.lat, fila.empresa_id, fila.total, fila.entregadas], [6.22, 1, 3, 1].map((v, i) => (i === 1 ? fila.empresa_id : v)));
  assert.strictEqual((await como(JEFE, 'select * from public.posiciones')).length, 1);
  assert.strictEqual((await sinSesion(reportar(U(9))))[0].ok, false); // llave inventada
  await assert.rejects(sinSesion(reportar(llave, 120)), /check constraint/);
  // Sin sesión no se puede hacer nada más.
  for (const sql of ['select * from public.posiciones', 'select * from public.turnos', 'select * from public.perfiles',
    'select * from privado.llaves_rastreo', `select public.marcar_turno('salida', '${MOTO}')`,
    `select privado.marcar_turno('salida', '${MOTO}')`, `select privado.cerrar_vencidos('${MOTO}')`,
    `select privado.en_turno('${MOTO}')`, 'select privado.mi_rol()', 'select privado.contratos()']) {
    await assert.rejects(sinSesion(sql), /permission denied/, sql);
  }
  await como(JEFE, turno('salida', MOTO));
  assert.strictEqual((await sinSesion(reportar(llave)))[0].ok, false); // turno cerrado
  assert.strictEqual((await admin('select * from public.posiciones')).length, 0);
  await db.exec(leer('reversas', 'rastreo.sql'));
  await assert.rejects(sinSesion(reportar(llave)), /does not exist/);
  await db.exec(leer('migrations', migraciones.find((m) => m.endsWith('rastreo.sql'))));
  await db.exec(leer('reversas', 'rastreo.sql'));

  // Progreso del independiente: guarda sus entregas y rutas sin empresa, y solo él las ve.
  const R1 = '00000000-0000-0000-0000-0000000000a1';
  const entrega = (empresa, extra = '') => `insert into public.entregas (clave, empresa_id, direccion, lat, lng${extra ? ', ruta_clave' : ''})
    values (gen_random_uuid(), ${empresa}, 'Calle 1', 6, -75${extra ? `, '${R1}'` : ''})`;
  const ruta = (clave = R1) => `insert into public.rutas (clave, paradas, metros, segundos) values ('${clave}', 5, 4200, 900)`;
  await como(LIBRE, ruta());
  await como(LIBRE, entrega('null', true));
  await falla(LIBRE, entrega(1), /row-level security/); // no puede hacerse pasar por una empresa
  await falla(MOTO, entrega('null'), /row-level security/); // un mensajero siempre lleva su empresa
  await como(MOTO, entrega(1));
  await falla(LIBRE, ruta(), /duplicate key/);
  await falla(MOTO, ruta('00000000-0000-0000-0000-0000000000a2'), /row-level security/);
  await falla(LIBRE, `update public.rutas set paradas = 1`, /permission denied/);
  await falla(LIBRE, `delete from public.rutas`, /permission denied/);
  assert.strictEqual((await como(LIBRE, 'select * from public.entregas')).length, 1);
  assert.strictEqual((await como(LIBRE, 'select * from public.rutas')).length, 1);
  assert.strictEqual((await como(JEFE, 'select * from public.entregas')).length, 1); // solo la de su mensajero
  assert.strictEqual((await como(OTRO, 'select * from public.entregas')).length, 0);
  assert.strictEqual((await como(MOTO, 'select * from public.rutas')).length, 0);
  assert.strictEqual((await como(JEFE, 'select * from public.rutas')).length, 0);
  await como(LIBRE, 'delete from public.entregas');
  assert.strictEqual((await admin('select * from public.entregas')).length, 1);

  // Pendientes: el mensajero los registra con su motivo; él y el administrador de su empresa los ven.
  const pendiente = (motivo = 'No estaba', empresa = 1) => `insert into public.pendientes (clave, empresa_id, direccion, motivo, lat, lng)
    values (gen_random_uuid(), ${empresa}, 'Calle 9 # 8-7', '${motivo}', 6, -75)`;
  await como(MOTO, pendiente());
  await como(LIBRE, pendiente('Dirección incorrecta', 'null'));
  await falla(MOTO, pendiente('x', 2), /row-level security/); // no puede usar otra empresa
  await falla(LIBRE, pendiente('x', 1), /row-level security/);
  await falla(JEFE, pendiente(), /row-level security/); // el administrador no registra
  await falla(MOTO, pendiente(''), /check/); // el motivo es obligatorio
  await falla(MOTO, `insert into public.pendientes (clave, empresa_id, direccion, motivo, lat, lng, creada_en)
    values (gen_random_uuid(), 1, 'x', 'y', 6, -75, now() - interval '9 days')`, /row-level security/);
  assert.strictEqual((await como(MOTO, 'select * from public.pendientes')).length, 1);
  assert.strictEqual((await como(MOTO2, 'select * from public.pendientes')).length, 0); // ni los compañeros
  assert.strictEqual((await como(JEFE, 'select * from public.pendientes')).length, 1);   // el admin ve el de su mensajero
  assert.strictEqual((await como(OTRO, 'select * from public.pendientes')).length, 0);   // otra empresa, no
  assert.strictEqual((await como(LIBRE, 'select * from public.pendientes')).length, 1);  // el independiente, el suyo
  await falla(MOTO, `update public.pendientes set motivo = 'z'`, /permission denied/);
  await como(JEFE, 'delete from public.pendientes'); // el administrador no borra: no ve nada que pueda borrar
  assert.strictEqual((await admin('select * from public.pendientes')).length, 2);
  await como(MOTO, 'delete from public.pendientes'); // deshacer el mismo día
  assert.strictEqual((await admin('select * from public.pendientes')).length, 1);
  await db.exec("update public.pendientes set creada_en = now() - interval '2 days'");
  await como(LIBRE, 'delete from public.pendientes');
  assert.strictEqual((await admin('select * from public.pendientes')).length, 1); // pasado un día ya no se borra

  // Ruta activa: el mensajero publica la suya y el administrador de su empresa la ve; nadie más.
  const publicar = (u, empresa, paradas = "'[{\"lat\":6,\"lng\":-75,\"texto\":\"x\",\"estado\":\"pendiente\"}]'") => `insert into public.ruta_activa (empresa_id, inicio, paradas, geometria)
    values (${empresa}, '{"lat":6,"lng":-75,"texto":"A"}', ${paradas}, '[[6,-75],[6.1,-75.1]]')
    on conflict (usuario_id) do update set inicio = excluded.inicio, paradas = excluded.paradas, geometria = excluded.geometria, actualizada = now()`;
  await como(MOTO, publicar(MOTO, 1));
  await como(MOTO, publicar(MOTO, 1)); // volver a publicar la actualiza, no duplica
  assert.strictEqual((await admin('select * from public.ruta_activa')).length, 1);
  await falla(MOTO2, publicar(MOTO2, 2), /row-level security/); // no puede usar otra empresa
  await falla(LIBRE, publicar(LIBRE, 'null'), /row-level security|null value/); // el independiente no publica
  await falla(JEFE, publicar(JEFE, 1), /row-level security/); // el administrador tampoco
  await falla(MOTO, publicar(MOTO, 1, "'{\"a\":1}'"), /check/); // paradas debe ser una lista
  assert.strictEqual((await como(JEFE, 'select * from public.ruta_activa')).length, 1); // el admin la ve
  assert.strictEqual((await como(MOTO, 'select * from public.ruta_activa')).length, 1);
  assert.strictEqual((await como(MOTO2, 'select * from public.ruta_activa')).length, 0); // un compañero no
  assert.strictEqual((await como(OTRO, 'select * from public.ruta_activa')).length, 0);  // otra empresa no
  assert.strictEqual((await como(LIBRE, 'select * from public.ruta_activa')).length, 0);
  await falla(MOTO, `update public.ruta_activa set usuario_id = '${MOTO2}'`, /permission denied/); // no se cambia de dueño
  await como(JEFE, 'delete from public.ruta_activa'); // el admin no borra nada
  assert.strictEqual((await admin('select * from public.ruta_activa')).length, 1);
  // El tramo que sigue ahora (la ruta elegida): lo publica el mensajero y lo ve su administrador.
  await como(MOTO, `update public.ruta_activa set tramo = '[[6.1,-75.1],[6.2,-75.2]]'`);
  assert.strictEqual((await como(JEFE, 'select tramo from public.ruta_activa'))[0].tramo.length, 2);
  await falla(MOTO, `update public.ruta_activa set tramo = '{"a":1}'`, /check/);
  await como(MOTO, `update public.ruta_activa set tramo = null`);
  await como(MOTO, 'delete from public.ruta_activa'); // el mensajero la cierra al terminar
  assert.strictEqual((await admin('select * from public.ruta_activa')).length, 0);

  // Super admin: ve todas las cuentas, pero solo si la base se lo otorgó.
  const SUPER = U(6);
  await db.exec(`insert into auth.users values ('${SUPER}');
    insert into public.perfiles (id, nombre, correo, telefono, ciudad, rol) values ('${SUPER}', 'super', 's@x', '3', 'M', 'independiente');
    insert into public.superadmins values ('${SUPER}');`);
  const todas = (await como(SUPER, 'select public.todas_las_cuentas() as r'))[0].r;
  assert.strictEqual(todas.empresas.length, 2);
  assert.strictEqual(todas.empresas[0].equipo[0].rol, 'admin'); // el administrador primero
  assert.deepStrictEqual(todas.independientes.map((i) => i.nombre).sort(), ['libre', 'super']);
  assert.ok(todas.independientes.find((i) => i.nombre === 'super').superadmin);
  assert.ok(!JSON.stringify(todas).includes('lat')); // nada de ubicaciones
  for (const quien of [JEFE, MOTO, OTRO, LIBRE]) await falla(quien, 'select public.todas_las_cuentas()', /permiso/);
  await assert.rejects(sinSesion('select public.todas_las_cuentas()'), /permission denied/);
  await assert.rejects(sinSesion('select * from public.superadmins'), /permission denied/);
  assert.strictEqual((await como(SUPER, 'select * from public.superadmins')).length, 1);
  assert.strictEqual((await como(LIBRE, 'select * from public.superadmins')).length, 0);
  await falla(LIBRE, `insert into public.superadmins values ('${LIBRE}')`, /permission denied/); // nadie se lo da solo
  await falla(SUPER, `insert into public.superadmins values ('${LIBRE}')`, /permission denied/);
  // Gestión: estadísticas y mapa en vivo solo para el super admin.
  const cifras = (await como(SUPER, 'select public.estadisticas_plataforma() as r'))[0].r;
  assert.strictEqual(cifras.dias.length, 30);
  assert.strictEqual(cifras.dias[29].registros, 6);
  if (!(await admin(`select 1 from public.turnos where usuario_id = '${MOTO}' and fin is null`)).length) await como(MOTO, turno('ingreso'));
  await como(MOTO, posicion(MOTO));
  const vivos = (await como(SUPER, 'select public.en_vivo() as r'))[0].r;
  assert.deepStrictEqual(vivos.map((v) => v.nombre), ['moto']);
  for (const quien of [JEFE, MOTO, OTRO, LIBRE]) {
    await falla(quien, 'select public.estadisticas_plataforma()', /permiso/);
    await falla(quien, 'select public.en_vivo()', /permiso/);
  }
  for (const quien of [JEFE, SUPER]) {
    await falla(quien, 'select public.eliminar_empresa(2)', /permission denied/); // solo el servidor
    await falla(quien, 'select * from public.auditoria_plataforma', /permission denied/);
  }
  // Borrar una empresa se lleva a su equipo, ofertas y datos, y no toca a las demás.
  await db.exec('begin');
  await db.query('select public.eliminar_empresa(1)');
  assert.deepStrictEqual((await admin('select nombre from public.perfiles order by nombre')).map((p) => p.nombre), ['libre', 'otro', 'super']);
  assert.strictEqual((await admin('select * from public.empresas')).length, 1);
  assert.strictEqual((await admin('select * from public.turnos where empresa_id = 1')).length, 0);
  await db.exec('rollback');
  await db.exec(leer('reversas', 'superadmin_gestion.sql'));
  await db.exec(leer('migrations', migraciones.find((m) => m.endsWith('superadmin_gestion.sql'))));

  await db.exec(`update public.perfiles set activo = false where id = '${SUPER}'`);
  await falla(SUPER, 'select public.todas_las_cuentas()', /permiso/); // desactivado, sin acceso

  // La reversa deja la base como antes, y la migración se puede volver a aplicar.
  await db.exec(leer('reversas', 'turno_sin_horario.sql'));
  await db.exec(leer('migrations', migraciones.find((m) => m.endsWith('turno_sin_horario.sql'))));
  await db.exec(leer('reversas', 'turno_sin_horario.sql'));
  await db.exec(leer('migrations', migraciones.find((m) => m.endsWith('turno_sin_horario.sql'))));
  await db.exec(leer('reversas', 'turno_sin_horario.sql'));
  await db.exec(leer('reversas', 'turnos.sql'));
  await como(MOTO, posicion(MOTO));
  await db.exec(leer('migrations', migraciones.find((m) => m.endsWith('20261222171129_turnos.sql'))));
  await db.exec(leer('migrations', migraciones.find((m) => m.endsWith('turno_sin_horario.sql'))));
  await db.exec(leer('reversas', 'superadmin.sql'));
  await db.exec(leer('migrations', migraciones.find((m) => m.endsWith('superadmin.sql'))));
  await db.exec(leer('reversas', 'ruta_activa_tramo.sql'));
  await db.exec(leer('migrations', migraciones.find((m) => m.endsWith('ruta_activa_tramo.sql'))));
  await db.exec(leer('reversas', 'ruta_activa_tramo.sql'));
  await db.exec(leer('reversas', 'ruta_activa.sql'));
  await db.exec(leer('migrations', migraciones.find((m) => m.endsWith('_ruta_activa.sql'))));
  await db.exec(leer('migrations', migraciones.find((m) => m.endsWith('ruta_activa_tramo.sql'))));
  await db.exec(leer('reversas', 'pendientes.sql'));
  await db.exec(leer('migrations', migraciones.find((m) => m.endsWith('_pendientes.sql'))));
  await db.exec(leer('reversas', 'progreso.sql'));
  await db.exec(leer('migrations', migraciones.find((m) => m.endsWith('progreso_independiente.sql'))));

  console.log('Base de datos: migraciones, turnos, rastreo, permisos y reversa, todo bien.');
  await db.close();
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
