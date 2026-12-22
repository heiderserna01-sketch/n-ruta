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

  async function enviar() {
    if (!usuario || enviando) return;
    enviando = true;
    try {
      for (let cola = leer(); cola.length; cola = leer()) {
        const { tipo, datos } = cola[0];
        if (tipo === 'alta') await pedir('POST', '/api/entregas', datos);
        else await pedir('DELETE', `/api/entregas/${datos.clave}`);
        escribir(leer().slice(1));
      }
    } catch {
      /* se reintenta más tarde */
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
        }
      : { clave: parada.clave };
    escribir([...leer(), { tipo: parada.entregada ? 'alta' : 'baja', datos }]);
    enviar();
  }

  function iniciar(u) {
    if (u.rol !== 'mensajero') return;
    usuario = u;
    enviar();
    addEventListener('online', enviar);
    setInterval(enviar, 30000);
  }

  return { iniciar, registrar };
})();
