// Pruebas de cuentas, permisos y contratos: node prueba-api.js
const assert = require('assert');
const crearServidor = require('./servidor.js');

const servidor = crearServidor(':memory:');

function cliente(base) {
  let cookie = '';
  return async (metodo, url, datos) => {
    const r = await fetch(base + url, {
      method: metodo,
      headers: { cookie, ...(metodo !== 'GET' && { 'Content-Type': 'application/json' }) },
      body: metodo !== 'GET' ? JSON.stringify(datos || {}) : undefined,
    });
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    return { codigo: r.status, datos: await r.json() };
  };
}

servidor.listen(0, async () => {
  const base = `http://127.0.0.1:${servidor.address().port}`;
  try {
    const [jefe, otroJefe, mensajero, libre, anonimo] = Array.from({ length: 5 }, () => cliente(base));
    const persona = (correo) => ({ nombre: correo, correo: `${correo}@prueba.co`, telefono: '300', ciudad: 'Medellín', clave: 'clave-segura' });
    const ok = async (p) => { const r = await p; assert.strictEqual(r.codigo, 200, r.datos.error); return r.datos; };
    const codigo = async (esperado, p) => assert.strictEqual((await p).codigo, esperado);

    await ok(jefe('POST', '/api/registro', { ...persona('jefe'), tipo: 'empresa', empresa: 'Rápidos' }));
    await ok(otroJefe('POST', '/api/registro', { ...persona('otro'), tipo: 'empresa', empresa: 'Tienda X', tipoEmpresa: 'tienda' }));
    await ok(libre('POST', '/api/registro', { ...persona('libre'), tipo: 'independiente', vehiculo: 'Moto', rol: 'admin' }));
    assert.strictEqual((await ok(libre('GET', '/api/yo'))).rol, 'independiente');
    await codigo(409, anonimo('POST', '/api/registro', { ...persona('jefe'), tipo: 'independiente' }));
    await codigo(401, anonimo('GET', '/api/mensajeros'));
    await codigo(403, libre('GET', '/api/mensajeros'));

    await ok(jefe('POST', '/api/mensajeros', { ...persona('moto1'), zona: 'Norte' }));
    await ok(mensajero('POST', '/api/entrar', { correo: 'moto1@prueba.co', clave: 'clave-segura' }));
    await codigo(403, mensajero('GET', '/api/ofertas'));
    await ok(mensajero('POST', '/api/posicion', { lat: 6.25, lng: -75.57, total: 5, entregadas: 2 }));
    const [m] = await ok(jefe('GET', '/api/mensajeros'));
    assert.deepStrictEqual([m.zona, m.lat, m.entregadas], ['Norte', 6.25, 2]);
    assert.deepStrictEqual(await ok(otroJefe('GET', '/api/mensajeros')), []);
    await codigo(404, otroJefe('PATCH', `/api/mensajeros/${m.id}`, { zona: 'Sur' }));
    await ok(jefe('PATCH', `/api/mensajeros/${m.id}`, { zona: 'Sur' }));

    // Tiempo real: el administrador recibe la posición sin recargar.
    const control = new AbortController();
    let cookieJefe = '';
    const acceso = await fetch(`${base}/api/entrar`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ correo: 'jefe@prueba.co', clave: 'clave-segura' }),
    });
    cookieJefe = acceso.headers.get('set-cookie').split(';')[0];
    const flujo = await fetch(`${base}/api/eventos`, { headers: { cookie: cookieJefe }, signal: control.signal });
    const lector = flujo.body.getReader();
    await lector.read(); // saludo inicial
    await ok(mensajero('POST', '/api/posicion', { lat: 6.26, lng: -75.58 }));
    assert.match(new TextDecoder().decode((await lector.read()).value), /"lat":6\.26/);
    control.abort();

    await ok(jefe('PATCH', `/api/mensajeros/${m.id}`, { activo: false }));
    await codigo(401, mensajero('POST', '/api/posicion', { lat: 1, lng: 1 }));

    await ok(otroJefe('POST', '/api/ofertas', { titulo: 'Entregas', descripcion: 'Un día', fecha: '2026-12-23', pago: '$80.000', cupos: 1 }));
    let [oferta] = await ok(libre('GET', '/api/ofertas'));
    assert.strictEqual(oferta.telefono, null);
    await ok(libre('POST', `/api/ofertas/${oferta.id}/postular`, { mensaje: 'Disponible' }));
    await codigo(409, libre('POST', `/api/ofertas/${oferta.id}/postular`, {}));
    const [{ postulaciones: [p] }] = await ok(otroJefe('GET', '/api/ofertas'));
    assert.strictEqual(p.telefono, null);
    await codigo(404, jefe('PATCH', `/api/postulaciones/${p.id}`, { estado: 'aceptada' }));
    await codigo(400, libre('PATCH', `/api/postulaciones/${p.id}`, { estado: 'aceptada' }));
    await ok(otroJefe('PATCH', `/api/postulaciones/${p.id}`, { estado: 'aceptada' }));
    [oferta] = await ok(libre('GET', '/api/ofertas'));
    assert.deepStrictEqual([oferta.mi_estado, oferta.estado, oferta.telefono], ['aceptada', 'completa', '300']);

    for (let i = 0; i < 5; i++) await codigo(401, anonimo('POST', '/api/entrar', { correo: 'libre@prueba.co', clave: 'mala-clave' }));
    await codigo(429, anonimo('POST', '/api/entrar', { correo: 'libre@prueba.co', clave: 'mala-clave' }));

    console.log('Cuentas, permisos, tiempo real y contratos: todo bien.');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  }
  servidor.closeAllConnections();
  servidor.close();
});
