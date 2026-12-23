'use strict';
// Guarda en el histórico de la empresa las entregas que marca un mensajero.
// Si no hay señal, quedan en cola en el celular y se envían después.

const Historial = (() => {
  let usuario = null;
  let enviando = false;
  const llave = () => `n-ruta:cola:${usuario.id}`;
  const leer = () => {
    try { return JSON.parse(localStorage.getItem(llave())) || []; } catch { return []; }
  };
  const escribir = (cola) => {
    try { localStorage.setItem(llave(), JSON.stringify(cola)); } catch { /* sin almacenamiento */ }
  };

  // Sin permiso o dato rechazado por la base: reintentar no lo arregla.
  const definitivo = (e) => /^(42501|22|23)/.test(e.code || '');

  // Lo rechazado se aparta (no se borra) para que no bloquee las entregas siguientes.
  function apartar(envio, motivo) {
    const llaveRechazadas = `n-ruta:rechazadas:${usuario.id}`;
    try {
      const previas = JSON.parse(localStorage.getItem(llaveRechazadas)) || [];
      localStorage.setItem(llaveRechazadas, JSON.stringify([...previas, { ...envio, motivo }]));
    } catch { /* sin almacenamiento */ }
    estado(`Una entrega no se pudo registrar en el histórico.${usuario.rol === 'mensajero' ? ' Avisa a tu empresa.' : ''}`, true);
  }

  async function enviar() {
    if (!usuario || enviando) return;
    enviando = true;
    try {
      for (let cola = leer(); cola.length; cola = leer()) {
        const { tipo, datos } = cola[0];
        try {
          if (tipo === 'alta') await pedir('POST', '/api/entregas', datos);
          else if (tipo === 'ruta') await pedir('POST', '/api/rutas', datos);
          else if (tipo === 'pendiente') await pedir('POST', '/api/pendientes', datos);
          else if (tipo === 'sin-pendiente') await pedir('DELETE', `/api/pendientes/${datos.clave}`);
          else await pedir('DELETE', `/api/entregas/${datos.clave}`);
        } catch (e) {
          if (!definitivo(e)) break; // sin señal: se reintenta más tarde
          apartar(cola[0], e.message);
        }
        escribir(leer().slice(1));
      }
    } finally {
      enviando = false;
    }
  }

  function registrar(parada) {
    if (!usuario) return;
    // randomUUID solo existe con https o localhost, que es donde corre la app.
    parada.clave ||= crypto.randomUUID();
    const datos = parada.entregada
      ? {
          clave: parada.clave, direccion: parada.texto.slice(0, 300), nota: (parada.nota || '').slice(0, 500),
          lat: parada.lat, lng: parada.lng, entregada_en: new Date().toISOString(),
          // El independiente mide su efectividad por ruta; para un mensajero no se guarda.
          ruta_clave: usuario.rol === 'independiente' ? ruta?.clave || null : null,
        }
      : { clave: parada.clave };
    escribir([...leer(), { tipo: parada.entregada ? 'alta' : 'baja', datos }]);
    enviar();
  }

  // Un pedido que no se pudo entregar: queda en el historial con su motivo (y lo ve la empresa).
  function registrarPendiente(parada) {
    if (!usuario) return;
    parada.clave ||= crypto.randomUUID();
    escribir([...leer(), { tipo: 'pendiente', datos: {
      clave: parada.clave, direccion: parada.texto.slice(0, 300), nota: (parada.nota || '').slice(0, 500),
      motivo: (parada.motivo || 'Sin motivo').slice(0, 300), lat: parada.lat, lng: parada.lng,
      creada_en: new Date().toISOString(),
      ruta_clave: usuario.rol === 'independiente' ? ruta?.clave || null : null,
    } }]);
    enviar();
  }

  function deshacerPendiente(parada) {
    if (!usuario || !parada.clave) return;
    escribir([...leer(), { tipo: 'sin-pendiente', datos: { clave: parada.clave } }]);
    enviar();
  }

  // Solo el independiente: cuántas paradas planeó, para saber cuántas cumplió.
  function registrarRuta(r) {
    if (usuario?.rol !== 'independiente' || !r?.clave || !r.paradas.length) return;
    escribir([...leer(), { tipo: 'ruta', datos: {
      clave: r.clave, creada_en: new Date().toISOString(), paradas: r.paradas.length,
      metros: Math.round(r.metros || 0), segundos: r.segundos === null || r.segundos === undefined ? null : Math.round(r.segundos),
    } }]);
    enviar();
  }

  function iniciar(u) {
    if (u.rol !== 'mensajero' && u.rol !== 'independiente') return;
    usuario = u;
    enviar();
    addEventListener('online', enviar);
    setInterval(enviar, 30000);
  }

  return { iniciar, registrar, registrarRuta, registrarPendiente, deshacerPendiente };
})();
