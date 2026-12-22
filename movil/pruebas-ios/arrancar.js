// SOLO para la prueba automática de iPhone (no va en la app): enciende el envío contra un servidor falso.
setTimeout(() => {
  Nativo.rastreo.iniciar({ url: 'http://127.0.0.1:8787', apikey: 'prueba', llave: 'llave-de-prueba', total: 3, entregadas: 1 });
}, 8000);
