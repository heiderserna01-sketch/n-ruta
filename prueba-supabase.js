// Prueba los permisos de la base. Crea cuentas @prueba-nruta.co que no borra:
// úsala contra un proyecto de pruebas, nunca contra el de producción.
// NR_SUPABASE_URL=https://xxxx.supabase.co NR_SUPABASE_KEY=sb_publishable_... node prueba-supabase.js
const assert = require('assert');

const URL_BASE = process.env.NR_SUPABASE_URL;
const CLAVE_PUBLICA = process.env.NR_SUPABASE_KEY;
if (!URL_BASE || !CLAVE_PUBLICA) {
  console.error('Falta NR_SUPABASE_URL o NR_SUPABASE_KEY (usa un proyecto de pruebas).');
  process.exit(1);
}
const marca = Date.now();
const correo = (n) => `${n}-${marca}@prueba-nruta.co`;

async function llamar(token, metodo, ruta, cuerpo, extra = {}) {
  const r = await fetch(URL_BASE + ruta, {
    method: metodo,
    headers: { apikey: CLAVE_PUBLICA, 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }), ...extra },
    body: cuerpo && JSON.stringify(cuerpo),
  });
  const t = await r.text();
  return { codigo: r.status, datos: t ? JSON.parse(t) : null };
}
const ok = async (p) => {
  const r = await p;
  assert.ok(r.codigo < 300, `${r.codigo} ${JSON.stringify(r.datos)}`);
  return r.datos;
};
const falla = async (p) => assert.ok((await p).codigo >= 400);

const funcion = (token, cuerpo) => llamar(token, 'POST', '/functions/v1/cuentas', cuerpo);
const persona = (n) => ({ nombre: n, correo: correo(n), telefono: '300', ciudad: 'Medellín', clave: 'Clave-de-prueba-9' });
async function entrar(n) {
  const d = await ok(llamar(null, 'POST', '/auth/v1/token?grant_type=password', { email: correo(n), password: 'Clave-de-prueba-9' }));
  return { token: d.access_token, id: d.user.id };
}
const leer = (u, ruta) => llamar(u.token, 'GET', `/rest/v1/${ruta}`);
const contratos = (u) => ok(llamar(u.token, 'POST', '/rest/v1/rpc/contratos', {}));

(async () => {
  await ok(funcion(null, { accion: 'registro', tipo: 'empresa', empresa: 'Prueba A', ...persona('jefe') }));
  await ok(funcion(null, { accion: 'registro', tipo: 'empresa', empresa: 'Prueba B', tipoEmpresa: 'tienda', ...persona('otro') }));
  await ok(funcion(null, { accion: 'registro', tipo: 'independiente', rol: 'admin', ...persona('libre') }));
  await falla(funcion(null, { accion: 'registro', tipo: 'independiente', ...persona('libre') }));
  // Un dominio inexistente se rechaza; recuperar la contraseña responde igual exista o no la cuenta.
  await falla(funcion(null, { accion: 'registro', tipo: 'independiente', ...persona('falso'), correo: `falso-${marca}@dominio-que-no-existe-nruta.invalid` }));
  await ok(funcion(null, { accion: 'recuperar', correo: correo('nadie') }));
  const [jefe, otro, libre] = [await entrar('jefe'), await entrar('otro'), await entrar('libre')];

  await falla(funcion(libre.token, { accion: 'crear-mensajero', ...persona('colado') }));
  await ok(funcion(jefe.token, { accion: 'crear-mensajero', zona: 'Norte', ...persona('moto') }));
  const moto = await entrar('moto');
  const miEmpresa = (await ok(leer(moto, `perfiles?select=empresa_id,rol&id=eq.${moto.id}`)))[0];
  assert.strictEqual(miEmpresa.rol, 'mensajero');

  const posicion = { usuario_id: moto.id, empresa_id: miEmpresa.empresa_id, lat: 6.25, lng: -75.57 };
  await ok(llamar(moto.token, 'POST', '/rest/v1/posiciones', posicion, { Prefer: 'resolution=merge-duplicates' }));
  await falla(llamar(libre.token, 'POST', '/rest/v1/posiciones', { ...posicion, usuario_id: libre.id }));
  assert.strictEqual((await ok(leer(jefe, 'posiciones?select=*'))).length, 1);
  assert.strictEqual((await ok(leer(otro, 'posiciones?select=*'))).length, 0);
  assert.strictEqual((await ok(leer(libre, 'posiciones?select=*'))).length, 0);
  assert.strictEqual((await ok(leer(libre, 'perfiles?select=*'))).length, 1);
  await falla(llamar(null, 'GET', '/rest/v1/perfiles?select=*'));
  await falla(llamar(libre.token, 'PATCH', `/rest/v1/perfiles?id=eq.${libre.id}`, { rol: 'admin' }));
  await falla(funcion(otro.token, { accion: 'editar-mensajero', id: moto.id, zona: 'Sur' }));

  await ok(llamar(otro.token, 'POST', '/rest/v1/ofertas', {
    empresa_id: (await ok(leer(otro, 'empresas?select=id')))[0].id,
    titulo: 'Entregas de prueba', descripcion: 'Un día', fecha: '2026-12-23', pago: '$80.000', cupos: 1,
  }));
  const oferta = (await contratos(libre)).find((o) => o.titulo === 'Entregas de prueba' && o.empresa === 'Prueba B' && !o.mi_estado);
  assert.strictEqual(oferta.telefono, null);
  await falla(llamar(moto.token, 'POST', '/rest/v1/rpc/contratos', {}));
  await ok(llamar(libre.token, 'POST', '/rest/v1/postulaciones', { oferta_id: oferta.id, mensaje: 'Disponible' }));
  const [{ postulaciones: [p] }] = await contratos(otro);
  assert.strictEqual(p.telefono, null);
  await falla(llamar(libre.token, 'PATCH', `/rest/v1/postulaciones?id=eq.${p.id}`, { estado: 'aceptada' }));
  await llamar(jefe.token, 'PATCH', `/rest/v1/postulaciones?id=eq.${p.id}`, { estado: 'aceptada' });
  assert.strictEqual((await contratos(otro))[0].postulaciones[0].estado, 'pendiente');
  await ok(llamar(otro.token, 'PATCH', `/rest/v1/postulaciones?id=eq.${p.id}`, { estado: 'aceptada' }));
  const final = (await contratos(libre)).find((o) => o.id === oferta.id);
  assert.deepStrictEqual([final.mi_estado, final.estado, final.telefono], ['aceptada', 'completa', '300']);

  // Histórico: lo escribe el mensajero; lo ve solo su empresa.
  const entrega = {
    clave: crypto.randomUUID(), empresa_id: miEmpresa.empresa_id, direccion: 'Calle 1 # 2-3', lat: 6.25, lng: -75.57,
  };
  await ok(llamar(moto.token, 'POST', '/rest/v1/entregas', entrega));
  await falla(llamar(libre.token, 'POST', '/rest/v1/entregas', entrega));
  await falla(llamar(jefe.token, 'POST', '/rest/v1/entregas', { ...entrega, clave: crypto.randomUUID() }));
  await falla(llamar(moto.token, 'POST', '/rest/v1/entregas',
    { ...entrega, clave: crypto.randomUUID(), entregada_en: '2020-01-01T00:00:00Z' }));
  await falla(llamar(moto.token, 'POST', '/rest/v1/entregas', { ...entrega, clave: crypto.randomUUID(), usuario_id: libre.id }));
  assert.strictEqual((await ok(leer(jefe, 'entregas?select=*'))).length, 1);
  assert.strictEqual((await ok(leer(otro, 'entregas?select=*'))).length, 0);
  assert.strictEqual((await ok(leer(libre, 'entregas?select=*'))).length, 0);
  await llamar(jefe.token, 'DELETE', `/rest/v1/entregas?clave=eq.${entrega.clave}`);
  assert.strictEqual((await ok(leer(jefe, 'entregas?select=*'))).length, 1);

  await ok(funcion(jefe.token, { accion: 'editar-mensajero', id: moto.id, activo: false }));
  await falla(llamar(moto.token, 'POST', '/rest/v1/posiciones', posicion, { Prefer: 'resolution=merge-duplicates' }));
  await assert.rejects(entrar('moto'), /user_banned/);

  console.log('Supabase: cuentas, permisos y contratos, todo bien.');
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
