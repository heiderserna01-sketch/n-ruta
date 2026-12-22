'use strict';
// Configuración pública: todo lo que está aquí se ve en el navegador.
// Nunca pongas claves secretas (service_role, tokens privados, pasarelas de pago).
// Si cambias un servidor, agrégalo también a la Content-Security-Policy de index.html.
const NR_CONFIG = Object.freeze({
  supabaseUrl: 'https://sberxcciqramfewgtayg.supabase.co',
  supabaseKey: 'sb_publishable_nHt5UiiZb_6HPbEbra09yw_i_1zsiRx', // pública: el acceso lo controla RLS
  geocodificador: 'https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates',
  enrutador: 'https://router.project-osrm.org',
  teselas: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
});
